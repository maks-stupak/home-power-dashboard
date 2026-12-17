const byId = (id) => document.getElementById(id);

const time = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Kyiv",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const dateAndTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Kyiv",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const historyDate = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Kyiv",
  weekday: "long",
  day: "numeric",
  month: "short",
  year: "numeric",
});

function formatDuration(seconds) {
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
}

const dtekFields = new Map([
  ["Причина", "Причина"],
  ["Час початку", "Час початку"],
  ["Орієнтовний час відновлення", "Орієнтовний час відновлення електроенергії"],
  ["Оновлено ДТЕК", "Дата оновлення інформації"],
]);

export function dtekIsStale(snapshot, now) {
  return !snapshot?.checkedAt || now - snapshot.checkedAt >= 300;
}

export function setDtekLoading(loading, message = "") {
  byId("dtek-loader").hidden = !loading;
  byId("dtek-result").hidden = loading;
  byId("refresh-dtek").disabled = loading;
  byId("dtek-refresh-status").textContent = message;
  if (loading) byId("dtek-disclosure").hidden = true;
  else {
    byId("dtek-disclosure").hidden =
      byId("dtek-details").hidden && byId("dtek-extra").hidden;
  }
}

export function renderDtek(snapshot, pending, refreshFailed, now) {
  const notice = [];
  const fields = byId("dtek-details");
  fields.replaceChildren();
  for (const line of (snapshot?.text ?? "No DTEK update yet.").split("\n")) {
    if (!line.trim()) continue;
    const separator = line.indexOf(" — ");
    const key = separator >= 0 ? line.slice(0, separator) : "";
    const label = dtekFields.get(key);
    if (!label) {
      notice.push(line);
      continue;
    }
    const row = document.createElement("div");
    const term = document.createElement("dt");
    const value = document.createElement("dd");
    term.textContent = label;
    value.textContent = line.slice(separator + 3);
    if (key === "Орієнтовний час відновлення") row.className = "dtek-estimate";
    row.append(term, value);
    fields.append(row);
  }
  const [summary, ...extra] = notice;
  byId("dtek-notice").textContent = summary ?? "";
  const extraNotice = byId("dtek-extra");
  extraNotice.textContent = extra.join("\n");
  extraNotice.hidden = !extra.length;
  fields.hidden = !fields.childElementCount;
  const checked = snapshot
    ? `${dtekIsStale(snapshot, now) ? "Last known · checked" : "Checked"} ${dateAndTime.format(snapshot.checkedAt * 1000)}`
    : "";
  byId("dtek-updated").textContent = checked;
  setDtekLoading(
    pending,
    !pending && refreshFailed ? "Latest refresh failed" : "",
  );
}

export function renderHistory(history, target) {
  target.replaceChildren();
  if (!history.length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = "No outages recorded yet.";
    target.append(empty);
    return;
  }

  const groups = Map.groupBy([...history].reverse(), ({ from }) =>
    historyDate.format(from * 1000),
  );
  for (const [date, intervals] of groups) {
    const group = document.createElement("section");
    group.className = "outage-day";
    const heading = document.createElement("h3");
    heading.textContent = date;
    const list = document.createElement("ul");
    for (const { from, to } of intervals) {
      const item = document.createElement("li");
      const range = document.createElement("span");
      const sameDay = date === historyDate.format(to * 1000);
      range.textContent = (sameDay ? time : dateAndTime).formatRange(
        from * 1000,
        to * 1000,
      );
      const duration = document.createElement("strong");
      duration.textContent = formatDuration(to - from);
      item.append(range, duration);
      list.append(item);
    }
    group.append(heading, list);
    target.append(group);
  }
}

export function renderDashboard(data) {
  const states = {
    online: "Power is on",
    offline: "Power is off",
    unknown: "Status unavailable",
  };
  byId("hero").dataset.state = data.homeUnreachable ? "unknown" : data.status;
  byId("status").textContent = data.homeUnreachable
    ? "Home connection unavailable"
    : (states[data.status] ?? states.unknown);
  const updated = data.checkedAt
    ? `Last check at ${time.format(data.checkedAt * 1000)}`
    : "Waiting for the first check";
  const offlineSince = data.status === "offline" ? data.offlineSince : null;
  const elapsed = byId("offline-duration");
  elapsed.hidden = offlineSince == null;
  elapsed.textContent =
    offlineSince == null
      ? ""
      : `Offline for ${formatDuration(Math.max(0, data.windowEnd - offlineSince))}`;
  byId("updated").textContent =
    offlineSince == null
      ? updated
      : `Since ${dateAndTime.format(offlineSince * 1000)} · ${updated}`;
  byId("total").textContent = data.hasData
    ? formatDuration(data.offlineSeconds)
    : "—";
  byId("count").textContent = data.hasData
    ? String(data.intervals.length)
    : "—";
  byId("history-window").textContent =
    `${dateAndTime.format(data.windowStart * 1000)} → ${dateAndTime.format(data.windowEnd * 1000)}`;
  renderDtek(
    data.dtek,
    data.dtekPending,
    data.dtekRefreshFailed,
    data.windowEnd,
  );
}
