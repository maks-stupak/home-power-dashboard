import { createHash, createHmac, randomUUID } from "node:crypto";
import { request } from "node:https";

const app = "TP-Link_Tapo_Android";
const path = "/api/v2/account/refreshToken";

/** Exchange the existing session using the same signed V2 request as the local probe. */
export function refreshTapoSession({
  terminalId,
  refreshToken,
  keyId,
  signingKey,
  ca,
}) {
  const body = JSON.stringify({
    appType: app,
    refreshToken,
    terminalUUID: terminalId,
  });
  const query = new URLSearchParams({
    appName: app,
    appVer: "3.4.451",
    netType: "wifi",
    termID: terminalId,
    ospf: "Android 14",
    brand: "TPLINK",
    locale: "en_US",
    model: "Pixel",
    termName: "Pixel",
    termMeta: "Pixel",
  });
  const timestamp = "9999999999";
  const nonce = randomUUID();
  const md5 = createHash("md5").update(body).digest("base64");
  const signature = createHmac("sha1", signingKey)
    .update([md5, timestamp, nonce, path].join("\n"))
    .digest("hex");
  return new Promise((resolve, reject) => {
    const outgoing = request(
      {
        hostname: "n-wap.i.tplinkcloud.com",
        path: `${path}?${query}`,
        method: "POST",
        ca,
        allowPartialTrustChain: true,
        signal: AbortSignal.timeout(5000),
        headers: {
          "Content-Type": "application/json;charset=UTF-8",
          "Content-Length": Buffer.byteLength(body),
          "Content-MD5": md5,
          "X-Authorization": `Timestamp=${timestamp}, Nonce=${nonce}, AccessKey=${keyId}, Signature=${signature}`,
          "User-Agent": "Dalvik/2.1.0 (Linux; U; Android 14; Pixel Build/UP1A)",
        },
      },
      async (response) => {
        try {
          let raw = "";
          response.setEncoding("utf8");
          for await (const chunk of response) {
            raw += chunk;
            if (raw.length > 8192)
              throw new Error("Tapo session response too large");
          }
          const payload = JSON.parse(raw);
          const { token, refreshToken: nextRefreshToken } =
            payload.result ?? {};
          if (
            response.statusCode !== 200 ||
            payload.error_code !== 0 ||
            typeof token !== "string" ||
            !token
          ) {
            throw new Error(
              "Tapo session HTTP " +
                response.statusCode +
                " API " +
                (/^-?\d+$/.test(String(payload.error_code))
                  ? payload.error_code
                  : "unknown"),
            );
          }
          resolve({ token, refreshToken: nextRefreshToken || refreshToken });
        } catch (error) {
          reject(error);
        }
      },
    );
    outgoing.on("error", reject);
    outgoing.end(body);
  });
}
