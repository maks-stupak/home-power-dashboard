import type { Env, Store } from "./types.d.ts";

const key = "heating_demand_event";
const encoder = new TextEncoder();
type Demand = { at: number; state: "Heating" | "Idle" };

export function latestDemand(
  data: unknown,
  heater: string,
  now: number,
): Demand | undefined {
  const event = data as {
    bizCode?: string;
    bizData?: { devId?: string; properties?: unknown[] };
  };
  if (
    event?.bizCode !== "devicePropertyMessage" ||
    event.bizData?.devId !== heater ||
    !Array.isArray(event.bizData.properties)
  )
    return;
  let latest: Demand | undefined;
  for (const item of event.bizData.properties) {
    const p = item as { code?: string; value?: unknown; time?: unknown };
    if (
      p?.code !== "work_state" ||
      (p.value !== "open" && p.value !== "close") ||
      typeof p.time !== "number" ||
      !Number.isSafeInteger(p.time) ||
      p.time <= 0 ||
      p.time > now + 5_000 ||
      (latest && p.time <= latest.at)
    )
      continue;
    latest = { at: p.time, state: p.value === "open" ? "Heating" : "Idle" };
  }
  return latest;
}

async function md5(value: string) {
  const bytes = await crypto.subtle.digest("MD5", encoder.encode(value));
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

function fromBase64(raw: string) {
  return Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
}

export async function readDemandFeed(store: Store, now: number) {
  const raw = await store.setting(key);
  const data: { seen?: number; demand?: Demand } = raw ? JSON.parse(raw) : {};
  if (data.seen !== undefined && now - data.seen <= 120_000) return data;
}

export async function currentDemand(store: Store, now: number) {
  return (await readDemandFeed(store, now))?.demand;
}

export async function pollHeatingEvents(env: Env, store: Store) {
  const heater = await store.setting("heating_device");
  const channel = env.TUYA_HEATING_EVENTS;
  if (!heater || (channel !== "event" && channel !== "event-test")) return;
  const user = env.TUYA_CLIENT_ID;
  const secret = env.TUYA_CLIENT_SECRET;
  const password = (await md5(user + (await md5(secret)))).slice(8, 24);
  const aes = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret.slice(8, 24)),
    "AES-GCM",
    false,
    ["decrypt"],
  );
  const endpoint =
    "https://mqe.tuyaeu.com:8285/ws/v2/consumer/persistent/" +
    encodeURIComponent(user) +
    "/out/" +
    channel +
    "/" +
    encodeURIComponent(user) +
    "-sub?subscriptionType=Failover&ackTimeoutMillis=30000&receiverQueueSize=20";
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), 8_000);
  const response = await fetch(endpoint, {
    headers: { upgrade: "websocket", username: user, password },
    redirect: "manual",
    signal: timeout.signal,
  }).finally(() => clearTimeout(timer));
  const socket = response.webSocket;
  if (!socket) throw Error("Tuya event queue HTTP " + response.status);

  const previous = await store.setting(key);
  let demand: Demand | undefined = previous
    ? JSON.parse(previous).demand
    : undefined;
  await store.putSetting(key, JSON.stringify({ seen: Date.now(), demand }));
  let processing = Promise.resolve();
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      socket.close(1000, "Poll complete");
      resolve();
    }, 24_000);
    const finish = () => {
      clearTimeout(timer);
      resolve();
    };
    socket.addEventListener("close", finish);
    socket.addEventListener("error", finish);
    socket.addEventListener("message", (message) => {
      processing = processing
        .then(async () => {
          const outer = JSON.parse(String(message.data));
          const payload = JSON.parse(
            new TextDecoder().decode(fromBase64(outer.payload)),
          );
          const raw = fromBase64(payload.data);
          const decoded = await crypto.subtle.decrypt(
            { name: "AES-GCM", iv: raw.slice(0, 12) },
            aes,
            raw.slice(12),
          );
          const now = Date.now();
          const update = latestDemand(
            JSON.parse(new TextDecoder().decode(decoded)),
            heater,
            now,
          );
          if (update && (!demand || update.at > demand.at)) {
            await store.putSetting(
              key,
              JSON.stringify({ seen: now, demand: update }),
            );
            demand = update;
          }
          if (
            socket.readyState === WebSocket.OPEN &&
            typeof outer.messageId === "string"
          )
            socket.send(JSON.stringify({ messageId: outer.messageId }));
        })
        .catch((error) =>
          console.warn("Tuya heating event processing failed", error?.name),
        );
    });
    socket.accept();
  });
  await processing;
}
