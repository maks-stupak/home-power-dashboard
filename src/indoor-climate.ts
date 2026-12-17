import type { Env, Store } from "./types.d.ts";
import { climate } from "./kindle-rooms.ts";

export const roomLabels = { korney: "Bedroom Korney", living: "Living Room" };

function sensors(env: Env) {
  try {
    const config: unknown = JSON.parse(env.CLIMATE_SENSORS ?? "{}");
    if (!config || typeof config !== "object" || Array.isArray(config))
      return [];
    return Object.entries(config)
      .flatMap(([id, value]) =>
        typeof value === "string" &&
        /^[a-f0-9]{12}$/i.test(value) &&
        /^[a-z0-9_-]{1,32}$/.test(id)
          ? [
              {
                id,
                mac: value.toLowerCase(),
                label: roomLabels[id as keyof typeof roomLabels] ?? id,
              },
            ]
          : [],
      )
      .slice(0, 16);
  } catch {
    return [];
  }
}

export function decodeBTHome(hex: string) {
  if (!/^(?:[a-f0-9]{2}){2,31}$/i.test(hex)) return null;
  const data = Uint8Array.from(hex.match(/../g)!, (byte) => parseInt(byte, 16));
  if ((data[0] & 0xe1) !== 0x40) return null;
  const sizes: Record<number, number> = {
    0: 1,
    1: 1,
    2: 2,
    3: 2,
    12: 2,
    0x2e: 1,
    0x3b: 1,
    0x45: 2,
  };
  let temperature, humidity, battery;
  for (let i = 1; i < data.length;) {
    const type = data[i++];
    const size = sizes[type];
    if (!size || i + size > data.length) return null;
    const value = data[i] | (size === 2 ? data[i + 1] << 8 : 0);
    i += size;
    const signed = value >= 0x8000 ? value - 0x10000 : value;
    if (type === 1) battery = value;
    if (type === 2) temperature = signed / 100;
    if (type === 0x45) temperature = signed / 10;
    if (type === 3) humidity = value / 100;
    if (type === 0x2e) humidity = value;
  }
  if (
    temperature === undefined ||
    temperature < -50 ||
    temperature > 100 ||
    humidity === undefined ||
    humidity > 100 ||
    battery === undefined ||
    battery > 100
  )
    return null;
  return { temperature, humidity, battery };
}

export async function receiveClimate(
  request: Request,
  env: Env,
  store: Store,
  now: number,
) {
  if (!env.CLIMATE_INGEST_TOKEN || request.method !== "POST")
    return new Response(null, { status: 404 });
  if (
    request.headers.get("authorization") !==
    `Bearer ${env.CLIMATE_INGEST_TOKEN}`
  )
    return new Response(null, { status: 401 });
  const body = await request.text();
  if (body.length > 2048) return new Response(null, { status: 413 });
  let packets: unknown;
  try {
    packets = JSON.parse(body);
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!packets || typeof packets !== "object" || Array.isArray(packets))
    return new Response(null, { status: 400 });
  const configured = sensors(env);
  const written = await Promise.all(
    configured.map(async ({ id, mac }) => {
      const packet: unknown = (packets as Record<string, unknown>)[mac];
      const sample = typeof packet === "string" ? decodeBTHome(packet) : null;
      if (!sample) return false;
      await store.putSetting(
        "climate_ble_" + id,
        JSON.stringify({ ...sample, measuredAt: now }),
      );
      return true;
    }),
  );
  return new Response(null, { status: written.includes(true) ? 204 : 422 });
}

export async function indoorClimate(env: Env, store: Store, now: number) {
  const configured = new Map(sensors(env).map(({ id, label }) => [id, label]));
  return Promise.all(
    [...new Map([...Object.entries(roomLabels), ...configured])].map(
      async ([id, label]) => {
        if (configured.has(id)) {
          return {
            id,
            label,
            ...climate((await store.setting("climate_ble_" + id)) ?? null, now),
          };
        }
        const legacyId = await store.setting("climate_id_" + id);
        const legacy = legacyId
          ? await store.setting("climate_sample_" + legacyId)
          : undefined;
        return { id, label, ...climate(legacy ?? null, now) };
      },
    ),
  );
}
