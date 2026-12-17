import { site, roomKeys, type Site } from "./kindle-site.ts";
import type { Env, Store } from "./types.d.ts";
import { localDate, localTime } from "./domain.mjs";

export function kyiv(now: number) {
  const date = localDate.format(now);
  const offset = (ms: number) => Number(localTime.format(ms).slice(0, 2));
  const midnight = Date.parse(date);
  return {
    date,
    time: localTime.format(now),
    now,
    dst: [0, 1].map(
      (i) =>
        offset(midnight + i * 86400000 + 43200000) -
        offset(midnight + i * 86400000) -
        12,
    ),
  };
}

export function alertStatus(map: unknown, ids: Site["alertIds"]) {
  if (typeof map !== "string") return "unknown";
  const levels = ids.map((id) => map[id]);
  if (levels.includes("A")) return "active";
  return levels[0] === "N" &&
    levels.slice(1).every((x) => x === "N" || x === "P")
    ? "clear"
    : "unknown";
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("Invalid data");
  return Object.fromEntries(Object.entries(value));
}
function degrees(n: unknown) {
  if (typeof n !== "number" || !Number.isFinite(n) || Math.abs(n) > 90)
    throw Error("Invalid temperature");
  return Math.round(n);
}
export function weather(data: unknown, now: number) {
  const source = object(data),
    current = object(source.current),
    daily = object(source.daily);
  const first = (a: unknown): unknown => (Array.isArray(a) ? a[0] : null);
  const code = current.weather_code,
    at = current.time;
  if (
    typeof at !== "number" ||
    Math.abs(now - at * 1000) > 1800000 ||
    typeof code !== "number" ||
    !Number.isInteger(code) ||
    code < 0 ||
    code > 99 ||
    localDate.format(Number(first(daily.time)) * 1000) !== localDate.format(now)
  )
    throw Error("Stale weather");
  return {
    temp: degrees(current.temperature_2m),
    low: degrees(first(daily.temperature_2m_min)),
    high: degrees(first(daily.temperature_2m_max)),
    code,
  };
}
export function climate(raw: string | null, now: number) {
  if (!raw) return { status: "Sensor pending" };
  try {
    const s = object(JSON.parse(raw));
    if (s.online === false) return { status: "Offline" };
    if (
      typeof s.measuredAt !== "number" ||
      s.measuredAt > now ||
      now - s.measuredAt > 300000
    )
      return { status: "Stale" };
    const temperature =
      typeof s.temperature === "number" && Math.abs(s.temperature) < 100
        ? s.temperature
        : null;
    const humidity =
      typeof s.humidity === "number" && s.humidity >= 0 && s.humidity <= 100
        ? s.humidity
        : null;
    return {
      temperature,
      humidity,
      status:
        temperature === null || humidity === null
          ? "Missing reading"
          : "Connected",
    };
  } catch {
    return { status: "Unavailable" };
  }
}
export async function rooms(store: Store, now: number) {
  return Promise.all(
    roomKeys.map(async (room) => {
      const id = await store.setting("climate_id_" + room);
      return id
        ? climate((await store.setting("climate_sample_" + id)) ?? "{}", now)
        : climate(null, now);
    }),
  );
}
const forecast = (location: Site) =>
  "https://api.open-meteo.com/v1/forecast?latitude=" +
  location.latitude +
  "&longitude=" +
  location.longitude +
  "&timezone=Europe%2FKyiv&timeformat=unixtime&forecast_days=1&current=temperature_2m,weather_code&daily=temperature_2m_min,temperature_2m_max";
export async function external(
  url: URL,
  env: Env,
  alerts: boolean,
  cache: Cache = caches.default,
  location: Site | undefined = site,
) {
  const ttl = alerts ? 45 : 720;
  const headers = { "cache-control": "no-store" };
  const token = env.ALERTS_IN_UA_TOKEN;
  const unavailable = () => new Response(null, { status: 503, headers });
  if (!location || (alerts && !token)) return unavailable();
  const key = new Request(
    url.origin +
      "/_kindle/" +
      (alerts
        ? "air/" + location.alertIds.join("-")
        : "weather/" + location.latitude + "/" + location.longitude),
  );
  try {
    const cached = await cache.match(key);
    if (cached)
      return new Response(cached.body, { headers, status: cached.status });
    const result = await fetch(
      alerts
        ? "https://api.alerts.in.ua/v1/iot/active_air_raid_alerts.json"
        : forecast(location),
      {
        headers: alerts ? { Authorization: "Bearer " + token } : {},
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!result.ok) {
      await cache.put(
        key,
        new Response(null, {
          status: 503,
          headers: {
            "cache-control":
              "public, max-age=" + (result.status === 429 ? 120 : ttl),
          },
        }),
      );
      return unavailable();
    }
    const raw: unknown = await result.json(),
      at = Date.now();
    const value = {
      at,
      value: alerts ? alertStatus(raw, location.alertIds) : weather(raw, at),
    };
    await cache.put(
      key,
      Response.json(value, {
        headers: { "cache-control": "public, max-age=" + ttl },
      }),
    );
    return Response.json(value, { headers });
  } catch {
    return unavailable();
  }
}
