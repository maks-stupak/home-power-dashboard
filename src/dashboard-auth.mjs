const COOKIE = "__Secure-home_power";
const COOKIE_OPTIONS = "HttpOnly; Secure; SameSite=Strict; Path=/app/";

/** @param {string} value */
async function digest(value) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return [...new Uint8Array(bytes)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** @param {Request} request @param {string} key */
export async function hasSession(request, key) {
  const cookie = request.headers
    .get("cookie")
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${COOKIE}=`));
  return cookie === `${COOKIE}=${await digest(key)}`;
}

/** @param {Request} request @param {string} key */
export async function sessionResponse(request, key) {
  if (request.method === "DELETE") {
    return new Response(null, {
      status: 204,
      headers: { "set-cookie": `${COOKIE}=; ${COOKIE_OPTIONS}; Max-Age=0` },
    });
  }
  if (request.method !== "POST") return new Response(null, { status: 405 });
  const body = await request.json().catch(() => null);
  if (typeof body?.key !== "string" || body.key !== key) {
    return new Response(null, { status: 401 });
  }
  return new Response(null, {
    status: 204,
    headers: {
      "set-cookie": `${COOKIE}=${await digest(key)}; ${COOKIE_OPTIONS}; Max-Age=2592000`,
    },
  });
}
