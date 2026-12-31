import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import worker from "../src/index.mjs";
import { refreshLivePower } from "../src/live-power.mjs";
import { createStore } from "../src/store.mjs";
import { recentOutages, report, summarizeOutages } from "../src/report.mjs";
import { dailyStatistics } from "../src/daily-statistics.mjs";
import { updatePlugLink } from "../src/plug-link.mjs";
import { publishPowerRestored } from "../src/monitor.mjs";

function sqliteBinding() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  return {
    sqlite,
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      function bind(...parameters) {
        return {
          run: async () => {
            if (statement.columns().length)
              return { results: statement.all(...parameters) };
            statement.run(...parameters);
            return { results: [] };
          },
          first: async (column) => {
            const row = statement.get(...parameters);
            return column ? (row?.[column] ?? null) : (row ?? null);
          },
          all: async () => ({ results: statement.all(...parameters) }),
        };
      }
      return { ...bind(), bind };
    },
    async batch(statements) {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      return results;
    },
  };
}

test("cron records transitions and webhook only replies to the configured private chat", async (context) => {
  const DB = sqliteBinding();
  context.after(() => DB.sqlite.close());
  const env = {
    DB,
    TELEGRAM_CHAT_ID: "42",
    TELEGRAM_WEBHOOK_SECRET: "test-secret",
    TELEGRAM_TOKEN: "test-token",
    TUYA_CLIENT_ID: "test-id",
    TUYA_CLIENT_SECRET: "test-secret",
    TUYA_DEVICE_ID: "test-device",
    DTEK_GITHUB_REPOSITORY: "owner/repo",
    DTEK_GITHUB_TOKEN: "test-dispatch-token",
  };
  const sent = [];
  const dispatches = [];
  let online = true;
  context.mock.method(globalThis, "fetch", async (url, options) => {
    if (url.startsWith("https://api.github.com/")) {
      assert.match(
        url,
        /\/owner\/repo\/actions\/workflows\/dtek\.yml\/dispatches$/,
      );
      assert.equal(options.headers.authorization, "Bearer test-dispatch-token");
      dispatches.push(JSON.parse(options.body));
      return new Response(null, { status: 204 });
    }
    if (url.includes("/token?")) {
      return Response.json({
        success: true,
        result: { access_token: "test", expire_time: 3600 },
      });
    }
    if (url.startsWith("https://openapi.tuyaeu.com/")) {
      return Response.json({ success: true, result: { is_online: online } });
    }
    assert.match(url, /api\.telegram\.org/);
    sent.push(JSON.parse(options.body));
    return Response.json({ ok: true });
  });
  const now = Date.parse("2026-12-03T10:00:00Z");
  await worker.scheduled({ scheduledTime: now }, env);
  online = false;
  await worker.scheduled({ scheduledTime: now + 180_000 }, env);
  assert.equal(
    DB.sqlite.prepare("SELECT COUNT(*) AS count FROM samples").get().count,
    2,
  );
  assert.deepEqual(sent[0], {
    chat_id: "42",
    text: "🔴 <b>Power outage</b> · 12:03",
    parse_mode: "HTML",
  });

  const message = (id, secret, text = "/status") =>
    new Request("https://example.test/telegram", {
      method: "POST",
      headers: { "X-Telegram-Bot-Api-Secret-Token": secret },
      body: JSON.stringify({
        message: { chat: { id, type: "private" }, text },
      }),
    });
  assert.equal((await worker.fetch(message(42, "wrong"), env)).status, 404);
  assert.equal(
    (await worker.fetch(message(99, "test-secret"), env)).status,
    200,
  );
  assert.equal(sent.length, 1);
  assert.equal(
    (await worker.fetch(message(42, "test-secret"), env)).status,
    200,
  );
  assert.equal(sent.length, 2);
  assert.match(sent[1].text, /Current status/);
  await worker.fetch(message(42, "test-secret", "/today"), env);
  assert.match(sent.at(-1).text, /Power summary/);
  await worker.fetch(message(42, "test-secret", "/start"), env);
  const help = sent.at(-1).text;
  assert.match(help, /\/status/);
  await worker.fetch(message(42, "test-secret", "/help"), env);
  assert.equal(sent.at(-1).text, help);
  assert.equal(
    (await worker.fetch(message(42, "test-secret", "constructor"), env)).status,
    200,
  );
  assert.equal(sent.length, 5);

  online = null;
  await worker.scheduled({ scheduledTime: now + 360_000 }, env);
  assert.equal(sent.length, 5);
  online = true;
  await worker.scheduled({ scheduledTime: now + 540_000 }, env);
  assert.equal(sent.at(-1).text, "🟢 <b>Power restored</b> · 12:09");

  online = false;
  await worker.scheduled({ scheduledTime: now + 720_000 }, env);
  const sentBeforeGap = sent.length;
  online = null;
  await worker.scheduled({ scheduledTime: now + 900_000 }, env);
  online = false;
  await worker.scheduled({ scheduledTime: now + 1_260_000 }, env);
  assert.equal(sent.length, sentBeforeGap);
  online = true;
  await worker.scheduled({ scheduledTime: now + 1_440_000 }, env);
  assert.equal(
    sent.at(-1).text,
    "🟢 <b>Power restored</b> · 12:24 · Offline for 12 min",
  );

  const beforeSummary = Date.parse("2026-12-03T19:57:00Z");
  DB.sqlite
    .prepare("INSERT INTO samples VALUES (?, 1)")
    .run(beforeSummary / 1000 - 180);
  const sentBeforeSummary = sent.length;
  await worker.scheduled({ scheduledTime: beforeSummary }, env);
  assert.equal(sent.length, sentBeforeSummary);
  await worker.scheduled({ scheduledTime: beforeSummary + 180_000 }, env);
  assert.match(sent.at(-1).text, /Power summary<\/b> \(<b>Dec 3<\/b>\)/);
  assert.match(sent.at(-1).text, /\nLast 24 hours\n/);
  assert.doesNotMatch(sent.at(-1).text, /Kyiv time/);
  assert.doesNotMatch(sent.at(-1).text, /No data/);
  await worker.scheduled({ scheduledTime: beforeSummary + 360_000 }, env);
  assert.equal(sent.length, sentBeforeSummary + 1);

  /** @param {number} senderId */
  const linkGroup = (senderId, id = -123, username = undefined) =>
    new Request("https://example.test/telegram", {
      method: "POST",
      headers: { "X-Telegram-Bot-Api-Secret-Token": "test-secret" },
      body: JSON.stringify({
        message: {
          chat: { id, type: "supergroup", username },
          from: { id: senderId },
          text: "/link@YourBotUsername",
        },
      }),
    });
  const beforeLink = sent.length;
  await worker.fetch(linkGroup(99), env);
  await worker.fetch(linkGroup(42, -123, "publicgroup"), env);
  assert.equal(sent.length, beforeLink);
  await worker.fetch(linkGroup(42), env);
  assert.equal(sent.at(-1).chat_id, "-123");
  assert.match(sent.at(-1).text, /enabled in this group/);
  await worker.fetch(linkGroup(42, -124), env);
  assert.match(sent.at(-1).text, /Another group is already linked/);

  online = false;
  const beforeGroupAlert = sent.length;
  await worker.scheduled({ scheduledTime: beforeSummary + 540_000 }, env);
  assert.equal(sent.length, beforeGroupAlert + 1);
  assert.equal(sent.at(-1).chat_id, "-123");
  assert.match(sent.at(-1).text, /Power outage/);

  const nextSummary = beforeSummary + 86_400_000 + 180_000;
  DB.sqlite
    .prepare("INSERT INTO samples VALUES (?, 0)")
    .run(nextSummary / 1000 - 180);
  await worker.scheduled({ scheduledTime: nextSummary }, env);
  assert.equal(sent.length, beforeGroupAlert + 2);
  assert.equal(sent.at(-1).chat_id, "-123");
  assert.match(sent.at(-1).text, /Power summary/);

  await worker.fetch(message(42, "test-secret"), env);
  assert.equal(sent.at(-1).chat_id, "42");
  assert.match(sent.at(-1).text, /Current status/);

  const queued = [];
  const ctx = { waitUntil: (promise) => queued.push(promise) };
  const dtek = () =>
    new Request("https://example.test/telegram", {
      method: "POST",
      headers: { "X-Telegram-Bot-Api-Secret-Token": "test-secret" },
      body: JSON.stringify({
        update_id: 100,
        message: {
          chat: { id: -123, type: "supergroup" },
          text: "/dtek@YourBotUsername",
        },
      }),
    });
  const beforeDtek = sent.length;
  assert.equal((await worker.fetch(dtek(), env, ctx)).status, 200);
  assert.equal((await worker.fetch(dtek(), env, ctx)).status, 200);
  await Promise.all(queued);
  assert.equal(queued.length, 1);
  assert.equal(sent.length, beforeDtek + 1);
  assert.equal(sent.at(-1).chat_id, "-123");
  assert.equal(sent.at(-1).text, "Checking DTEK…");
  assert.deepEqual(dispatches, [{ ref: "main", inputs: { chat_id: "-123" } }]);
});

