import { dtekReply, DTEK_UNAVAILABLE } from "../src/dtek.mjs";
import { send } from "../src/telegram.mjs";

const {
  DTEK_ADDRESS,
  TELEGRAM_TOKEN,
  TELEGRAM_CHAT_ID,
  DTEK_RESULT_URL,
  DTEK_RESULT_SECRET,
} = process.env;
if (
  TELEGRAM_CHAT_ID &&
  (!TELEGRAM_TOKEN || !/^-?\d+$/.test(TELEGRAM_CHAT_ID))
) {
  throw new Error("Telegram delivery is not configured");
}

async function saveDashboard(text) {
  const plainText = text
    .replace(/<\/?b>/g, "")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
  const result = await fetch(DTEK_RESULT_URL, {
    method: "POST",
    headers: {
      authorization: `Bearer ${DTEK_RESULT_SECRET}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      text: plainText,
      available: text !== DTEK_UNAVAILABLE,
      dashboard: !TELEGRAM_CHAT_ID,
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!result.ok)
    throw new Error(`Dashboard update failed (HTTP ${result.status})`);
}

const fallback = TELEGRAM_CHAT_ID
  ? undefined
  : async (address) => {
      const { lookupInBrowser } = await import("./dtek-browser.mjs");
      return lookupInBrowser(address);
    };
const text = await dtekReply(DTEK_ADDRESS, { fallback }).catch(
  () => DTEK_UNAVAILABLE,
);
const deliveries = [];
if (TELEGRAM_CHAT_ID)
  deliveries.push(send({ TELEGRAM_TOKEN }, TELEGRAM_CHAT_ID, text));
if (DTEK_RESULT_URL && DTEK_RESULT_SECRET) deliveries.push(saveDashboard(text));
if (!deliveries.length)
  throw new Error("DTEK has no configured delivery destination");
await Promise.all(deliveries);
if (text === DTEK_UNAVAILABLE) {
  console.warn(
    "DTEK lookup unavailable; failure delivered to the configured destination.",
  );
  process.exitCode = 1;
}
