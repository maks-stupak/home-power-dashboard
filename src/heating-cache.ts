import { currentDemand } from "./heating-events.ts";
import { tuyaRequest } from "./tuya.mjs";
import type { Env, Store } from "./types.d.ts";
import {
  thermostat,
  OfflineError,
  decodeReading,
  type Reading,
} from "./tuya-thermostat.ts";

const key = "heating_read_v1";
type Sample = {
  at: number;
  reading?: Reading;
  offline: boolean;
  demandAt?: number;
};
type Entry = Partial<Sample> & { until?: number };

export async function invalidateReading(store: Store) {
  await store.putSetting(key, "{}");
}

export async function sharedReading(
  env: Env,
  store: Store,
  now: number,
): Promise<Sample | undefined> {
  const ttl = env.HEATING_POLL_SECONDS === "60" ? 60 : 300;
  for (let attempt = 0; attempt < 9; attempt++) {
    const raw = await store.setting(key);
    let entry: Entry = {};
    try {
      entry = JSON.parse(raw ?? "{}") ?? {};
    } catch {
      entry = {};
    }
    if (entry.at !== undefined && now >= entry.at && now - entry.at < ttl)
      return {
        at: entry.at,
        reading: entry.reading,
        offline: !!entry.offline,
        demandAt: entry.demandAt,
      };
    if (!entry.until || entry.until <= Date.now()) {
      const lease = JSON.stringify({
        until: Date.now() + 30000,
        id: crypto.randomUUID(),
      });
      if (await store.claimHeatingRead(raw, lease)) {
        const sample: Sample = { at: now, offline: false, demandAt: now };
        try {
          sample.reading = await (await thermostat(env, store)).read();
        } catch (error) {
          sample.offline = error instanceof OfflineError;
        }
        if (await store.claimHeatingRead(lease, JSON.stringify(sample)))
          return sample;
        return;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

export async function readTuyaDevices(
  env: Env,
  store: Store,
  now: number,
): Promise<0 | 1 | null> {
  const id = await store.setting("heating_device");
  if (!id) return null;
  const uidKey = "tuya_monitor_owner";
  let uid = await store.setting(uidKey);
  if (!uid) {
    const device = await tuyaRequest(
      env,
      store,
      "/v1.0/devices/" + encodeURIComponent(env.TUYA_DEVICE_ID),
    );
    if (typeof device?.uid !== "string" || !device.uid) return null;
    uid = device.uid as string;
    await store.putSetting(uidKey, uid);
  }
  const previous = await store.setting(key);
  const devices = await tuyaRequest(
    env,
    store,
    "/v1.0/users/" + encodeURIComponent(uid) + "/devices",
  );
  if (!Array.isArray(devices)) return null;
  const plug = devices.find((device) => device?.id === env.TUYA_DEVICE_ID);
  const heater = devices.find(
    (device) => device?.id === id && device.category === "wk",
  );
  if (typeof heater?.online === "boolean") {
    const entry: Entry = JSON.parse(previous ?? "{}") ?? {};
    if (!entry.until && (entry.at ?? -1) < now) {
      const sample: Sample & { demandAt?: number } = {
        at: now,
        offline: !heater.online,
      };
      if (heater.online && Array.isArray(heater.status)) {
        try {
          sample.reading = decodeReading(
            Object.fromEntries(
              heater.status.map(
                ({ code, value }: { code: string; value: unknown }) => [
                  code,
                  value,
                ],
              ),
            ),
          );
        } catch {
          // Use the dedicated read path if the provider omits required properties.
        }
      }
      if (
        sample.reading?.state === "Unknown" &&
        entry.demandAt !== undefined &&
        now - entry.demandAt < 900 &&
        (entry.reading?.state === "Heating" || entry.reading?.state === "Idle")
      ) {
        sample.reading.state = entry.reading.state;
      }
      if (
        sample.reading &&
        sample.reading.state === "Unknown" &&
        now - (entry.demandAt ?? -900) >= 900 &&
        !(env.TUYA_HEATING_EVENTS && (await currentDemand(store, Date.now())))
      ) {
        const reading = sample.reading;
        const { properties } = await tuyaRequest(
          env,
          store,
          "/v2.0/cloud/thing/" +
            encodeURIComponent(id) +
            "/shadow/properties?codes=work_state",
        ).catch(() => ({ properties: [] }));
        const demand = Array.isArray(properties)
          ? properties.find((property) => property?.code === "work_state")
              ?.value
          : undefined;
        if (demand === "open" || demand === "close")
          reading.state = demand === "open" ? "Heating" : "Idle";
        sample.demandAt = now;
      } else {
        sample.demandAt = entry.demandAt;
      }
      if (sample.reading || sample.offline)
        await store.claimHeatingRead(previous, JSON.stringify(sample));
    }
  }
  return typeof plug?.online === "boolean" ? (plug.online ? 1 : 0) : null;
}
