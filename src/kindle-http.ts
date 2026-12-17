import type { Env, Store } from "./types.d.ts";
import type { getDashboard } from "./dashboard.mjs";
import { external } from "./kindle.ts";
import { kyiv } from "./kindle-clock.ts";
import { indoorClimate } from "./indoor-climate.ts";

const privateHeaders = { "cache-control": "no-store" };

export function kindleDashboard(
  data: Awaited<ReturnType<typeof getDashboard>>,
  env: Env,
) {
  const { windowEnd, offlineSince, status, homeUnreachable, battery, bluetti } =
    data;
  return Response.json(
    {
      windowEnd,
      offlineSince,
      homeUnreachable,
      status,
      battery: battery && {
        chargePercent: battery.chargePercent,
        voltageVolts: battery.voltageVolts,
        currentAmps: battery.currentAmps,
        stale: battery.stale,
        forecast: battery.forecast,
      },
      bluetti: bluetti && {
        watts: bluetti.watts,
        relayOn: bluetti.relayOn,
        chargePhase: bluetti.chargePhase,
      },
      bluettiControlEnabled: env.BLUETTI_CONTROL_ENABLED === "true",
    },
    { headers: privateHeaders },
  );
}

export async function handleKindle(url: URL, env: Env, store: Store) {
  if (url.pathname === "/app/api/kindle/time")
    return Response.json(kyiv(Date.now()), { headers: privateHeaders });
  if (url.pathname === "/app/api/kindle/rooms")
    return Response.json(await indoorClimate(env, store, Date.now()), {
      headers: privateHeaders,
    });
  if (
    ["/app/api/kindle/weather", "/app/api/kindle/alerts"].includes(url.pathname)
  )
    return external(url, env, url.pathname.endsWith("/alerts"));
  return new Response(null, { status: 404, headers: privateHeaders });
}
