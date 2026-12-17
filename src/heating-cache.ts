import type { Env, Store } from "./types.d.ts";
import { thermostat, OfflineError, type Reading } from "./tuya-thermostat.ts";

const key = "heating_read_v1";
type Sample = { at: number; reading?: Reading; offline: boolean };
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
      return { at: entry.at, reading: entry.reading, offline: !!entry.offline };
    if (!entry.until || entry.until <= Date.now()) {
      const lease = JSON.stringify({
        until: Date.now() + 30000,
        id: crypto.randomUUID(),
      });
      if (await store.claimHeatingRead(raw, lease)) {
        const sample: Sample = { at: now, offline: false };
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
