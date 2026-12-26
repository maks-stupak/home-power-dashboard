import { localTime } from "./domain.mjs";

const warningDelay = 6 * 60;
const maxPollGap = 210;

/**
 * @param {import("./types.d.ts").Store} store
 * @param {number} now
 * @param {import("./types.d.ts").PlugState} tuya
 * @param {import("./types.d.ts").PlugState} grid
 * @param {string} chatId
 * @param {boolean} powerNotice
 */
export async function updatePlugLink(
  store,
  now,
  tuya,
  grid,
  chatId,
  powerNotice,
) {
  const previous = await store.setting("tuya_link");
  const link = previous ? JSON.parse(previous) : null;
  if (link && link.at >= now) return;

  if (grid === 0 || tuya === 1 || tuya === null) {
    if (!link || (tuya === null && link.alerted && grid !== 0)) return;
    const restored = tuya === 1 && link.alerted && !powerNotice;
    const message = restored
      ? `🟢 <b>Tuya plug back online</b> · ${localTime.format(now * 1000)}`
      : null;
    await store.savePlugLink(previous, "null", now, message, chatId);
    return;
  }

  if (link?.alerted) return;
  const since = link && now - link.at <= maxPollGap ? link.since : now;
  const alerted = now - since >= warningDelay;
  const message = alerted
    ? `⚠️ <b>Tuya plug offline</b> · since ${localTime.format(since * 1000)}\n${grid === 1 ? "Power is available." : "Power status unknown."} Check Wi-Fi and Smart Life.`
    : null;
  await store.savePlugLink(
    previous,
    JSON.stringify({ at: now, since, alerted }),
    now,
    message,
    chatId,
  );
}
