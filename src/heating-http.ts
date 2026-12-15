import type { Env, Store } from "./types.d.ts";
import { valid } from "./tuya-thermostat.ts";
import { syncHeating } from "./heating.ts";
import type { Change } from "./heating-policy.ts";
const headers = { "cache-control": "no-store" };
function parse(value: unknown): Change | null {
  if (!value || typeof value !== "object") return null;
  if ("target" in value && valid(value.target)) return { target: value.target };
  if (
    "auto" in value &&
    typeof value.auto === "boolean" &&
    "comfort" in value &&
    valid(value.comfort) &&
    "eco" in value &&
    valid(value.eco)
  )
    return { auto: value.auto, comfort: value.comfort, eco: value.eco };
  return null;
}
export async function handleHeating(
  request: Request,
  env: Env,
  store: Store,
  now: number,
) {
  if (!["GET", "POST"].includes(request.method))
    return new Response(null, { status: 405, headers });
  const change =
    request.method === "POST"
      ? parse(await request.json().catch(() => null))
      : undefined;
  if (change === null) return new Response(null, { status: 400, headers });
  const result = await syncHeating(env, store, now, change ?? "read");
  return result
    ? Response.json(result, { headers })
    : new Response(null, { status: 409, headers });
}