test("the dashboard protects household data and shares DTEK results", async (context) => {
  const DB = sqliteBinding();
  context.after(() => DB.sqlite.close());
  const now = Math.floor(Date.now() / 1000);
  DB.sqlite.prepare("INSERT INTO samples VALUES (?, 0)").run(now - 90);
  const env = {
    DB,
    PWA_ACCESS_KEY: "test-dashboard-access-key",
    DTEK_RESULT_SECRET: "test-result-secret",
    DTEK_GITHUB_REPOSITORY: "owner/repo",
    DTEK_GITHUB_TOKEN: "test-dispatch-token",
  };
  const request = (path, init) =>
    worker.fetch(
      new Request(`https://example.test/app/api/${path}`, init),
      env,
    );
  assert.equal((await request("dashboard")).status, 401);
  assert.equal((await request("dtek-result", { method: "POST" })).status, 404);

  const login = await request("session", {
    method: "POST",
    headers: {
      origin: "https://example.test",
      "content-type": "application/json",
    },
    body: JSON.stringify({ key: env.PWA_ACCESS_KEY }),
  });
  assert.equal(login.status, 204);
  const cookie = login.headers.get("set-cookie");
  assert.match(cookie, /HttpOnly; Secure; SameSite=Strict/);
  const headers = {
    origin: "https://example.test",
    cookie: cookie.split(";")[0],
  };
  const dispatch = context.mock.method(
    globalThis,
    "fetch",
    async () => new Response(null, { status: 204 }),
  );
  assert.equal(
    (await request("dtek", { method: "POST", headers })).status,
    202,
  );
  assert.equal(
    (await request("dtek", { method: "POST", headers })).status,
    202,
  );
  assert.equal(dispatch.mock.callCount(), 1);

  const callback = await request("dtek-result", {
    method: "POST",
    headers: { authorization: "Bearer test-result-secret" },
    body: JSON.stringify({ text: "Estimated restoration: 22:30" }),
  });
  assert.equal(callback.status, 204);
  const response = await request("dashboard", { headers });
  assert.equal(response.headers.get("cache-control"), "no-store");
  const data = await response.json();
  assert.equal(data.status, "offline");
  assert.equal(data.offlineSince, now - 90);
  assert.equal(data.intervals.length, 1);
  assert.match(data.dtek.text, /22:30/);
  assert.equal(data.dtekPending, false);

  const store = createStore(DB);
  await store.putSetting("dtek_refresh_until", String(now + 60));
  const pending = await (await request("dtek", { headers })).json();
  assert.equal(pending.dtekPending, true);
  assert.equal(pending.dtek, null);
  const failedRefresh = await request("dtek-result", {
    method: "POST",
    headers: { authorization: "Bearer test-result-secret" },
    body: JSON.stringify({
      text: "Provider unavailable",
      available: false,
      dashboard: true,
    }),
  });
  assert.equal(failedRefresh.status, 204);
  const retained = await (await request("dashboard", { headers })).json();
  assert.equal(retained.dtekRefreshFailed, true);
  assert.equal(retained.dtek, null);
  assert.deepEqual(JSON.parse(await store.setting("dtek_snapshot")), data.dtek);
  // A missing callback must become a visible failure when the lease expires.
  await store.putSetting("dtek_refresh_failed", "0");
  await store.putSetting("dtek_refresh_until", String(now - 1));
  const expired = await (await request("dtek", { headers })).json();
  assert.equal(expired.dtekPending, false);
  assert.equal(expired.dtekRefreshFailed, true);
  assert.equal(expired.dtek, null);
  await store.putSetting("dtek_refresh_until", "0");
  await store.putSetting(
    "dtek_snapshot",
    JSON.stringify({ ...data.dtek, checkedAt: now - 301 }),
  );
  const stale = await (await request("dtek", { headers })).json();
  assert.equal(stale.dtek, null);
});

