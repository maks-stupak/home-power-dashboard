const time = new Intl.DateTimeFormat(undefined, {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Europe/Kyiv",
});

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function renderClimate(rooms) {
  const list = document.getElementById("climate-rooms");
  list.replaceChildren(
    ...(rooms ?? []).map((room) => {
      const card = element("article", "", "climate-room");
      const metrics = element("dl", "", "climate-metrics");
      for (const [label, value] of [
        [
          "Temperature",
          room.temperature == null ? "—" : room.temperature.toFixed(1) + " °C",
        ],
        [
          "Humidity",
          room.humidity == null ? "—" : room.humidity.toFixed(0) + "%",
        ],
      ]) {
        const metric = element("div");
        metric.append(element("dt", label, "muted"), element("dd", value));
        metrics.append(metric);
      }
      const timestamp =
        room.measuredAt == null ? "" : " · " + time.format(room.measuredAt);
      card.append(
        element("h3", room.label),
        metrics,
        element("p", room.status + timestamp, "muted"),
        element(
          "p",
          "Battery · " + (room.battery == null ? "—" : room.battery + "%"),
          "climate-battery muted",
        ),
      );
      return card;
    }),
  );
}
