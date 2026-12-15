/** @typedef {import("./types.d.ts").Env} Env */
/** @param {ArrayBuffer} bytes */
const hex = (bytes) =>
  Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
const encoder = new TextEncoder();
const EMPTY_SHA256 =
  "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

/**
 * @param {Env} env
 * @param {string} path
 */
async function tuya(env, path, token = "", body = "") {
  const t = String(Date.now());
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(env.TUYA_CLIENT_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const method = body ? "POST" : "GET";
  const hash = body
    ? hex(await crypto.subtle.digest("SHA-256", encoder.encode(body)))
    : EMPTY_SHA256;
  const payload = `${env.TUYA_CLIENT_ID}${token}${t}${method}\n${hash}\n\n${path}`;
  const sign = hex(
    await crypto.subtle.sign("HMAC", key, encoder.encode(payload)),
  ).toUpperCase();
  const result = await fetch(`https://openapi.tuyaeu.com${path}`, {
    method,
    body: body || undefined,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      client_id: env.TUYA_CLIENT_ID,
      t,
      sign,
      sign_method: "HMAC-SHA256",
      ...(token ? { access_token: token } : {}),
    },
    signal: AbortSignal.timeout(10000),
  });
  if (!result.ok) throw new Error(`Tuya HTTP ${result.status}`);
  return result.json();
}

/**
 * @param {Env} env
 * @param {import("./types.d.ts").Store} store
 * @returns {Promise<0 | 1>}
 */
export async function readOnline(env, store) {
  const path = "/v2.0/cloud/thing/" + encodeURIComponent(env.TUYA_DEVICE_ID);
  const result = await tuyaRequest(env, store, path);
  if (typeof result?.is_online !== "boolean")
    throw new Error("Tuya device code 0");
  return result.is_online ? 1 : 0;
}
/** @param {Env} env @param {import("./types.d.ts").Store} store @param {string} path */
export async function tuyaRequest(env, store, path, body = "") {
  const cached = JSON.parse((await store.setting("tuya_token")) ?? "null");
  let token = cached?.expires > Date.now() ? cached.token : null;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!token) {
      const response = await tuya(env, "/v1.0/token?grant_type=1");
      if (
        !response.success ||
        typeof response.result?.access_token !== "string"
      ) {
        throw new Error(`Tuya token code ${Number(response.code) || 0}`);
      }
      token = response.result.access_token;
      const expires =
        Date.now() + Math.max(1, response.result.expire_time - 60) * 1000;
      await store.putSetting("tuya_token", JSON.stringify({ token, expires }));
    }
    const response = await tuya(env, path, token, body);
    if (attempt === 0 && [1010, 1011].includes(response.code)) {
      token = null;
      continue;
    }
    if (!response.success) {
      throw new Error(`Tuya device code ${Number(response.code) || 0}`);
    }
    return response.result;
  }
  throw new Error("Tuya status lookup did not complete");
}