test("rolling totals clip old outages and history keeps the latest five full intervals", async () => {
  const now = 1_800_000_000;
  const start = now - 86_400;
  const gap = 180;
  const outages = [
    [start - 7200, start - 5400],
    [start - 3600, start - 1800],
    [start - 900, start + 900],
    [start + 1800, start + 3600],
    [now - 5400, now - 3600],
    [now - 1800, now + gap],
  ];
  const samples = Array.from({ length: 541 }, (_, index) => {
    const ts = now - (540 - index) * gap;
    return {
      ts,
      state: outages.some(([from, to]) => from <= ts && ts < to) ? 0 : 1,
    };
  });
  const store = {
    samplesBetween: async (from, to) =>
      samples.filter(({ ts }) => from <= ts && ts <= to),
    samplesBefore: async (before, limit) =>
      samples.filter(({ ts }) => ts < before).slice(-limit),
  };
  const summary = await summarizeOutages(store, start, now);
  assert.equal(summary.offlineSeconds, 6300);
  assert.deepEqual(summary.intervals[0], { from: start, to: start + 900 });
  assert.deepEqual(
    await recentOutages(store, now),
    outages.slice(-5).map(([from, to]) => ({ from, to: Math.min(to, now) })),
  );
});

test("the daily report distinguishes offline time from a monitoring gap", async () => {
  const now = Date.parse("2026-12-03T10:12:00Z") / 1000;
  const store = {
    samplesBetween: async () => [
      { ts: now - 720, state: 0 },
      { ts: now - 540, state: null },
      { ts: now - 180, state: 1 },
    ],
  };
  const value = await report(store, now);
  assert.match(value, /Offline:<\/b> 3 min across 1 interval\b/);
  assert.doesNotMatch(value, /No data/);
});

