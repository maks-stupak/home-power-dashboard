import { indoorClimate } from "./indoor-climate.ts";
import { deviceAccess } from "./kindle-auth.ts";
import { handleKindle, kindleDashboard } from "./kindle-http.ts";
import { dayStart } from "./domain.mjs";
import { onPowerObservation } from "./heating.ts";
import { handleHeating } from "./heating-http.ts";
import { handleBluetti } from "./bluetti.mjs";
import { refreshLivePower } from "./live-power.mjs";
import { handleBridgeControl } from "./battery-bridge-http.mjs";
import { handlePush } from "./battery-push.mjs";
import { sessionResponse, hasSession } from "./dashboard-auth.mjs";
import { getDashboard } from "./dashboard.mjs";
import { dailyStatistics } from "./daily-statistics.mjs";
import { outageDaysPage } from "./report.mjs";
import { fetchSchedule } from "./dtek-schedule.mjs";
import { dtekRefreshStatus, startDtekLookup } from "./dtek-dispatch.mjs";

const privateHeaders = { "cache-control": "no-store" };

/**
 * @template T
 * @param {import("./types.d.ts").Store} store
 * @param {string} key
 * @param {number} now
 * @param {() => Promise<T>} read
 * @returns {Promise<T>}
 */
async function cachedDashboardData(store, key, now, read) {
  const raw = await store.setting(key);
  const cached = /** @type {{ at: number, data: T } | null} */ (
    raw ? JSON.parse(raw) : null
  );
  if (
    cached &&
    now >= cached.at &&
    now - cached.at < 900 &&
    cached.at >= dayStart(now)
  ) {
    return cached.data;
  }
  const data = await read();
  await store.putSetting(key, JSON.stringify({ at: now, data }));
  return data;
}

