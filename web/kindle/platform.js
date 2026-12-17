(function () {
  "use strict";
  var button = document.querySelector("#kiosk"),
    lock = null,
    pending = false,
    enabled = false;
  function full() {
    return document.fullscreenElement || document.webkitFullscreenElement;
  }
  function label() {
    var next = enabled
      ? lock
        ? "Exit panel"
        : "Exit · sleep possible"
      : "Full screen";
    if (button.textContent !== next) button.textContent = next;
  }
  function release() {
    var current = lock;
    lock = null;
    if (current) current.release().catch(label);
    label();
  }
  function keep() {
    if (!enabled || document.hidden || lock || pending || !navigator.wakeLock)
      return;
    pending = true;
    navigator.wakeLock.request("screen").then(
      function (value) {
        pending = false;
        if (!enabled || document.hidden) {
          value.release().catch(label);
          return;
        }
        lock = value;
        value.addEventListener("release", function () {
          if (lock === value) {
            lock = null;
            label();
          }
        });
        label();
      },
      function () {
        pending = false;
        label();
      },
    );
  }
  function changed() {
    enabled = !!full();
    if (enabled) keep();
    else release();
    label();
  }
  function failed() {
    enabled = false;
    release();
    button.textContent = "Full screen unavailable";
  }
  var root = document.documentElement;
  button.onclick = function () {
    var method = full()
      ? document.exitFullscreen || document.webkitExitFullscreen
      : root.requestFullscreen || root.webkitRequestFullscreen;
    if (!method) {
      failed();
      return;
    }
    try {
      var result = method.call(full() ? document : root);
      if (result && result.catch) result.catch(failed);
    } catch (e) {
      failed(e);
    }
  };
  document.addEventListener("fullscreenchange", changed);
  document.addEventListener("webkitfullscreenchange", changed);
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) release();
    else changed();
  });
  window.addEventListener("pagehide", function () {
    enabled = false;
    release();
  });
  window.addEventListener("pageshow", changed);
  window.setInterval(keep, 60000);
  label();
})();