test("the daily report clips midnight and bridges a single matching offline gap", async () => {
  const start = Date.parse("2026-12-02T22:00:00Z") / 1000;
  const now = start + 720;
  const store = {
    samplesBetween: async () => [
      { ts: start - 60, state: 0 },
      { ts: start + 120, state: 0 },
      { ts: start + 300, state: null },
      { ts: start + 480, state: 0 },
    ],
  };
  const value = await report(store, now);
  assert.match(value, /Offline:<\/b> 12 min across 1 interval/);
  assert.match(value, /00:00–00:12/);
});

test("live confirmation closes a recorded outage and delivers a single restoration notice", async (context) => {
  const DB = sqliteBinding();
  context.after(() => DB.sqlite.close());
  const now = 1797451900;
  DB.sqlite.prepare("INSERT INTO samples VALUES (?, 0)").run(now - 120);
  const sent = [];
  context.mock.method(globalThis, "fetch", async (url, options) => {
    if (url.includes("/token?"))
      return Response.json({
        success: true,
        result: { access_token: "test", expire_time: 3600 },
      });
    if (url.startsWith("https://openapi.tuyaeu.com/"))
      return Response.json({ success: true, result: { is_online: true } });
    assert.match(url, /api\.telegram\.org/);
    sent.push(JSON.parse(options.body));
    return Response.json({ ok: true });
  });
  const env = {
    DB,
    TELEGRAM_CHAT_ID: "42",
    TELEGRAM_TOKEN: "test",
    TUYA_CLIENT_ID: "test",
    TUYA_CLIENT_SECRET: "test",
    TUYA_DEVICE_ID: "test",
  };
  const store = createStore(DB);
  assert.equal((await refreshLivePower(env, store, now)).status, 204);
  assert.equal((await store.latest()).state, 1);
  assert.match(sent[0].text, /Power restored/);
  assert.equal((await refreshLivePower(env, store, now + 60)).status, 204);
  assert.equal(sent.length, 1);
});
test("plug connectivity warnings use existing polls and never split power history", async (context) => {
  const DB = sqliteBinding();
  context.after(() => DB.sqlite.close());
  const env = {
    DB,
    TELEGRAM_CHAT_ID: "42",
    TELEGRAM_TOKEN: "test-token",
    TUYA_CLIENT_ID: "test-id",
    TUYA_CLIENT_SECRET: "test-secret",
    TUYA_DEVICE_ID: "test-device",
    TAPO_GRID_SOURCE_ENABLED: "true",
    BLUETTI_READER_URL: "https://reader.example.com",
    BLUETTI_READER_TOKEN: "test",
  };
  const sent = [];
  let online = false;
  let tapo = true;
  let polls = 0;
  context.mock.method(globalThis, "fetch", async (url, options) => {
    if (url.includes("/token?"))
      return Response.json({
        success: true,
        result: { access_token: "test", expire_time: 3600 },
      });
    if (url.startsWith("https://openapi.tuyaeu.com/")) {
      polls++;
      return Response.json({ success: true, result: { is_online: online } });
    }
    if (url.includes("reader.example.com"))
      return Response.json({ online: tapo, watts: 0 });
    assert.match(url, /api\.telegram\.org/);
    sent.push(JSON.parse(options.body).text);
    return Response.json({ ok: true });
  });
  const now = Date.parse("2026-12-03T10:00:00Z");
  const tick = (minute) =>
    worker.scheduled({ scheduledTime: now + minute * 60000 }, env);
  await tick(0);
  online = null;
  await tick(3);
  online = false;
  await tick(6);
  await tick(9);
  assert.deepEqual(sent, []);
  await tick(12);
  await tick(15);
  assert.equal(sent.length, 1);
  assert.match(sent[0], /Tuya plug offline.*12:06/);
  assert.equal(polls, 6);
  online = true;
  await tick(18);
  await tick(21);
  assert.equal(sent.length, 2);
  assert.match(sent[1], /Tuya plug back online/);
  assert.equal(
    DB.sqlite.prepare("SELECT COUNT(*) AS n FROM samples WHERE state = 0").get()
      .n,
    0,
  );
  online = false;
  tapo = false;
  for (const minute of [24, 27, 30]) await tick(minute);
  online = true;
  await tick(33);
  assert.equal(sent.length, 4);
  assert.match(sent[2], /Power outage/);
  assert.match(sent[3], /Power restored/);
});

