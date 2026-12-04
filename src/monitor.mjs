import {
  dailySummaryEnd,
  duration,
  localDate,
  localTime,
  MAX_GAP,
} from "./domain.mjs";
import { report } from "./report.mjs";
import { send } from "./telegram.mjs";
import { readOnline } from "./tuya.mjs";

/**
 * @param {import("./types.d.ts").Store} store
 * @param {import("./types.d.ts").PlugState} state
 * @param {import("./types.d.ts").Sample | null} previous
 * @param {number} now
 */
async function statusNotice(store, state, previous, now) {
  if (!previous) return null;
  const lastState = now - previous.ts <= MAX_GAP ? previous.state : null;
  if (state === lastState) return null;

  const time = localTime.format(now * 1000);
  if (state === 0) return `🔴 <b>Power outage</b> · ${time}`;
  if (state === null) return `⚪ <b>No monitoring data</b> · ${time}`;
  if (lastState !== 0) return `🟢 <b>Monitoring resumed</b> · ${time}`;

  const since = await store.offlineSince(previous.ts, MAX_GAP);
  const offline =
    since === null ? "" : ` · Offline for ${duration(now - since)}`;
  return `🟢 <b>Power restored</b> · ${time}${offline}`;
}

/**
 * @param {import("./types.d.ts").Env} env
 * @param {import("./types.d.ts").Store} store
 * @param {number} now
 */
export async function sample(env, store, now) {
  let state = null;
  try {
    state = await readOnline(env, store);
  } catch (error) {
    console.warn(
      "Tuya status unavailable",
      error instanceof Error ? error.name : "",
    );
  }
  const previous = await store.latestBefore(now);
  const notice = await statusNotice(store, state, previous, now);
  const groupChatId = await store.setting("telegram_group_chat_id");
  const chatId = groupChatId ?? env.TELEGRAM_CHAT_ID;
  await store.recordSample(now, state, notice, chatId);

  const summaryEnd = dailySummaryEnd(now);
  if (summaryEnd !== null) {
    const date = localDate.format(summaryEnd * 1000);
    if ((await store.setting("report_date")) !== date) {
      await store.queueReport(
        date,
        now,
        await report(store, summaryEnd, summaryEnd - 86_400),
        chatId,
      );
    }
  }
  for (const row of await store.pendingMessages(
    chatId,
    groupChatId === undefined,
  )) {
    try {
      await send(env, chatId, row.message);
    } catch {
      console.warn("Telegram outbox delivery failed");
      break;
    }
    await store.markDelivered(row.id);
  }
}
