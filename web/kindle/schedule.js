(function (root) {
  "use strict";
  function pad(n) {
    return ("0" + n).slice(-2);
  }
  function hh(m) {
    return pad(Math.floor(m / 60)) + ":" + pad(m % 60);
  }
  function cell(day, m, dst) {
    if (!day || day.status !== "published" || (dst && m >= 180 && m < 240))
      return "unknown";
    var off = 0;
    day.windows.forEach(function (w) {
      off += Math.max(0, Math.min(w.end, m + 30) - Math.max(w.start, m));
    });
    return off === 30 ? "off" : off ? "unknown" : "on";
  }
  function marker(m) {
    return {
      x: 1 + 41.6 * (Math.floor(m / 60) % 12) + (36 * (m % 60)) / 60,
      y: m < 720 ? 12 : 64,
    };
  }
  function draw(day, minute, dst) {
    var svg =
      '<svg viewBox="0 0 500 103"><defs><pattern id="shade" width="5" height="5" patternUnits="userSpaceOnUse"><path d="M0 5L5 0" stroke="#777"/></pattern></defs>';
    var fill = { on: "#fff", off: "#222", unknown: "url(#shade)" };
    for (var i = 0; i < 24; i++) {
      var p = marker(i * 60);
      svg +=
        '<g transform="translate(' +
        p.x +
        " " +
        p.y +
        ')"><text x="18" y="-2" font-size="11" text-anchor="middle">' +
        pad(i) +
        "</text>";
      for (var j = 0; j < 2; j++)
        svg +=
          '<rect x="' +
          18 * j +
          '" width="18" height="19" fill="' +
          fill[cell(day, i * 60 + j * 30, dst)] +
          '"/>';
      svg +=
        '<rect width="36" height="19" fill="none" stroke="#555"/><path d="M18 0v19" stroke="#888"/></g>';
    }
    if (minute !== null) {
      var q = marker(minute),
        x = Math.max(21, Math.min(479, q.x));
      svg +=
        '<g transform="translate(0 ' +
        q.y +
        ')"><path d="M' +
        q.x +
        ' 0v22" stroke="white" stroke-width="4"/><path d="M' +
        q.x +
        ' 0v22" stroke="black" stroke-width="2"/><rect x="' +
        (x - 20) +
        '" y="21" width="40" height="13" rx="2" fill="#222"/><text x="' +
        x +
        '" y="31" font-size="10" fill="white" text-anchor="middle">' +
        hh(minute) +
        "</text></g>";
    }
    return svg + "</svg>";
  }
  function intervals(day, dst) {
    var note = dst
      ? dst > 0
        ? "DST · 03 skipped · "
        : "DST · 03 repeated · "
      : "";
    if (!day || day.status !== "published")
      return (
        note +
        (day && day.status === "emergency"
          ? "Emergency shutdowns"
          : "Schedule unavailable")
      );
    return (
      note +
      (day.windows
        .map(function (w) {
          return hh(w.start) + "–" + hh(w.end);
        })
        .join("   ") || "No planned outages")
    );
  }
  root.PowerSchedule = {
    draw: draw,
    intervals: intervals,
    cell: cell,
    marker: marker,
    hh: hh,
  };
})(window);
