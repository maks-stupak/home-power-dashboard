(function () {
  "use strict";
  var plan = window.PowerSchedule,
    now = Date.now,
    selected = 0,
    readOnly = location.hash === "#test",
    signedOut = false;
  var sources = {},
    busy = {},
    notice = {},
    anchor,
    stamp,
    last = "",
    attempt = "",
    previousDraw;
  function el(selector) {
    return document.querySelector(selector);
  }
  function text(selector, value) {
    var node = el(selector);
    if (node.textContent !== String(value)) node.textContent = value;
  }
  function fit() {
    document.body.style.zoom = Math.min(
      window.innerWidth / 536,
      window.innerHeight / Math.max(724, el("main").offsetHeight + 2),
    );
  }
  var call = window.PowerRequest;
  function logout() {
    signedOut = true;
    anchor = null;
    last = "";
    Object.keys(sources).forEach(function (k) {
      sources[k].data = null;
      sources[k].generation++;
    });
    el("#login").hidden = false;
    el("main").hidden = true;
    render();
  }
  function data(name) {
    var item = sources[name];
    return item && item.data && now() >= item.at && now() - item.at < item.life
      ? item.data
      : null;
  }
  function add(name, path, seconds, life) {
    sources[name] = {
      path: path,
      period: seconds * 1000,
      life: life * 1000,
      due: 0,
      generation: 0,
      backoff: 0,
    };
  }
  add("grid", "dashboard?dtek=0&history=0", 60, 100);
  if (!readOnly) {
    add("clock", "kindle/time", 300, 900);
    add("heat", "heating", 300, 360);
    add("rooms", "kindle/rooms", 120, 180);
    add("weather", "kindle/weather", 720, 1000);
    add("alerts", "kindle/alerts", 45, 85);
    add("plan", "dtek-schedule", 900, 600);
  }
  function valid(name, v) {
    if (!v || typeof v !== "object") return false;
    if (name === "grid")
      return (
        ["online", "offline", "unknown"].indexOf(v.status) >= 0 &&
        typeof v.windowEnd === "number" &&
        (!v.battery ||
          ["chargePercent", "currentAmps", "voltageVolts"].every(function (k) {
            return typeof v.battery[k] === "number";
          }))
      );
    if (name === "clock")
      return (
        typeof v.now === "number" &&
        Array.isArray(v.dst) &&
        !isNaN(Date.parse(v.date + "T" + v.time + ":00Z"))
      );
    if (name === "plan")
      return [v.today, v.tomorrow].every(function (d) {
        return (
          d &&
          Array.isArray(d.windows) &&
          d.windows.every(function (w) {
            return (
              w &&
              typeof w.start === "number" &&
              typeof w.end === "number" &&
              w.start >= 0 &&
              w.end <= 1440 &&
              w.start < w.end
            );
          })
        );
      });
    if (name === "heat")
      return (
        typeof v.auto === "boolean" &&
        (!v.reading ||
          (typeof v.reading.room === "number" &&
            typeof v.reading.target === "number" &&
            typeof v.reading.min === "number" &&
            typeof v.reading.max === "number"))
      );
    if (name === "rooms") return Array.isArray(v);
    return typeof v.at === "number";
  }
  function poll(name, force) {
    var s = sources[name];
    if (!s || signedOut || s.running || busy[name] || (!force && s.due > now()))
      return;
    s.running = true;
    var generation = ++s.generation;
    if (name === "grid") attempt = clock().time;
    call(s.path, null, function (code, value) {
      s.running = false;
      if (generation !== s.generation) {
        s.due = 0;
        return;
      }
      if (code === 401) {
        logout();
        return;
      }
      var ok = code === 200 && valid(name, value);
      s.backoff = ok ? 0 : Math.min(120000, s.backoff * 2 || 15000);
      s.due = now() + (ok ? s.period : s.backoff);
      s.data = ok ? value : null;
      s.at = now();
      if (name === "clock" && ok) {
        if (anchor && anchor.date && anchor.date !== value.date) {
          selected = 0;
          sources.plan.due = 0;
        }
        anchor = value;
        stamp = now();
        if (attempt === "--:--") attempt = clock().time;
        if (data("grid") && last === "--:--") last = clock().time;
      }
      if (name === "grid" && ok) {
        if (!anchor) {
          anchor = { now: value.windowEnd * 1000 };
          stamp = now();
        }
        last = clock().time;
      }
      render();
    });
  }
  function refresh() {
    if (readOnly) text("#sync", "Refreshing…");
    Object.keys(sources).forEach(function (k) {
      poll(k, true);
    });
  }
  function clock() {
    if (!anchor || !anchor.date)
      return { time: "--:--", date: "", minute: null, dst: [] };
    var elapsed = now() - stamp;
    var date = new Date(
      Date.parse(anchor.date + "T" + anchor.time + ":00Z") +
        (anchor.now % 60000) +
        elapsed,
    );
    var iso = date.toISOString();
    if (
      iso.slice(0, 10) !== anchor.date ||
      elapsed < 0 ||
      elapsed > 900000 ||
      (anchor.dst[0] &&
        elapsed >= 60000 - (anchor.now % 60000) &&
        anchor.time.slice(0, 2) === "03" &&
        anchor.time.slice(3) === "59") ||
      (anchor.dst[0] > 0 && iso.slice(11, 13) === "03")
    ) {
      anchor = null;
      selected = 0;
      sources.clock.due = 0;
      sources.plan.due = 0;
      return clock();
    }
    return {
      date: anchor.date,
      time: iso.slice(11, 16),
      minute: date.getUTCHours() * 60 + date.getUTCMinutes(),
      dst: anchor.dst,
    };
  }
  function fresh(k) {
    var s = data(k);
    return s &&
      anchor &&
      Math.abs(anchor.now + now() - stamp - s.at) < sources[k].life
      ? s.value
      : null;
  }
  function environment() {
    var alert = fresh("alerts"),
      w = fresh("weather");
    el("#alert").className =
      "alert " +
      (alert === "active" ? "active" : alert === "clear" ? "clear" : "");
    text(
      "#alert-text",
      alert === "active"
        ? "AIR RAID ALERT"
        : alert === "clear"
          ? "No active air raid alert"
          : "Status unavailable",
    );
    var c = w && w.code,
      desc = !w
        ? "Unavailable"
        : c === 0
          ? "Clear"
          : c <= 3
            ? "Cloudy"
            : c <= 48
              ? "Fog"
              : c <= 67
                ? "Rain"
                : c <= 77
                  ? "Snow"
                  : c <= 82
                    ? "Showers"
                    : c <= 86
                      ? "Snow"
                      : "Storm";
    text(
      "#sky",
      !w
        ? ""
        : c === 0
          ? "☀"
          : desc === "Snow"
            ? "❄"
            : desc === "Storm"
              ? "ϟ"
              : c <= 48
                ? "☁"
                : "☂",
    );
    text(".weather-temp", w ? w.temp + "°C" : "—°C");
    text(".weather p", el(".weather").getAttribute("data-city") + " · " + desc);
    text(".weather p+p", w ? "Low " + w.low + "° / High " + w.high + "°" : "—");
  }
  function power(d, day, t) {
    var b = d && d.battery,
      u = d && d.bluetti,
      state = d ? d.status : "unknown";
    text(".status-title", "Grid " + state);
    var info =
      d && d.offlineSince
        ? "Offline " + Math.floor((d.windowEnd - d.offlineSince) / 60) + " min"
        : "—";
    var history = d && d.history,
      end = history && history.length && history[history.length - 1].to;
    if (state === "online" && end && end < d.windowEnd)
      info =
        "Last outage ended " +
        Math.floor((d.windowEnd - end) / 60) +
        " min ago";
    if (day && day.status === "published" && !t.dst[0])
      day.windows.some(function (w) {
        if (state === "online" && w.start > t.minute) {
          info =
            "Next outage at " +
            plan.hh(w.start) +
            " · in " +
            Math.floor((w.start - t.minute) / 60) +
            "h " +
            ((w.start - t.minute) % 60) +
            "m";
          return true;
        }
        if (
          state === "offline" &&
          w.start <= t.minute &&
          t.minute < w.end &&
          w.end < 1440
        ) {
          info += " · Planned end " + plan.hh(w.end);
          return true;
        }
        return false;
      });
    text(".gridstatus p", info);
    var available = b && !b.stale;
    text(".big", available ? b.chargePercent + "%" : "—%");
    el(".meter span").style.width = (available ? b.chargePercent : 0) + "%";
    text(
      ".meter+p",
      available
        ? b.voltageVolts.toFixed(1) +
            " V · " +
            Math.round(Math.abs(b.voltageVolts * b.currentAmps)) +
            " W " +
            (b.currentAmps < 0 ? "out" : b.currentAmps > 0 ? "in" : "")
        : b
          ? "Stale"
          : "Unavailable",
    );
    var f = available && b.forecast;
    text(
      ".runtime",
      f && b.currentAmps < 0
        ? "~" + (f.seconds / 3600).toFixed(1) + " h to " + f.targetPercent + "%"
        : "—",
    );
    text("#watts", u ? u.watts : "—");
    text(
      "#charge-status",
      notice.grid ||
        (!u || typeof u.relayOn !== "boolean"
          ? "Unknown"
          : !u.relayOn
            ? "Outlet off"
            : u.chargePhase === "charging" || u.chargePhase === "finishing"
              ? "Charging"
              : "Idle"),
    );
    text(
      "#plug",
      busy.grid
        ? "Checking…"
        : u && typeof u.relayOn === "boolean"
          ? u.relayOn
            ? "Turn off"
            : "Turn on"
          : "Unavailable",
    );
    el("#plug").disabled = !!(
      readOnly ||
      busy.grid ||
      !u ||
      !d.bluettiControlEnabled ||
      typeof u.relayOn !== "boolean"
    );
  }
  function profile(h) {
    return !h.auto
      ? "manual"
      : h.grid === 1
        ? "grid"
        : h.grid === 0
          ? "eco"
          : null;
  }
  function heating(h, d) {
    var r = h && h.reading,
      p = h && profile(h),
      target = h && h.auto ? h.desired : r && r.target;
    text(
      "#mode",
      !h
        ? "—"
        : !p
          ? "AUTO / ?"
          : p === "manual"
            ? "MANUAL"
            : "AUTO / " + p.toUpperCase(),
    );
    text(".roomtemp", r ? r.room.toFixed(1) + "°" : "—°");
    text(
      "#heat-status",
      notice.heat ||
        (h && h.pending
          ? "Pending"
          : r
            ? h.sync === "Synced"
              ? r.state
              : h.sync
            : h && h.offline
              ? "Offline"
              : "Unavailable"),
    );
    text(
      "#target",
      typeof target === "number" ? target.toFixed(1) + "°" : "—°",
    );
    var locked =
      readOnly ||
      !d ||
      busy.heat ||
      !p ||
      !r ||
      !r.manual ||
      h.pending ||
      h.sync !== "Synced";
    el("#minus").disabled = !!locked || target - 0.5 < r.min;
    el("#plus").disabled = !!locked || target + 0.5 > r.max;
    var rooms = data("rooms"),
      count = r ? 1 : 0;
    [0, 1].forEach(function (i) {
      var room = rooms && rooms[i],
        sel = ".climate .card:" + (i ? "last" : "first") + "-child ";
      if (room && room.status === "Connected") count++;
      text(
        sel + ".climate-temp",
        room && typeof room.temperature === "number"
          ? room.temperature.toFixed(1) + "°"
          : "—°",
      );
      text(
        sel + ".humidity",
        room && typeof room.humidity === "number" ? room.humidity + "%" : "—%",
      );
      var status = room ? room.status : "Unavailable";
      if (room && typeof room.battery === "number")
        status += " · Battery " + room.battery + "%";
      text(sel + "p:last-child", status);
    });
    text(".section-title span", "3 rooms · " + count + " connected");
  }
  function render() {
    var t = clock(),
      d = data("grid"),
      days = data("plan");
    if (!days || !days.today || days.today.date !== t.date) days = null;
    var day = days && (selected ? days.tomorrow : days.today),
      dst = t.dst[selected];
    text(".clock", t.time);
    text(
      ".hero p",
      t.date
        ? new Date(t.date + "T00:00:00Z")
            .toUTCString()
            .slice(0, 11)
            .replace(",", " ·")
            .toUpperCase()
        : "Kyiv · time unavailable",
    );
    text(
      "#connection",
      signedOut
        ? "Sign in"
        : d
          ? readOnly
            ? "Read only"
            : "Connected"
          : "Offline / stale",
    );
    environment();
    power(d, days && days.today, t);
    heating(data("heat"), d);
    var signature = JSON.stringify([day, selected, t.minute, dst]);
    if (previousDraw !== signature) {
      previousDraw = signature;
      el("#timeline").innerHTML = plan.draw(
        day,
        selected ? null : t.minute,
        dst,
      );
      var list = el("#intervals");
      list.textContent = "";
      plan
        .intervals(day, dst)
        .split("   ")
        .forEach(function (label) {
          var chip = document.createElement("span");
          chip.className = "interval";
          chip.textContent = label;
          list.appendChild(chip);
        });
      el("#today").setAttribute("aria-pressed", String(!selected));
      el("#tomorrow").setAttribute("aria-pressed", String(!!selected));
    }
    text(
      "#sync",
      readOnly
        ? "Read only · " + (d ? "Sample " + d.checkedAt : "No sample")
        : "Last update " + (last || "—") + " · Attempt " + (attempt || "—"),
    );
    fit();
  }
  function command(k, path, body, check) {
    if (readOnly || busy[k] || !data(k) || !data("grid") || signedOut) return;
    busy[k] = true;
    notice[k] = "Sending…";
    sources[k].generation++;
    render();
    function finish(message) {
      busy[k] = false;
      notice[k] = message;
      sources[k].data = null;
      poll(k, true);
      render();
      window.setTimeout(function () {
        if (notice[k] === message) {
          notice[k] = "";
          render();
        }
      }, 10000);
    }
    call(path, body, function (code, value) {
      if (code === 401) {
        logout();
        finish("");
        return;
      }
      if (code === 409) {
        finish("Changed · refresh and retry");
        return;
      }
      if (code < 200 || code >= 300) {
        finish("Not confirmed");
        return;
      }
      if (k === "heat") {
        finish(check(value) ? "Confirmed" : "Target unconfirmed");
        return;
      }
      notice[k] = "Checking outlet…";
      render();
      function verify(left) {
        call(path, null, function (status, reading) {
          if (status === 200 && check(reading)) finish("Outlet confirmed");
          else if (left && !signedOut)
            window.setTimeout(function () {
              verify(left - 1);
            }, 2000);
          else finish("Outlet unconfirmed");
        });
      }
      window.setTimeout(function () {
        verify(2);
      }, 2000);
    });
  }
  function adjust(step) {
    var h = data("heat");
    if (!h || !h.reading || el(step > 0 ? "#plus" : "#minus").disabled) return;
    var p = profile(h),
      expected = h.reading.target;
    command(
      "heat",
      "heating",
      { profile: p, expected: expected, step: step },
      function (v) {
        return (
          v &&
          profile(v) === p &&
          v.sync === "Synced" &&
          v.reading &&
          v.reading.target === expected + step &&
          (!v.auto || v.desired === expected + step)
        );
      },
    );
  }
  el("#minus").onclick = function () {
    adjust(-0.5);
  };
  el("#plus").onclick = function () {
    adjust(0.5);
  };
  el("#plug").onclick = function () {
    var d = data("grid");
    if (!d || !d.bluetti || this.disabled) return;
    var target = !d.bluetti.relayOn;
    if (
      !target &&
      !window.confirm("Turn off the Bluetti outlet and stop any charging?")
    )
      return;
    command("grid", "bluetti", { relayOn: target }, function (v) {
      return v && v.relayOn === target;
    });
  };
  el("#login").onsubmit = function (e) {
    e.preventDefault();
    var key = el("#key").value;
    el("#key").value = "";
    call("session", { key: key }, function (code) {
      if (code !== 204) {
        text("#error", "Sign-in failed");
        return;
      }
      el("#login").hidden = true;
      el("main").hidden = false;
      signedOut = false;
      refresh();
    });
  };
  el("#today").onclick = function () {
    selected = 0;
    render();
  };
  el("#tomorrow").onclick = function () {
    selected = 1;
    render();
  };
  el("#refresh").onclick = refresh;
  window.onresize = fit;
  window.addEventListener("online", refresh);
  window.addEventListener("offline", function () {
    Object.keys(sources).forEach(function (k) {
      sources[k].data = null;
      sources[k].generation++;
    });
    render();
  });
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) {
      render();
      refresh();
    }
  });
  function tick() {
    if (!signedOut && !document.hidden) {
      Object.keys(sources).forEach(function (k) {
        poll(k, false);
      });
      render();
    }
    window.setTimeout(tick, 5000);
  }
  tick();
})();
