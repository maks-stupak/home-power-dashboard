import { buildPushPayload } from "@block65/webcrypto-web-push";
import { pushAuthorization } from "./push-authorization.mjs";

/** @typedef {import("@block65/webcrypto-web-push").PushSubscription} Subscription */
/** @typedef {import("./types.d.ts").Env} Env */
const noStore = { "cache-control": "no-store" };

/** @param {Env} env */
const vapid = (env) => ({
  subject: env.PUSH_SUBJECT,
  publicKey: env.PUSH_PUBLIC_KEY,
  privateKey: env.PUSH_PRIVATE_KEY,
});

/** @param {Env} env */
function enabled(env) {
  return Boolean(env.PUSH_SUBJECT && env.PUSH_PUBLIC_KEY);
}

/** @param {unknown} endpoint */
function allowedEndpoint(endpoint) {
  if (typeof endpoint !== "string" || endpoint.length > 2048) return false;
  const url = URL.parse(endpoint);
  if (
    !url ||
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    url.hash
  )
    return false;
  return (
    [
      "fcm.googleapis.com",
      "updates.push.services.mozilla.com",
      "web.push.apple.com",
    ].includes(url.hostname) || url.hostname.endsWith(".notify.windows.com")
  );
}

/** @param {unknown} input @returns {Subscription | null} */
function subscriptionFrom(input) {
  if (!input || typeof input !== "object") return null;
  const sub = /** @type {Subscription} */ (input);
  if (
    !allowedEndpoint(sub.endpoint) ||
    typeof sub.keys?.p256dh !== "string" ||
    !/^B[A-Za-z0-9_-]{86}$/.test(sub.keys.p256dh) ||
    typeof sub.keys?.auth !== "string" ||
    !/^[A-Za-z0-9_-]{22}$/.test(sub.keys.auth)
  )
    return null;
  return {
    endpoint: sub.endpoint,
    expirationTime: null,
    keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth },
  };
}

/** @param {D1Database} db @param {string} endpoint */
const remove = (db, endpoint) =>
  db
    .prepare("DELETE FROM battery_push_subscriptions WHERE endpoint = ?")
    .bind(endpoint)
    .run();

/** @param {Env} env @param {Subscription} sub @param {{ title: string, body: string }} message */
async function send(env, sub, message) {
  const db = env.BATTERY_DB ?? env.DB;
  const { publicKey, privateKey, subject } = vapid(env);
  if (!publicKey || !privateKey || !subject) return false;
  const keys = { publicKey, privateKey, subject };
  const payload = await buildPushPayload(
    { data: message, options: { ttl: 600, urgency: "high" } },
    sub,
    keys,
  );
  const response = await fetch(sub.endpoint, {
    ...payload,
    headers: {
      ...payload.headers,
      authorization: await pushAuthorization(sub.endpoint, keys),
    },
    redirect: "manual",
    signal: AbortSignal.timeout(5000),
  });
  if (response.status === 404 || response.status === 410)
    await remove(db, sub.endpoint);
  if (!response.ok)
    console.warn("Battery push provider returned", response.status);
  return response.ok;
}

/** @param {Env} env @param {{ title: string, body: string }} message */
export async function deliverBatteryPush(env, message) {
  const db = env.BATTERY_DB ?? env.DB;
  const subs = await db
    .prepare("SELECT subscription FROM battery_push_subscriptions")
    .all();
  const deliveries = await Promise.allSettled(
    subs.results.map(({ subscription }) =>
      send(env, JSON.parse(String(subscription)), message),
    ),
  );
  if (
    deliveries.some(
      (delivery) => delivery.status === "rejected" || !delivery.value,
    )
  )
    console.warn("One or more battery push messages could not be delivered");
}

/** @param {Request} request @param {Env} env */
export async function handlePush(request, env) {
  const db = env.BATTERY_DB ?? env.DB;
  const respond = (/** @type {number} */ status) =>
    new Response(null, { status, headers: noStore });
  if (!enabled(env) || !env.PUSH_PRIVATE_KEY) return respond(404);
  if (request.method === "GET")
    return Response.json(
      { applicationServerKey: env.PUSH_PUBLIC_KEY },
      { headers: noStore },
    );
  const body = await request.json().catch(() => null);
  if (request.method === "DELETE") {
    if (!allowedEndpoint(body?.endpoint)) return respond(400);
    await remove(db, body.endpoint);
    return respond(204);
  }
  if (request.method !== "POST") return respond(405);
  if (new URL(request.url).searchParams.has("test")) {
    if (!allowedEndpoint(body?.endpoint)) return respond(400);
    const saved = await db
      .prepare(
        "SELECT subscription FROM battery_push_subscriptions WHERE endpoint = ?",
      )
      .bind(body.endpoint)
      .first("subscription");
    if (typeof saved !== "string") return respond(404);
    try {
      const ok = await send(env, JSON.parse(saved), {
        title: "Home Power battery alerts",
        body: "Test notification. Battery alerts are enabled on this device.",
      });
      return respond(ok ? 204 : 503);
    } catch (error) {
      console.warn(
        "Battery push exception",
        error instanceof Error ? error.name : "unknown",
      );
      return respond(503);
    }
  }
  const sub = subscriptionFrom(body);
  if (!sub) return respond(400);
  await db
    .prepare(
      "INSERT INTO battery_push_subscriptions (endpoint, subscription) VALUES (?, ?) ON CONFLICT(endpoint) DO UPDATE SET subscription = excluded.subscription",
    )
    .bind(sub.endpoint, JSON.stringify(sub))
    .run();
  return respond(204);
}
