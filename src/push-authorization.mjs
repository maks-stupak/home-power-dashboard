const encode = new TextEncoder();

/** @param {Uint8Array} bytes */
function base64Url(bytes) {
  return globalThis
    .btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/** @param {string} text */
function decodeBase64Url(text) {
  return Uint8Array.from(
    globalThis.atob(text.replace(/-/g, "+").replace(/_/g, "/")),
    (byte) => byte.charCodeAt(0),
  );
}

/** @param {string} endpoint @param {{ subject: string, publicKey: string, privateKey: string }} keys @param {number} [now] */
export async function pushAuthorization(endpoint, keys, now = Date.now()) {
  const publicPoint = decodeBase64Url(keys.publicKey);
  const key = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      d: keys.privateKey,
      x: base64Url(publicPoint.slice(1, 33)),
      y: base64Url(publicPoint.slice(33, 65)),
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const jwt = [
    { typ: "JWT", alg: "ES256" },
    {
      aud: new URL(endpoint).origin,
      exp: Math.floor(now / 1000) + 300,
      sub: keys.subject,
    },
  ]
    .map((value) => base64Url(encode.encode(JSON.stringify(value))))
    .join(".");
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    encode.encode(jwt),
  );
  return `vapid t=${jwt}.${base64Url(new Uint8Array(signature))}, k=${keys.publicKey}`;
}
