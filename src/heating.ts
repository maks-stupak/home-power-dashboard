import { readDemandFeed } from "./heating-events.ts";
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
  type Adjustment,
} from "./heating-policy.ts";
import { sharedReading, invalidateReading } from "./heating-cache.ts";
const key = "heating";
async function power(env: Env, store: Store, now: number) {
  const bridge = Boolean(env.BATTERY_DB || env.BMS_INGEST_TOKEN);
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
  action: Adjustment | Change | "read" | "tick",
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

    if (action === "read") return readHeating(env, store, now, s, grid);

    const change = typeof action === "object" ? action : null;
    if (change && "profile" in change) {
      const active = !s.auto
        ? "manual"
        : grid === 1
          ? "grid"
          : grid === 0
            ? "eco"
            : null;
      if (active !== change.profile || s.pending !== undefined) return;
      const reading = await thermostat(env, store)
        .then((d) => d.read())
        .catch(() => null);
      const target = change.expected + change.step;
      if (
        !reading?.manual ||
        reading.target !== change.expected ||
        target < reading.min ||
        target > reading.max
      )
        return;
      if (s.auto) {
        const field = grid === 1 ? "comfort" : "eco";
        if (
          s[field] !== change.expected ||
          s.grid !== grid ||
          (await power(env, store, now)) !== grid
        )
          return;
        s[field] = target;
      }
      queue(s, target);
    } else if (change) applyChange(s, change);
    const previous = s.grid;
    transition(s, grid);
    if (change || previous !== s.grid) await save();
    const due =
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
          await save();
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
            // Power may have changed during the Tuya reads. Never send a stale profile.
            const latestGrid = s.auto ? await power(env, store, now) : grid;
            if (latestGrid !== grid) {
              if (action === "tick") return;
              return syncSnapshot(s, latestGrid, reading, false);
            }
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
    return {
      ...syncSnapshot(s, grid, reading, offline),
      measuredAt: now,
    };
  } finally {
    if (action !== "read") await finishWrite(store, until);
  }
}
async function readHeating(
  env: Env,
  store: Store,
  now: number,
  settings: Settings,
  grid: 0 | 1 | null,
) {
  const sample = await sharedReading(env, store, now);
  if (!sample) return;
  if (
    sample.reading &&
    sample.reading.target === settings.pending &&
    (!settings.auto || grid !== null)
  )
    queue(settings);
  const feed =
    env.TUYA_HEATING_EVENTS &&
    sample.reading &&
    sample.reading.state !== "Fault" &&
    sample.reading.state !== "Off"
      ? await readDemandFeed(store, Date.now())
      : undefined;
  const demand = feed?.demand;
  const event =
    demand && demand.at >= (sample.demandAt ?? 0) * 1000 ? demand : undefined;
  const reading =
    sample.reading && event
      ? { ...sample.reading, state: event.state }
      : sample.reading;
  return {
    ...syncSnapshot(settings, grid, reading, sample.offline),
    demandEventAt: event?.at,
    demandFeedAt: feed?.seen,
    measuredAt: sample.at,
  };
}

function syncSnapshot(
  s: Settings,
  grid: 0 | 1 | null,
  reading: Reading | undefined,
  offline: boolean,
) {
  const desired =
    s.auto && grid !== null ? (grid === 1 ? s.comfort : s.eco) : undefined;
  const profile = grid === 1 ? "Comfort" : "Eco";
  const matches = desired !== undefined && reading?.target === desired;
  const switching = s.auto && grid !== null && grid !== s.grid;
  const pending =
    (!s.auto || grid !== null) &&
    (switching || (s.pending !== undefined && s.attempts < 3));
  const sync = () => {
    if (s.auto && grid === null) return "Grid unknown · holding";
    if (switching) return "Checking automatic update";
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
    pending,
    desired,
    auto: s.auto,
    comfort: s.comfort,
    eco: s.eco,
    reading,
    mode: !s.auto
      ? "Manual"
      : grid === null
        ? "Auto · waiting"
        : matches
          ? profile
          : pending
            ? "Switching to " + profile
            : !reading || s.pending !== undefined
              ? "Unconfirmed"
              : "Override",
    sync: sync(),
  };
}
export async function onPowerObservation(env: Env, store: Store, now: number) {
  try {
    const s: Settings | null = JSON.parse((await store.setting(key)) ?? "null");
    if (!s?.auto) return;
    const grid = await power(env, store, now);
    if (grid !== null && grid !== s.grid)
      await syncHeating(env, store, now, "tick");
  } catch {
    console.warn("Heating observation failed");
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
    await finishWrite(store, until);
  }
}

async function finishWrite(store: Store, until: number) {
  try {
    await invalidateReading(store);
  } finally {
    await store.releaseHeating(until);
  }
}
