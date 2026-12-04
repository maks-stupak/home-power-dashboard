import { describeState, MAX_GAP } from "./domain.mjs";
import { dispatchDtek } from "./dtek-dispatch.mjs";
import { report } from "./report.mjs";

/** @typedef {import("./types.d.ts").Env} Env */
/** @typedef {import("./types.d.ts").Store} Store */

/**
 * @param {Env} env
 * @param {string} chatId
 * @param {string} text
 */
export async function send(env, chatId, text) {
  const response = await fetch(
    `https://api.telegram.org/bot${env.TELEGRAM_TOKEN}/sendMessage`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "HTML",
      }),
      signal: AbortSignal.timeout(10000),
    },
  );
  if (!response.ok || !(await response.json()).ok)
    throw new Error("Telegram delivery failed");
}

/**
 * @param {Store} store
 * @param {number} now
 */
async function statusReply(store, now) {
  const row = await store.latest();
  const state = row && now - row.ts <= MAX_GAP ? row.state : null;
  return `Current status: ${describeState(state)}.`;
}

function helpReply() {
  return "/status — smart plug status\n/today — today's summary\n/dtek — current outage details from DTEK";
}

/** @typedef {(store: Store, now: number, env: Env) => string | Promise<string>} Command */

/** @type {[string, Command][]} */
const commandEntries = [
  ["/status", statusReply],
  ["/today", (store, now) => report(store, now)],
  ["/start", helpReply],
  ["/help", helpReply],
];
const commands = new Map(commandEntries);

/**
 * @param {Request} request
 * @param {Env} env
 * @param {Store} store
 * @param {Pick<ExecutionContext, "waitUntil">} ctx
 */
export async function handleTelegram(request, env, store, ctx) {
  if (
    request.method !== "POST" ||
    new URL(request.url).pathname !== "/telegram" ||
    !env.TELEGRAM_WEBHOOK_SECRET ||
    request.headers.get("X-Telegram-Bot-Api-Secret-Token") !==
      env.TELEGRAM_WEBHOOK_SECRET
  ) {
    return new Response(null, { status: 404 });
  }
  const { message, update_id: updateId } = await request.json();
  if (!message?.chat) return new Response("OK");
  const chatId = String(message.chat.id);
  const isGroup =
    message.chat.type === "group" || message.chat.type === "supergroup";
  const isPrivateGroup = isGroup && !message.chat.username;
  const command =
    typeof message.text === "string"
      ? message.text.trim().split("@", 1)[0]
      : "";
  if (
    command === "/link" &&
    isPrivateGroup &&
    String(message.from?.id) === env.TELEGRAM_CHAT_ID
  ) {
    const linked = await store.linkGroup(chatId);
    await send(
      env,
      chatId,
      linked
        ? "✅ Power alerts are enabled in this group."
        : "Another group is already linked.",
    );
    return new Response("OK");
  }
  const ownerChat =
    message.chat.type === "private" && chatId === env.TELEGRAM_CHAT_ID;
  const linkedGroup =
    isPrivateGroup &&
    chatId === (await store.setting("telegram_group_chat_id"));
  if (!ownerChat && !linkedGroup) return new Response("OK");
  const now = Math.floor(Date.now() / 1000);
  if (command === "/dtek") {
    if (
      Number.isSafeInteger(updateId) &&
      (await store.claimDtekUpdate(updateId, now))
    ) {
      ctx.waitUntil(
        dispatchDtek(env, chatId)
          .then((text) => send(env, chatId, text))
          .catch(() => console.warn("Could not deliver DTEK acknowledgment")),
      );
    }
  } else {
    const handler = commands.get(command);
    if (handler) await send(env, chatId, await handler(store, now, env));
  }
  return new Response("OK");
}
