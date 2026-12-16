import type { Env, Store } from "./types.d.ts";
import { gridStatus } from "./grid-status.mjs";
import { latestLivePower } from "./live-power.mjs";
import {
  thermostat,
  valid,
  OfflineError,
  type Reading,
} from "./tuya-thermostat.ts";
import {
  applyChange,
  defaults,
  queue,
  transition,
  type Settings,
  type Change,
} from "./heating-policy.ts";
const key = "heating";
async function power(env: Env, store: Store, now: number) {
  const bridge = Boolean(env.BMS_INGEST_TOKEN);
  const [latest, live, heartbeat] = await Promise.all([
    store.latest(),
    latestLivePower(store),
    bridge ? store.bridgeLastSeen() : null,
  ]);
  return gridStatus(latest, live, heartbeat, bridge, now).current;
}

export async function syncHeating(
  env: Env,
  store: Store,
  now: number,
  action: Change | "read" | "tick",
) {
  const until = Date.now() + 120000;
  if (action !== "read" && !(await store.claimHeating(until, Date.now())))
    return;
  try {
    const s: Settings = {
      ...defaults,
      ...JSON.parse((await store.setting(key)) ?? "{}"),
    };
    const save = () => store.putSetting(key, JSON.stringify(s));
    const grid = await power(env, store, now);

    const change = typeof action === "object" ? action : null;
    if (change) applyChange(s, change);
    const previous = s.grid;
    if (action !== "read") transition(s, grid);
    if (change || previous !== s.grid) await save();
    const due =
      action !== "read" &&
      s.pending !== undefined &&
      (!s.auto || grid !== null) &&
      s.attempts < 3 &&
      now >= s.retryAt;
    if (action === "tick" && !due) return;

    let reading: Reading | undefined;
    let offline = false;
    try {
      const device = await thermostat(env, store);
      reading = await device.read();
      const target = s.pending;
      if (target !== undefined && (!s.auto || grid !== null)) {
        if (reading.target === target) {
          queue(s);
          if (action !== "read") await save();
        } else if (due) {
          if (
            !valid(target) ||
            target < reading.min ||
            target > reading.max ||
            !reading.manual
          ) {
            s.attempts = 3;
            await save();
          } else {
            await device.write(target);
            await new Promise((resolve) => setTimeout(resolve, 1500));
            reading = await device.read();
            if (reading.target !== target) throw Error("Not confirmed");
            queue(s);
            await save();
          }
        }
      }
    } catch (error) {
      offline = error instanceof OfflineError;
      if (due) {
        s.attempts++;
        s.retryAt = now + 60 * s.attempts;
        await save();
      }
      reading = undefined;
    }
    if (action === "tick") return;
    const sync = () => {
      if (s.auto && grid === null) return "Grid unknown · holding";
      if (s.auto && grid !== s.grid) return "Waiting for automatic update";
      if (s.pending !== undefined)
        return s.attempts >= 3
          ? "Not confirmed · check thermostat"
          : "Awaiting confirmation · retry scheduled";
      if (!reading) return "Thermostat unavailable";
      if (reading.state === "Fault") return "Thermostat fault";
      if (!reading.manual) return "Check device mode";
      if (s.auto && reading.target !== (grid === 1 ? s.comfort : s.eco))
        return "Target differs · save to apply preset";
      return "Synced";
    };
    return {
      offline,
      grid,
      pending:
        (!s.auto || grid !== null) &&
        ((s.pending !== undefined && s.attempts < 3) ||
          (s.auto && s.grid !== grid)),
      auto: s.auto,
      comfort: s.comfort,
      eco: s.eco,
      reading,
      mode: !s.auto
        ? "Manual"
        : grid === null
          ? "Auto · waiting"
          : grid === 1
            ? "Comfort"
            : "Eco",
      sync: sync(),
    };
  } finally {
    if (action !== "read") await store.releaseHeating(until);
  }
}
export async function tickHeating(env: Env, store: Store, now: number) {
  const s = JSON.parse((await store.setting(key)) ?? "null");
  if (!s?.auto && s?.pending === undefined) return;
  if (
    (s.auto && (await power(env, store, now)) !== s.grid) ||
    (s.pending !== undefined && s.attempts < 3 && now >= s.retryAt)
  )
    await syncHeating(env, store, now, "tick");
}

// Never advance a heating transition or retry a pending setpoint on a keypad action.
export async function setChildLock(env: Env, store: Store, locked: boolean) {
  const until = Date.now() + 120000;
  if (!(await store.claimHeating(until, Date.now()))) return "busy";
  try {
    const device = await thermostat(env, store);
    const initial = (await device.read()).childLock;
    if (initial === null) return "unconfirmed";
    if (initial === locked) return "confirmed";
    await device.setChildLock(locked);
    for (const delay of [1500, 2500]) {
      await new Promise((resolve) => setTimeout(resolve, delay));
      if ((await device.read()).childLock === locked) return "confirmed";
    }
    return "unconfirmed";
  } catch {
    return "unconfirmed";
  } finally {
    await store.releaseHeating(until);
  }
}
