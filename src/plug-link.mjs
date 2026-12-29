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

  // A mains-powered plug is expected to be offline without verified grid
  // power. Unknown observations must not accumulate a connectivity warning.
  if (grid !== 1 || tuya !== 0) {
    if (
      !link ||
      (link.alerted && grid !== 0 && (grid === null || tuya === null))
    )
      return;
    const restored = grid === 1 && tuya === 1 && link.alerted && !powerNotice;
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
    ? `⚠️ <b>Tuya plug offline</b> · since ${localTime.format(since * 1000)}\nPower is available. Check Wi-Fi and Smart Life.`
    : null;
  await store.savePlugLink(
    previous,
    JSON.stringify({ at: now, since, alerted }),
    now,
    message,
    chatId,
  );
}
