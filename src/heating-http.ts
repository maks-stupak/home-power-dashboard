import type { Env, Store } from "./types.d.ts";
import { valid } from "./tuya-thermostat.ts";
import { syncHeating, setChildLock } from "./heating.ts";
import type { Change, Adjustment } from "./heating-policy.ts";
const headers = { "cache-control": "no-store" };
function parse(value: unknown): Adjustment | Change | null {
  if (!value || typeof value !== "object") return null;
  if ("profile" in value) {
    const { profile } = value;
    if (
      Object.keys(value).length === 3 &&
      (profile === "grid" || profile === "eco" || profile === "manual") &&
      "expected" in value &&
      valid(value.expected) &&
      "step" in value &&
      (value.step === 0.5 || value.step === -0.5) &&
      valid(value.expected + value.step)
    )
      return { profile, expected: value.expected, step: value.step };
    return null;
  }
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
  const body =
    request.method === "POST"
      ? await request.json<unknown>().catch(() => null)
      : undefined;
  if (body && typeof body === "object" && "childLock" in body) {
    if (typeof body.childLock !== "boolean" || Object.keys(body).length !== 1)
      return new Response(null, { status: 400, headers });
    const result = await setChildLock(env, store, body.childLock);
    if (result !== "confirmed")
      return new Response(null, {
        status: result === "busy" ? 409 : 503,
        headers,
      });
    return Response.json({ childLock: body.childLock }, { headers });
  }
  const change = request.method === "POST" ? parse(body) : undefined;
  if (change === null) return new Response(null, { status: 400, headers });
  const result = await syncHeating(env, store, now, change ?? "read");
  return result
    ? Response.json(result, { headers })
    : new Response(null, { status: 409, headers });
}
