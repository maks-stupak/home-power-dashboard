import { writeFile } from "node:fs/promises";
import { external } from "../src/kindle.ts";
const [host, file] = process.argv.slice(2);
const origin = new URL(host).origin;
const key = process.env.PWA_ACCESS_KEY;
if (!file || !key || !origin.startsWith("https://") || host !== origin)
  throw Error("Supply HTTPS origin, destination and PWA_ACCESS_KEY");
const url = origin + "/app/api/";
const sign = await fetch(url + "session", {
  method: "POST",
  redirect: "error",
  headers: { Origin: origin, "Content-Type": "application/json" },
  body: JSON.stringify({ key }),
  signal: AbortSignal.timeout(10000),
});
if (sign.status !== 204) throw Error("Sign-in failed: " + sign.status);
const cookie = sign.headers.get("set-cookie")?.split(";")[0];
if (!/^__Secure-home_power=[a-f0-9]{64}$/.test(cookie))
  throw Error("Unexpected session");
async function get(path) {
  const r = await fetch(url + path, {
    headers: { Cookie: cookie },
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  });
  console.log(path, r.status);
  return r.ok ? r.json() : null;
}
const [d, h, s, w] = await Promise.all([
  get("dashboard"),
  get("heating").catch(() => null),
  get("dtek-schedule").catch(() => null),
  external(new URL(origin), {}, false, {
    match: async () => null,
    put: async () => {},
  })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null),
]);
if (!Number.isInteger(d?.windowEnd)) throw Error("Missing dashboard");
function pick(data, fields) {
  if (!data) return null;
  return Object.fromEntries(fields.map((k) => [k, data[k]]));
}
const day = (x) =>
  x && {
    ...pick(x, ["date", "status"]),
    windows: x.windows?.map((i) => pick(i, ["start", "end"])),
  };
const snapshot = {
  dashboard: {
    ...pick(d, ["windowEnd", "offlineSince", "status"]),
    battery: d.battery && {
      ...pick(d.battery, [
        "chargePercent",
        "voltageVolts",
        "currentAmps",
        "stale",
      ]),
      forecast: pick(d.battery.forecast, ["seconds", "targetPercent"]),
    },
    bluetti: pick(d.bluetti, ["watts", "relayOn", "chargePhase"]),
  },
  heating: h && {
    ...pick(h, ["auto", "grid", "desired"]),
    reading: pick(h.reading, ["room", "target", "state"]),
  },
  schedule: s && { today: day(s.today), tomorrow: day(s.tomorrow) },
  weather: w?.value,
};
const json = JSON.stringify(snapshot);
if (json.includes(cookie) || json.includes(cookie.split("=")[1]))
  throw Error("Unexpected response");
await writeFile(file, json, { flag: "wx", mode: 0o600 });
console.log(
  "Snapshot created",
  new Date(d.windowEnd * 1000).toISOString(),
  !!h?.reading,
  !!s,
  !!w,
);