test("an outage remains continuous despite an 18-minute monitoring gap", async (context) => {
  const DB = sqliteBinding();
  context.after(() => DB.sqlite.close());
  const store = createStore(DB);
  const env = { TELEGRAM_CHAT_ID: "42", TELEGRAM_TOKEN: "test" };
  const sent = [];
  context.mock.method(globalThis, "fetch", async (url, options) => {
    assert.match(url, /api\.telegram\.org/);
    sent.push(JSON.parse(options.body).text);
    return Response.json({ ok: true });
  });
  const ts = (time) => Date.parse(`2026-12-03T${time}:00+02:00`) / 1000;
  const start = ts("08:00");
  const end = ts("11:46");
  for (let now = start; now < end; now += 120) {
    const state = now >= ts("10:56") && now < ts("11:14") ? null : 0;
    await store.recordSample(now, state, null, "42");
    await updatePlugLink(store, now, 0, state, "42", false);
  }

  await publishPowerRestored(env, store, end, false);
  assert.deepEqual(sent, [
    "🟢 <b>Power restored</b> · 11:46 · Offline for 3 h 46 min",
  ]);
  assert.deepEqual(await summarizeOutages(store, start, end), {
    hasData: true,
    offlineSeconds: 226 * 60,
    intervals: [{ from: start, to: end }],
  });
  assert.deepEqual(await recentOutages(store, end), [{ from: start, to: end }]);
  const day = (await dailyStatistics(store, end)).days.at(-1);
  assert.equal(day.offlineSeconds, 226 * 60);
  assert.deepEqual(day.intervals, [{ from: start, to: end }]);
  assert.match(await report(store, end), /3 h 46 min across 1 interval\b/);
  // Inference does not overwrite observations in D1.
  assert.equal(
    DB.sqlite
      .prepare("SELECT COUNT(*) AS n FROM samples WHERE state IS NULL")
      .get().n,
    9,
  );
});

test("Tuya warnings require six minutes of confirmed grid power, not an unknown state", async (context) => {
  const DB = sqliteBinding();
  context.after(() => DB.sqlite.close());
  const store = createStore(DB);
  const start = Date.parse("2026-12-03T10:00:00Z") / 1000;
  const poll = (minute, grid) =>
    updatePlugLink(store, start + minute * 60, 0, grid, "42", false);
  for (const minute of [0, 2, 4, 6]) await poll(minute, null);
  assert.equal((await store.pendingMessages("42", true)).length, 0);
  await poll(8, 1);
  await poll(10, 1);
  await poll(12, null);
  for (const minute of [14, 16, 18]) await poll(minute, 1);
  assert.equal((await store.pendingMessages("42", true)).length, 0);
  await poll(20, 1);
  const messages = await store.pendingMessages("42", true);
  assert.equal(messages.length, 1);
  assert.match(messages[0].message, /Tuya plug offline.*12:14/);
  assert.match(messages[0].message, /Power is available/);
});
