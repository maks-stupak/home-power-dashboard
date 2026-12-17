import type { Env, Store } from "./types.d.ts";
import { tuyaRequest } from "./tuya.mjs";
export const valid = (n: unknown): n is number =>
  typeof n === "number" && n >= 5 && n <= 35 && Number.isInteger(n * 2);
export async function thermostat(env: Env, store: Store) {
  const get = (path: string, body = "") => tuyaRequest(env, store, path, body);
  let id = await store.setting("heating_device");
  if (!id) {
    const plug = await get(
      "/v1.0/devices/" + encodeURIComponent(env.TUYA_DEVICE_ID),
    );
    const devices = await get(
      "/v1.0/users/" + encodeURIComponent(plug.uid) + "/devices",
    );
    const matches = devices.filter(
      (d: { name: string; category: string }) =>
        d.name === "Floor Heating" && d.category === "wk",
    );
    if (matches.length !== 1 || !matches[0].id)
      throw Error("Thermostat unavailable");
    id = String(matches[0].id);
    await store.putSetting("heating_device", id);
  }
  const device = encodeURIComponent(id);
  const path = "/v2.0/cloud/thing/" + device;
  const info = await get(path);
  if (info.is_online !== true) throw new OfflineError();
  if (info.category !== "wk") throw Error("Unexpected device");
  return {
    async read() {
      const { properties } = await get(path + "/shadow/properties");
      const dp = Object.fromEntries(
        properties.map((p: { code: string; value: unknown }) => [
          p.code,
          p.value,
        ]),
      );
      return decodeReading(dp);
    },
    async setChildLock(locked: boolean) {
      const ok = await get(
        "/v1.0/devices/" + device + "/commands",
        JSON.stringify({ commands: [{ code: "child_lock", value: locked }] }),
      );
      if (ok !== true) throw Error("Child lock rejected");
    },
    async write(target: number) {
      const ok = await get(
        "/v1.0/devices/" + device + "/commands",
        JSON.stringify({
          commands: [{ code: "temp_set", value: target * 10 }],
        }),
      );
      if (ok !== true) throw Error("Command rejected");
    },
  };
}

export function decodeReading(dp: Record<string, unknown>) {
  const number = (key: string) => {
    const value = dp[key];
    return typeof value === "number" ? value : NaN;
  };
  // BOT-R9HB-WIFI reports tenths of a degree, including its configured limits.
  const min = Math.max(50, number("lower_temp")) / 10,
    max = Math.min(350, number("upper_temp")) / 10;
  if (
    dp.temp_unit_convert !== "c" ||
    !valid(min) ||
    !valid(max) ||
    min > max ||
    !Number.isInteger(number("temp_set")) ||
    !Number.isInteger(number("temp_current"))
  )
    throw Error("Unsupported thermostat");
  return {
    min,
    max,
    childLock: typeof dp.child_lock === "boolean" ? dp.child_lock : null,
    target: number("temp_set") / 10,
    room: number("temp_current") / 10,
    battery:
      Number.isInteger(number("battery_percentage")) &&
      number("battery_percentage") >= 0 &&
      number("battery_percentage") <= 100
        ? number("battery_percentage")
        : null,
    state: dp.fault
      ? "Fault"
      : dp.switch === false
        ? "Off"
        : dp.work_state === "open"
          ? "Heating"
          : dp.work_state === "close"
            ? "Idle"
            : "Unknown",
    manual: dp.mode === "manual" && !dp.fault,
  };
}

export class OfflineError extends Error {}
export type Reading = Awaited<
  ReturnType<Awaited<ReturnType<typeof thermostat>>["read"]>
>;
