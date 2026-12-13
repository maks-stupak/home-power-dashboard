import { createTapoPowerHandler } from "../power-handler.mjs";
import { refreshTapoSession } from "../session.mjs";

const env = process.env;
let session;
let pending;
let refreshToken = env.TAPO_REFRESH_TOKEN;

async function getSession() {
  if (
    !env.TAPO_TERMINAL_ID ||
    !refreshToken ||
    !env.TAPO_APP_KEY_ID ||
    !env.TAPO_APP_SIGNING_KEY ||
    !env.TAPO_AUTH_CA_PEM ||
    !env.TAPO_THING_HOST ||
    !env.TAPO_THING_NAME ||
    !env.TAPO_THING_CA_PEM
  ) {
    throw new Error("Missing Tapo reader configuration");
  }
  if (session && session.expiresAt > Date.now()) return session;
  pending ??= refreshTapoSession({
    terminalId: env.TAPO_TERMINAL_ID,
    refreshToken,
    keyId: env.TAPO_APP_KEY_ID,
    signingKey: env.TAPO_APP_SIGNING_KEY,
    ca: env.TAPO_AUTH_CA_PEM,
  })
    .then((next) => {
      refreshToken = next.refreshToken;
      session = {
        expiresAt: Date.now() + 15 * 60_000,
        host: env.TAPO_THING_HOST,
        thingName: env.TAPO_THING_NAME,
        terminalId: env.TAPO_TERMINAL_ID,
        accessToken: next.token,
        ca: env.TAPO_THING_CA_PEM,
      };
      return session;
    })
    .finally(() => {
      pending = undefined;
    });
  return pending;
}

const handlePower = createTapoPowerHandler({
  token: env.BLUETTI_READER_TOKEN,
  getSession,
});

export default { fetch: handlePower };
