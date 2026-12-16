import { onPowerObservation } from "./heating.ts";
import { resolveGridPower } from "./power-verification.mjs";
import {
  dailySummaryEnd,
  duration,
  localDate,
  localTime,
  MAX_GAP,
} from "./domain.mjs";
import { currentOutageSince, report } from "./report.mjs";
import { send } from "./telegram.mjs";
import { readOnline } from "./tuya.mjs";

/**
 * @param {import("./types.d.ts").Store} store
 * @param {import("./types.d.ts").PlugState} state
 * @param {import("./types.d.ts").Sample | null} previous
 * @param {number} now
 */
async function statusNotice(store, state, previous, now) {
  if (!previous || state === null || state === previous.state) return null;

  const time = localTime.format(now * 1000);
  if (state === 0) return `🔴 <b>Power outage</b> · ${time}`;
  const since =
    now - previous.ts <= MAX_GAP
      ? await currentOutageSince(store, previous.ts)
      : null;
  const offline =
    since === null ? "" : ` · Offline for ${duration(now - since)}`;
  return `🟢 <b>Power restored</b> · ${time}${offline}`;
}

/**
 * @param {import("./types.d.ts").Env} env
 * @param {import("./types.d.ts").Store} store
 * @param {number} now
 * @param {boolean} [batteryConfirmsOutage]
 */
export async function sample(env, store, now, batteryConfirmsOutage = false) {
  const tuya = await readOnline(env, store).catch((error) => {
    console.warn(
      "Tuya status unavailable",
      error instanceof Error ? error.name : "",
    );
    return null;
  });
  const state = await resolveGridPower(
    env,
    store,
    tuya,
    Math.floor(Date.now() / 1000),
    batteryConfirmsOutage,
  );
  const previous = state === null ? null : await store.latestKnownBefore(now);
  const notice = await statusNotice(store, state, previous, now);
  const groupChatId = await store.setting("telegram_group_chat_id");
  const chatId = groupChatId ?? env.TELEGRAM_CHAT_ID;
  await store.recordSample(now, state, notice, chatId);

  if (state !== null && previous?.state !== state)
    await onPowerObservation(env, store, now);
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
