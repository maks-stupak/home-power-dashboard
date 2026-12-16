const byId = (id) => document.getElementById(id);
const ranges = [...document.querySelectorAll("[data-stat-days]")];
const dateLabel = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const selectedDateLabel = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});
const monthLabel = new Intl.DateTimeFormat("en-GB", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const kyivTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Kyiv",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const calendarDate = (date) => new Date(`${date}T00:00:00Z`);
let statistics;
let selectedDate;
let period = 7;
const MAX_AVERAGE_GAP_SECONDS = 10 * 60;

function duration(seconds) {
  const minutes = Math.floor(seconds / 60);
  if (!minutes && seconds > 0) return "<1 min";
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
}

function completedDates(today, count) {
  return Array.from({ length: count }, (_, index) => {
    const date = calendarDate(today);
    date.setUTCDate(date.getUTCDate() - count + index);
    return date;
  });
}

function renderAverages() {
  if (!statistics) return;
  const dates = completedDates(statistics.today, period);
  const daysByDate = new Map(statistics.days.map((day) => [day.date, day]));
  const measured = dates
    .map((date) => daysByDate.get(date.toISOString().slice(0, 10)))
    .filter(Boolean);
  const missingSeconds = (day) =>
    Math.max(0, day.end - day.start - day.onlineSeconds - day.offlineSeconds);
  const days = measured.filter(
    (day) =>
      missingSeconds(day) <=
      Math.max(MAX_AVERAGE_GAP_SECONDS, day.singlePollGapSeconds ?? 0),
  );
  const included = new Set(days.map(({ date }) => date));
  const average = (key) =>
    days.length
      ? duration(days.reduce((sum, day) => sum + day[key], 0) / days.length)
      : "—";
  byId("daily-average-on").textContent = average("onlineSeconds");
  byId("daily-average-off").textContent = average("offlineSeconds");
  byId("daily-coverage").textContent = days.length
    ? `Daily average across ${days.length} ${days.length === 1 ? "day" : "days"} included`
    : "No days qualify for the average yet.";
  byId("daily-coverage-note").textContent = [
    dates.length > days.length
      ? "Dashed bars mark days excluded from the average."
      : "",
    measured.some((day) => missingSeconds(day) > 0)
      ? "Time without a confirmed status is left blank."
      : "",
  ]
    .filter(Boolean)
    .join(" ");
  const chart = byId("daily-chart");
  const label = byId("daily-range-label");
  const dateRow = byId("daily-dates");
  chart.hidden = false;
  label.hidden = period !== 30;
  dateRow.hidden = period === 30;
  if (!dateRow.hidden) {
    dateRow.style.setProperty("--daily-columns", dates.length);
    dateRow.replaceChildren(
      ...dates.map((date) => {
        const tick = document.createElement("span");
        tick.textContent = dateLabel.format(date);
        return tick;
      }),
    );
  }
  chart.style.setProperty("--daily-columns", dates.length);
  chart.replaceChildren(
    ...dates.map((date) => {
      const key = date.toISOString().slice(0, 10);
      const day = daysByDate.get(key);
      const column = document.createElement("div");
      column.className = "daily-column";
      column.setAttribute("role", "img");
      const summary = day
        ? `${dateLabel.format(date)}: ${duration(day.onlineSeconds)} with power, ${duration(day.offlineSeconds)} without power${missingSeconds(day) ? `, ${duration(missingSeconds(day))} unconfirmed` : ""}`
        : `${dateLabel.format(date)}: ${daysByDate.has(key) ? "Incomplete measurements" : "No measurements"}`;
      column.setAttribute("aria-label", summary);
      column.title = summary;
      if (!included.has(key)) column.classList.add("daily-column-unmeasured");
      if (!day) return column;
      for (const [category, seconds] of [
        ["off", day.offlineSeconds],
        ["on", day.onlineSeconds],
      ]) {
        const segment = document.createElement("span");
        segment.className = `daily-column-${category}`;
        segment.style.height = `${(100 * seconds) / (day.end - day.start)}%`;
        column.append(segment);
      }
      return column;
    }),
  );
  label.textContent = `${dateLabel.format(dates[0])} – ${dateLabel.format(dates.at(-1))}`;
}

function renderDay() {
  const day = statistics.days.find((entry) => entry.date === selectedDate);
  byId("daily-details").hidden = !day;
  const target = byId("daily-intervals");
  target.replaceChildren();
  if (!day) return;
  byId("daily-selected-date").textContent = selectedDateLabel.format(
    calendarDate(day.date),
  );
  byId("daily-today").hidden = day.date !== statistics.today;
  for (const button of byId("daily-calendar-months").querySelectorAll(
    "button",
  )) {
    button.setAttribute(
      "aria-pressed",
      String(button.dataset.date === selectedDate),
    );
  }
  byId("day-power-on").textContent = duration(day.onlineSeconds);
  byId("day-power-off").textContent = duration(day.offlineSeconds);
  const intervals = document.createElement("ul");
  for (const { from, to } of day.intervals) {
    const row = document.createElement("li");
    const end = kyivTime.format(to * 1000);
    const range = document.createElement("span");
    range.textContent = `${kyivTime.format(from * 1000)}–${end === "00:00" ? "24:00" : end}`;
    const elapsed = document.createElement("strong");
    elapsed.textContent = duration(to - from);
    row.append(range, elapsed);
    intervals.append(row);
  }
  if (intervals.childElementCount) target.append(intervals);
  else {
    const empty = document.createElement("p");
    empty.textContent = "No outages recorded on this day.";
    target.append(empty);
  }
}

function renderCalendar() {
  const months = byId("daily-calendar-months");
  months.replaceChildren();
  const groups = Map.groupBy([...statistics.days].reverse(), ({ date }) =>
    date.slice(0, 7),
  );
  for (const [month, days] of groups) {
    const title = document.createElement("h3");
    title.textContent = monthLabel.format(calendarDate(`${month}-01`));
    const options = document.createElement("div");
    options.className = "daily-calendar-days";
    for (const label of ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]) {
      const name = document.createElement("span");
      name.className = "calendar-weekday";
      name.textContent = label;
      name.setAttribute("aria-hidden", "true");
      options.append(name);
    }
    const weekday = (calendarDate(`${month}-01`).getUTCDay() + 6) % 7;
    for (const { date } of [...days].reverse()) {
      const number = calendarDate(date).getUTCDate();
      const offset = weekday + number - 1;
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.date = date;
      button.textContent = String(number);
      button.style.gridColumnStart = String((offset % 7) + 1);
      button.style.gridRowStart = String(Math.floor(offset / 7) + 2);
      const today = date === statistics.today;
      button.setAttribute(
        "aria-label",
        `${selectedDateLabel.format(calendarDate(date))}${today ? ", today" : ""}`,
      );
      if (today) button.setAttribute("aria-current", "date");
      button.addEventListener("click", () => {
        selectedDate = date;
        renderDay();
        byId("daily-calendar").open = false;
        byId("daily-selected").focus();
      });
      options.append(button);
    }
    months.append(title, options);
  }
}

export function renderDailyStatistics(data) {
  statistics = data;
  if (!data.days.some(({ date }) => date === selectedDate))
    selectedDate = data.days.at(-1)?.date;
  byId("daily-calendar").hidden = !data.days.length;
  renderAverages();
  renderCalendar();
  renderDay();
}

for (const button of ranges) {
  button.addEventListener("click", () => {
    period = Number(button.dataset.statDays);
    for (const entry of ranges)
      entry.setAttribute("aria-pressed", String(entry === button));
    renderAverages();
  });
}
