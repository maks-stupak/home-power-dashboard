import { timingSafeEqual } from "node:crypto";
import {
  readCurrentPower,
  readGridEvidence,
  readOutletState,
  setOutletState,
} from "./current-power.mjs";

function authorized(value, token) {
  if (!token) return false;
  const expected = Buffer.from(token.trim());
  const actual = Buffer.from(value ?? "");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function createPowerHandler({
  token,
  readPower,
  readOutlet,
  setOutlet,
}) {
  return async function getPower(request) {
    if (!authorized(request.headers.get("x-bluetti-token"), token)) {
      return new Response(null, { status: 401 });
    }
    try {
      if (request.method === "POST" && setOutlet) {
        const body = await request.json().catch(() => null);
        if (typeof body?.relayOn !== "boolean")
          return new Response(null, { status: 400 });
        const confirmed = await setOutlet(body.relayOn);
        return Response.json({ confirmed }, { status: confirmed ? 200 : 202 });
      }
      if (request.method !== "GET") return new Response(null, { status: 405 });
      if (new URL(request.url).searchParams.get("grid") === "1" && readGrid) {
        return Response.json(
          { online: await readGrid() },
          { headers: { "Cache-Control": "no-store" } },
        );
      }
      const [watts, outlet] = await Promise.all([readPower(), readOutlet?.()]);
      return Response.json(
        { watts, ...outlet },
        { headers: { "Cache-Control": "no-store" } },
      );
    } catch (error) {
      if (request.method === "POST") {
        const detail = error?.message;
        console.warn(
          "Outlet command failed",
          /^Tapo (HTTP \d+|API (-?\d+|rejected)|relay state unavailable)$/.test(
            detail,
          )
            ? detail
            : error?.name,
        );
      }
      return new Response(null, { status: 502 });
    }
  };
}

export function createTapoPowerHandler({ token, getSession }) {
  return async (request) => {
    let pendingSession;
    const session = () => (pendingSession ??= getSession());
    return createPowerHandler({
      token,
      setOutlet: async (relayOn) => setOutletState(await session(), relayOn),
      readGrid: async () => readGridEvidence(await session()),
      readPower: async () => readCurrentPower(await session()),
      readOutlet: async () =>
        readOutletState(await session()).catch(() => null),
    })(request);
  };
}
