export async function deviceAccess(request: Request, expected?: string) {
  const auth = request.headers.get("authorization") ?? "";
  if (
    !expected ||
    !/^[a-f0-9]{64}$/.test(expected) ||
    !/^Bearer [a-f0-9]{64}$/.test(auth)
  )
    return false;
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(auth.slice(7)),
  );
  const hex = Array.from(new Uint8Array(hash), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
  let diff = 0;
  for (let i = 0; i < 64; i++)
    diff |= expected.charCodeAt(i) ^ hex.charCodeAt(i);
  if (diff !== 0) return false;
  const path = new URL(request.url).pathname;
  if (request.method === "GET")
    return [
      "dashboard",
      "heating",
      "bluetti",
      "dtek-schedule",
      "kindle/time",
      "kindle/weather",
      "kindle/alerts",
      "kindle/rooms",
    ].some((part) => path === "/app/api/" + part);
  if (
    request.method !== "POST" ||
    !["/app/api/heating", "/app/api/bluetti"].includes(path)
  )
    return false;
  const body: unknown = await request
    .clone()
    .json()
    .catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return false;
  if (path.endsWith("/bluetti"))
    return (
      Object.keys(body).length === 1 &&
      "relayOn" in body &&
      typeof body.relayOn === "boolean"
    );
  return Object.keys(body).sort().join(",") === "expected,profile,step";
}
