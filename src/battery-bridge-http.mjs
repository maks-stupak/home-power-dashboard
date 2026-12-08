const PAUSE_SECONDS = 600;
const STALE_SECONDS = 50;
const headers = { "cache-control": "no-store" };
const states = new Set(["connected", "paused", "reconnecting"]);

/** @param {number} status */
const empty = (status) => new Response(null, { status, headers });

/** @param {D1Database} db */
function control(db) {
  return db.prepare(
    "SELECT pause_until AS pauseUntil, last_seen AS lastSeen, bridge_status AS bridgeStatus FROM battery_bridge_control WHERE id = 1",
  );
}

/** @param {Request} request @param {string|undefined} token @param {D1Database} db @param {number} now */
export async function bridgeHeartbeat(request, token, db, now) {
  if (!token || request.method !== "POST") return empty(404);
  if (request.headers.get("authorization") !== `Bearer ${token}`)
    return empty(401);
  const status = await request.text();
  if (!states.has(status)) return empty(400);

  const row = await db
    .prepare(
      "UPDATE battery_bridge_control SET last_seen = ?, bridge_status = ? WHERE id = 1 RETURNING pause_until",
    )
    .bind(now, status)
    .first("pause_until");
  return new Response(
    String(Math.max(0, Math.min(PAUSE_SECONDS, Number(row) - now))),
    { headers },
  );
}

/** @param {Request} request @param {D1Database} db @param {number} now */
export async function handleBridgeControl(request, db, now) {
  if (request.method === "POST") {
    const body = await request.json().catch(() => null);
    if (body?.action === "pause") {
      const result = await db
        .prepare(
          `UPDATE battery_bridge_control SET pause_until =
           CASE WHEN pause_until > ? THEN pause_until ELSE ? END
         WHERE id = 1 AND last_seen >= ?`,
        )
        .bind(now, now + PAUSE_SECONDS, now - STALE_SECONDS)
        .run();
      if (!result.meta.changes) return empty(409);
    } else if (body?.action === "resume") {
      await db
        .prepare(
          "UPDATE battery_bridge_control SET pause_until = 0 WHERE id = 1",
        )
        .run();
    } else {
      return empty(400);
    }
  } else if (request.method !== "GET") {
    return empty(405);
  }

  const row = await control(db).first();
  return Response.json(
    {
      heartbeat: row?.lastSeen ?? null,
      status:
        Number(row?.lastSeen) >= now - STALE_SECONDS
          ? row?.bridgeStatus
          : "offline",
      pauseUntil: Math.max(0, Number(row?.pauseUntil) - now)
        ? row?.pauseUntil
        : null,
    },
    { headers },
  );
}
