"use strict";
window.PowerRequest = function call(path, body, done) {
  var xhr = new window.XMLHttpRequest(),
    finished = false;
  function finish(code, value) {
    if (finished) return;
    finished = true;
    window.clearTimeout(timer);
    done(code, value);
  }
  var timer = window.setTimeout(function () {
    finish(0);
    xhr.abort();
  }, 15000);
  xhr.open(body ? "POST" : "GET", "/app/api/" + path, true);
  xhr.setRequestHeader("Content-Type", "application/json");
  xhr.onreadystatechange = function () {
    if (xhr.readyState !== 4) return;
    var value = null;
    if (xhr.responseText) {
      try {
        value = JSON.parse(xhr.responseText);
      } catch (error) {
        void error;
        finish(0);
        return;
      }
    }
    finish(xhr.status, value);
  };
  xhr.send(body ? JSON.stringify(body) : null);
};
