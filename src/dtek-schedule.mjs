const source =
  "https://app.yasno.ua/api/blackout-service/public/shutdowns/regions/3/dsos/301/planned-outages";
const kyivDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Kyiv" });

/** @typedef {{start: number, end: number, type: string}} Slot */
/** @typedef {{date?: string, status?: string, slots?: Slot[]}} ProviderDay */
/** @typedef {{today?: ProviderDay, tomorrow?: ProviderDay, updatedOn?: string}} ProviderSchedule */

/** @param {ProviderDay | undefined} day @param {string} expected */
function normalizeDay(day, expected) {
  const empty = { date: expected, windows: [] };
  if (day?.date?.slice(0, 10) !== expected)
    return { ...empty, status: "unpublished" };
  if (day.status === "NoOutages") return { ...empty, status: "published" };
  if (day.status === "EmergencyShutdowns")
    return { ...empty, status: "emergency" };
  if (
    day.status !== "ScheduleApplies" ||
    !Array.isArray(day.slots) ||
    !day.slots.length
  )
    return { ...empty, status: "unpublished" };

  let minute = 0;
  const windows = [];
  for (const slot of day.slots) {
    if (
      !slot ||
      slot.start !== minute ||
      !Number.isInteger(slot.end) ||
      slot.end <= minute ||
      slot.end > 1440 ||
      !["Definite", "NotPlanned"].includes(slot.type)
    )
      throw new Error("Invalid YASNO schedule");
    minute = slot.end;
    if (slot.type === "Definite")
      windows.push({ start: slot.start, end: slot.end });
  }
  if (minute !== 1440) throw new Error("Incomplete YASNO schedule");
  return { date: expected, status: "published", windows };
}

/** @param {ProviderSchedule | undefined} schedule @param {string} group @param {number} now */
export function normalizeSchedule(schedule, group, now) {
  if (!schedule) throw new Error("YASNO group missing");
  const today = kyivDay.format(now);
  const tomorrow = new Date(Date.parse(today) + 86_400_000)
    .toISOString()
    .slice(0, 10);
  return {
    group,
    today: normalizeDay(schedule.today, today),
    tomorrow: normalizeDay(schedule.tomorrow, tomorrow),
    updatedAt: Date.parse(schedule.updatedOn ?? "") || null,
  };
}

/** @param {string} group @param {number} now */
export async function fetchSchedule(group, now) {
  const response = await fetch(source, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(4500),
    cf: {
      cacheEverything: true,
      cacheTtlByStatus: { "200-299": 120, "400-599": 0 },
    },
  });
  if (!response.ok) throw new Error("YASNO schedule unavailable");
  return normalizeSchedule((await response.json())[group], group, now);
}