/** @param {Request} request @param {import("./types.d.ts").Env} env @param {import("./types.d.ts").Store} store */
export async function handleDashboard(request, env, store) {
  const url = new URL(request.url);
  const key = env.PWA_ACCESS_KEY;
  if (!key) return new Response(null, { status: 404 });
  const now = Math.floor(Date.now() / 1000);
  if (url.pathname === "/app/api/dtek-result") {
    if (
      request.method !== "POST" ||
      !env.DTEK_RESULT_SECRET ||
      request.headers.get("authorization") !==
        `Bearer ${env.DTEK_RESULT_SECRET}`
    )
      return new Response(null, { status: 404 });
    const body = await request.json().catch(() => null);
    if (
      typeof body?.text !== "string" ||
      !body.text ||
      body.text.length > 4096
    ) {
      return new Response(null, { status: 400 });
    }
    if (body.available !== false) {
      await store.putSetting(
        "dtek_snapshot",
        JSON.stringify({ text: body.text, checkedAt: now }),
      );
      await store.putSetting("dtek_refresh_failed", "0");
    } else if (body.dashboard === true) {
      await store.putSetting("dtek_refresh_failed", "1");
    }
    if (body.dashboard !== false)
      await store.putSetting("dtek_refresh_until", "0");
    return new Response(null, { status: 204 });
  }

  if (
    request.method !== "GET" &&
    request.headers.get("origin") !== url.origin
  ) {
    return new Response(null, { status: 403 });
  }
  if (url.pathname === "/app/api/session") {
    return sessionResponse(request, key);
  }
  const device = await deviceAccess(request, env.KINDLE_TOKEN_SHA256);
  if (!device && !(await hasSession(request, key))) {
    return new Response(null, { status: 401, headers: privateHeaders });
  }
  if (request.method === "GET" && url.pathname.startsWith("/app/api/kindle/"))
    return handleKindle(url, env, store);
  if (url.pathname === "/app/api/climate" && request.method === "GET")
    return Response.json(await indoorClimate(env, store, now * 1000), {
      headers: privateHeaders,
    });
  if (url.pathname === "/app/api/heating")
    return handleHeating(request, env, store, now);
  if (url.pathname === "/app/api/bluetti")
    return handleBluetti(request, env, store);
  if (url.pathname === "/app/api/power/refresh" && request.method === "POST") {
    const response = await refreshLivePower(env, store, now);
    if (response.ok) await onPowerObservation(env, store, now);
    return response;
  }
  if (url.pathname === "/app/api/battery-bridge") {
    if (!env.BATTERY_DB && !env.BMS_INGEST_TOKEN)
      return new Response(null, { status: 404, headers: privateHeaders });
    return handleBridgeControl(request, env.BATTERY_DB ?? env.DB, now);
  }
  if (url.pathname === "/app/api/battery-push") return handlePush(request, env);
  if (url.pathname === "/app/api/outages" && request.method === "GET") {
    const before = url.searchParams.get("before");
    const cursor = before === null ? undefined : Number(before);
    if (
      cursor !== undefined &&
      (!Number.isSafeInteger(cursor) || cursor <= 0 || cursor > now)
    )
      return new Response(null, { status: 400, headers: privateHeaders });
    return Response.json(await outageDaysPage(store, now, cursor), {
      headers: privateHeaders,
    });
  }
  if (url.pathname === "/app/api/dtek-schedule" && request.method === "GET") {
    const group = env.DTEK_SCHEDULE_GROUP;
    if (!group || !/^\d{1,2}\.\d{1,2}$/.test(group))
      return new Response(null, { status: 404, headers: privateHeaders });
    try {
      return Response.json(
        await cachedDashboardData(
          store,
          `dashboard_schedule_v1:${group}`,
          now,
          () => fetchSchedule(group, now * 1000),
        ),
        {
          headers: privateHeaders,
        },
      );
    } catch {
      return new Response(null, { status: 503, headers: privateHeaders });
    }
  }
  if (url.pathname === "/app/api/dashboard" && request.method === "GET") {
    const data = await getDashboard(
      store,
      now,
      Boolean(env.BATTERY_DB || env.BMS_INGEST_TOKEN),
      Boolean(env.BATTERY_DB || env.BMS_INGEST_TOKEN),
      Boolean(env.BLUETTI_READER_URL && env.BLUETTI_READER_TOKEN),
      !device && url.searchParams.get("dtek") !== "0",
      !device && url.searchParams.get("history") !== "0",
      !device,
    );
    if (device) return kindleDashboard(data, env);
    return Response.json(
      {
        ...data,
        indoorClimate: await indoorClimate(env, store, now * 1000),
        bluettiControlEnabled: env.BLUETTI_CONTROL_ENABLED === "true",
        bluettiAutoCutoff: env.BLUETTI_AUTO_CUTOFF === "true",
      },
      {
        headers: privateHeaders,
      },
    );
  }
  if (
    url.pathname === "/app/api/daily-statistics" &&
    request.method === "GET"
  ) {
    return Response.json(
      await cachedDashboardData(
        store,
        "dashboard_daily_statistics_v2",
        now,
        () => dailyStatistics(store, now),
      ),
      {
        headers: privateHeaders,
      },
    );
  }
  if (url.pathname === "/app/api/dtek" && request.method === "GET") {
    const [snapshot, pendingUntil, failed] = await Promise.all([
      store.setting("dtek_snapshot"),
      store.setting("dtek_refresh_until"),
      store.setting("dtek_refresh_failed"),
    ]);
    return Response.json(
      {
        dtek: snapshot ? JSON.parse(snapshot) : null,
        ...dtekRefreshStatus(pendingUntil, failed, now),
        windowEnd: now,
      },
      { headers: privateHeaders },
    );
  }
  if (url.pathname === "/app/api/dtek" && request.method === "POST") {
    if (!(await store.claimDashboardRefresh(now))) {
      return new Response(null, { status: 202, headers: privateHeaders });
    }
    if (await startDtekLookup(env)) {
      return new Response(null, { status: 202, headers: privateHeaders });
    }
    await store.putSetting("dtek_refresh_failed", "1");
    await store.putSetting("dtek_refresh_until", "0");
    return new Response(null, { status: 503, headers: privateHeaders });
  }
  return new Response(null, { status: 404, headers: privateHeaders });
}
