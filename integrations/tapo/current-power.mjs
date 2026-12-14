import { request } from "node:https";

function readThing({ host, accessToken, terminalId, ca }, path, update) {
  if (!/^[a-z0-9-]+-app-server\.iot\.i\.tplinkcloud\.com$/.test(host)) {
    throw new Error("Unexpected Tapo Thing service host");
  }
  const app = "TP-Link_Tapo_Android";
  return new Promise((resolve, reject) => {
    const outgoing = request(
      {
        hostname: host,
        path,
        method: update ? "PATCH" : "GET",
        ca,
        allowPartialTrustChain: true,
        signal: AbortSignal.timeout(5000),
        headers: {
          Authorization: `ut|${accessToken}`,
          "app-cid": `app:${app}:${terminalId}`,
          "x-app-name": app,
          "x-app-version": "3.13.818",
          "x-term-id": terminalId,
          "x-ospf": "Android 15",
          "x-net-type": "wifi",
          "x-strict": "0",
          "x-locale": "en_US",
          "x-app-brand": "TPLINK",
          Accept: "application/json",
          isEdgeRequest: "false",
          ...(update
            ? {
                "Content-Type": "application/json",
                "Content-Length": Buffer.byteLength(update),
              }
            : {}),
        },
      },
      async (response) => {
        try {
          let body = "";
          response.setEncoding("utf8");
          for await (const chunk of response) {
            body += chunk;
            if (body.length > 8192) throw new Error("Tapo response too large");
          }
          const ok = response.statusCode >= 200 && response.statusCode < 300;
          let payload;
          try {
            payload = body ? JSON.parse(body) : {};
          } catch (error) {
            if (ok) throw error;
            payload = {};
          }
          const code = payload.error_code ?? payload.errorCode ?? payload.code;
          if (code != null && code !== 0 && code !== "0") {
            throw new Error(
              `Tapo API ${/^-?\d+$/.test(String(code)) ? code : "rejected"}`,
            );
          }
          if (!ok) throw new Error(`Tapo HTTP ${response.statusCode}`);
          resolve(payload);
        } catch (error) {
          reject(error);
        }
      },
    );
    outgoing.on("error", reject);
    outgoing.end(update);
  });
}

export async function readCurrentPower(session) {
  const name = encodeURIComponent(session.thingName);
  const payload = await readThing(
    session,
    `/v1/things/${name}/features/currentPower`,
  );
  const watts =
    payload.current_power ??
    payload.data?.current_power ??
    payload.result?.current_power;
  if (typeof watts !== "number" || !Number.isFinite(watts) || watts < 0) {
    throw new Error("Invalid Tapo power reading");
  }
  return watts;
}

async function readShadow(session) {
  const query = new URLSearchParams({ thingNames: session.thingName });
  const payload = await readThing(session, `/v1/things/shadows?${query}`);
  const entries =
    payload.shadows ?? payload.data?.shadows ?? payload.result?.shadows;
  return Array.isArray(entries)
    ? entries.find((entry) => entry.thingName === session.thingName)
    : undefined;
}

export async function readOutletState(session) {
  const reported = (await readShadow(session))?.state?.reported;
  return {
    relayOn: typeof reported?.on === "boolean" ? reported.on : null,
    chargingStatus:
      typeof reported?.charging_status === "string"
        ? reported.charging_status
        : null,
    protectionActive: [
      reported?.overcurrent_status,
      reported?.power_protection_status,
    ].some((status) => typeof status === "string" && status !== "normal"),
  };
}

export async function setOutletState(session, relayOn) {
  const shadow = await readShadow(session);
  if (
    typeof shadow?.state?.reported?.on !== "boolean" ||
    !Number.isSafeInteger(shadow.version)
  ) {
    throw new Error("Tapo relay state unavailable");
  }
  if (shadow.state.reported.on === relayOn) return true;
  const name = encodeURIComponent(session.thingName);
  const update = JSON.stringify({
    version: shadow.version + 1,
    state: { desired: { on: relayOn } },
  });
  await readThing(session, `/v1/things/${name}/shadows`, update);
  return false;
}

export async function readGridEvidence(session) {
  const inventory = await readThing(session, "/v2/things?page=0&pageSize=100");
  const devices = inventory.data ?? inventory.result?.data;
  const outlet = Array.isArray(devices)
    ? devices.find((entry) => entry.thingName === session.thingName)
    : undefined;
  if (outlet?.status !== 1) return false;
  await readCurrentPower(session);
  return true;
}
