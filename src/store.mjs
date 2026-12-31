/**
 * @param {D1Database} db
 * @param {D1Database} [batteryDb]
 * @returns {import("./types.d.ts").Store}
 */
export function createStore(db, batteryDb = db) {
  /**
   * @param {string} id
   * @param {number} timestamp
   * @param {string} message
   * @param {string} chatId
   */
  function enqueue(id, timestamp, message, chatId) {
    return db
      .prepare(
        "INSERT OR IGNORE INTO outbox (id, ts, message, chat_id) VALUES (?, ?, ?, ?)",
      )
      .bind(`${id}:${chatId}`, timestamp, message, chatId);
  }

  return {
    async recordBatterySample(sample, receivedAt) {
      const insert = batteryDb
        .prepare(
          `INSERT INTO battery_samples
           (received_at, measured_at, charge_percent, voltage_volts, current_amps, remaining_ah, cell_volts, diagnostics)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          receivedAt,
          receivedAt - sample.sampleAgeMs,
          sample.chargePercent,
          sample.voltageVolts,
          sample.currentAmps,
          sample.remainingAh,
          JSON.stringify(sample.cellVolts),
          sample.diagnostics ? JSON.stringify(sample.diagnostics) : null,
        );
      if (sample.diagnostics?.protectionMask === undefined) {
        await insert.run();
        return null;
      }
      const previous = batteryDb.prepare(
        `SELECT json_extract(diagnostics, '$.protectionMask') AS mask
         FROM battery_samples
         WHERE json_type(diagnostics, '$.protectionMask') = 'integer'
         ORDER BY received_at DESC, id DESC LIMIT 1`,
      );
      /** @type {D1Result<{ mask: number }>[]} */
      const results = await batteryDb.batch([previous, insert]);
      const [result] = results;
      return result.results[0]?.mask ?? null;
    },

    async batteryTrendSince(from, before) {
      /** @type {D1Result<import("./types.d.ts").BatteryTrendSample>} */
      const result = await batteryDb
        .prepare(
          `SELECT measured_at AS measuredAt, charge_percent AS chargePercent,
                  current_amps AS currentAmps, remaining_ah AS remainingAh
           FROM battery_samples
           WHERE received_at BETWEEN ? AND ?
             AND measured_at >= ? AND measured_at < ?
           ORDER BY measured_at, id`,
        )
        .bind(from, before + 120_000, from, before)
        .all();
      return result.results;
    },

    bridgeLastSeen() {
      return batteryDb
        .prepare("SELECT last_seen FROM battery_bridge_control WHERE id = 1")
        .first("last_seen");
    },

    async latestBatteryCurrents(since) {
      /** @type {D1Result<{currentAmps: number, measuredAt: number}>} */
      const result = await batteryDb
        .prepare(
          `SELECT current_amps AS currentAmps, measured_at AS measuredAt
           FROM battery_samples WHERE received_at >= ?
           ORDER BY received_at DESC, id DESC LIMIT 4`,
        )
        .bind(since)
        .all();
      return result.results;
    },

    async latestBatterySample() {
      const row = await batteryDb
        .prepare(
          `SELECT measured_at AS measuredAt, charge_percent AS chargePercent,
                voltage_volts AS voltageVolts, current_amps AS currentAmps,
                remaining_ah AS remainingAh, cell_volts AS cells, diagnostics,
                (SELECT MIN(spread_mv) FROM battery_cell_spreads) AS minSpreadMv,
                (SELECT MAX(spread_mv) FROM battery_cell_spreads) AS maxSpreadMv
         FROM battery_samples ORDER BY received_at DESC, id DESC LIMIT 1`,
        )
        .first();
      if (!row) return null;
      const { cells, diagnostics, ...reading } =
        /** @type {Omit<import("./types.d.ts").BatteryReading, "cellVolts" | "diagnostics"> & {cells: string, diagnostics: string | null}} */ (
          row
        );
      return {
        ...reading,
        cellVolts: JSON.parse(cells),
        diagnostics: diagnostics ? JSON.parse(diagnostics) : null,
      };
    },

    latest() {
      return db
        .prepare("SELECT ts, state FROM samples ORDER BY ts DESC LIMIT 1")
        .first();
    },

    latestKnownBefore(timestamp) {
      return db
        .prepare(
          "SELECT ts, state FROM samples WHERE ts < ? AND state IS NOT NULL ORDER BY ts DESC LIMIT 1",
        )
        .bind(timestamp)
        .first();
    },

    async samplesBetween(start, end) {
      /** @type {D1Result<import("./types.d.ts").Sample>} */
      const result = await db
        .prepare(
          "SELECT ts, state FROM samples WHERE ts BETWEEN ? AND ? ORDER BY ts",
        )
        .bind(start, end)
        .all();
      return result.results;
    },

    async samplesBefore(before, limit) {
      /** @type {D1Result<import("./types.d.ts").Sample>} */
      const result = await db
        .prepare(
          "SELECT ts, state FROM samples WHERE ts < ? ORDER BY ts DESC LIMIT ?",
        )
        .bind(before, limit)
        .all();
      return result.results.reverse();
    },

    async claimHeatingRead(previous, next) {
      const result =
        previous === undefined
          ? await db
              .prepare(
                "INSERT OR IGNORE INTO settings(name,value) VALUES ('heating_read_v1', ?) RETURNING name",
              )
              .bind(next)
              .all()
          : await db
              .prepare(
                "UPDATE settings SET value=? WHERE name='heating_read_v1' AND value=? RETURNING name",
              )
              .bind(next, previous)
              .all();
      return result.results.length > 0;
    },
    async claimHeating(until, now) {
      const result = await db
        .prepare(
          "INSERT INTO settings VALUES ('heating_lock', ?) ON CONFLICT(name) DO UPDATE SET value=excluded.value WHERE CAST(settings.value AS INTEGER)<=? RETURNING name",
        )
        .bind(String(until), now)
        .all();
      return result.results.length > 0;
    },
    async releaseHeating(until) {
      await db
        .prepare("DELETE FROM settings WHERE name='heating_lock' AND value=?")
        .bind(String(until))
        .run();
    },
    async setting(name) {
      const row = await db
        .prepare("SELECT value FROM settings WHERE name = ?")
        .bind(name)
        .first();
      return /** @type {string | undefined} */ (row?.value);
    },

    putSetting(name, value) {
      return db
        .prepare("INSERT OR REPLACE INTO settings VALUES (?, ?)")
        .bind(name, value)
        .run();
    },

    async claimLivePowerRefresh(now) {
      const day = Math.floor(now / 86400);
      const { results } = await db
        .prepare(
          `INSERT INTO settings (name, value)
         VALUES ('tuya_live_budget', json_object('day', ?, 'at', ?, 'count', 1))
         ON CONFLICT(name) DO UPDATE SET value = json_object(
           'day', excluded.value ->> 'day', 'at', excluded.value ->> 'at',
           'count', CASE WHEN settings.value ->> 'day' = excluded.value ->> 'day'
                        THEN (settings.value ->> 'count') + 1 ELSE 1 END)
         WHERE (settings.value ->> 'at') <= ?
           AND ((settings.value ->> 'day') <> ? OR (settings.value ->> 'count') < 60)
         RETURNING name`,
        )
        .bind(day, now, now - 60, day)
        .all();
      return results.length > 0;
    },

    async claimDashboardRefresh(now) {
      const { results } = await db
        .prepare(
          `INSERT INTO settings VALUES ('dtek_refresh_until', ?)
         ON CONFLICT(name) DO UPDATE SET value = excluded.value
         WHERE CAST(settings.value AS INTEGER) <= ?
         RETURNING name`,
        )
        .bind(String(now + 240), now)
        .all();
      return results.length > 0;
    },

    async linkGroup(chatId) {
      await db
        .prepare(
          "INSERT OR IGNORE INTO settings VALUES ('telegram_group_chat_id', ?)",
        )
        .bind(chatId)
        .run();
      const linked = await db
        .prepare(
          "SELECT value FROM settings WHERE name = 'telegram_group_chat_id'",
        )
        .first("value");
      return linked === chatId;
    },

    async claimDtekUpdate(updateId, now) {
      const name = `dtek_update:${updateId}`;
      const [claim] = await db.batch([
        db
          .prepare(
            "INSERT OR IGNORE INTO settings (name, value) VALUES (?, ?) RETURNING name",
          )
          .bind(name, String(now)),
        db
          .prepare(
            "DELETE FROM settings WHERE name GLOB 'dtek_update:*' AND CAST(value AS INTEGER) < ?",
          )
          .bind(now - 86_400),
      ]);
      return claim.results.length > 0;
    },

    recordSample(timestamp, state, notice, chatId) {
      const writes = [
        db
          .prepare("INSERT OR IGNORE INTO samples VALUES (?, ?)")
          .bind(timestamp, state),
      ];
      if (notice) {
        writes.unshift(
          db
            .prepare(
              `INSERT OR IGNORE INTO outbox (id, ts, message, chat_id)
             SELECT ?, ?, ?, ?
             WHERE NOT EXISTS (SELECT 1 FROM samples WHERE ts >= ?)
               AND (SELECT state FROM samples WHERE state IS NOT NULL ORDER BY ts DESC LIMIT 1) <> ?`,
            )
            .bind(
              `state:${timestamp}:${chatId}`,
              timestamp,
              notice,
              chatId,
              timestamp,
              state,
            ),
        );
      }
      return db.batch(writes);
    },

    savePlugLink(previous, next, timestamp, message, chatId) {
      // Only the poll that still owns the previous snapshot can enqueue a transition.
      const writes = [];
      if (message) {
        writes.push(
          db
            .prepare(
              `INSERT OR IGNORE INTO outbox (id, ts, message, chat_id)
           SELECT ?, ?, ?, ? WHERE (SELECT value FROM settings WHERE name = 'tuya_link') IS ?`,
            )
            .bind(
              `link:${timestamp}:${chatId}`,
              timestamp,
              message,
              chatId,
              previous ?? null,
            ),
        );
      }
      writes.push(
        db
          .prepare(
            `INSERT OR REPLACE INTO settings (name, value)
         SELECT 'tuya_link', ? WHERE (SELECT value FROM settings WHERE name = 'tuya_link') IS ?`,
          )
          .bind(next, previous ?? null),
      );
      return db.batch(writes);
    },

    queueReport(date, timestamp, message, chatId) {
      return db.batch([
        enqueue(`report:${date}`, timestamp, message, chatId),
        db
          .prepare("INSERT OR REPLACE INTO settings VALUES ('report_date', ?)")
          .bind(date),
      ]);
    },

    async pendingMessages(chatId, includeLegacy) {
      const { results } = await db
        .prepare(
          "SELECT id, message FROM outbox WHERE chat_id = ? OR (? AND chat_id IS NULL) ORDER BY ts, id LIMIT 10",
        )
        .bind(chatId, Number(includeLegacy))
        .all();
      return /** @type {{ id: string; message: string }[]} */ (results);
    },

    markDelivered(id) {
      return db.prepare("DELETE FROM outbox WHERE id = ?").bind(id).run();
    },
  };
}
