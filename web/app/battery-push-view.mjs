const endpoint = "/app/api/battery-push";
const button = document.getElementById("battery-notifications");
const testButton = document.getElementById("battery-notifications-test");
const feedback = document.getElementById("battery-notifications-status");
let configuration;
let initialization;

function hint(message) {
  feedback.textContent = message;
  feedback.hidden = !message;
}

function updateButton(subscription) {
  button.textContent = subscription
    ? "Disable battery alerts"
    : "Enable battery alerts";
  button.hidden = false;
  testButton.hidden = !subscription;
}

export function hideBatteryPush() {
  configuration = undefined;
  initialization?.abort();
  initialization = undefined;
  button.hidden = true;
  testButton.hidden = true;
  hint("");
}

export async function initBatteryPush() {
  if (
    configuration ||
    initialization ||
    !("PushManager" in window) ||
    !("Notification" in window) ||
    !navigator.serviceWorker
  )
    return;
  const request = new window.AbortController();
  initialization = request;
  try {
    const response = await fetch(endpoint, {
      signal: request.signal,
      cache: "no-store",
    });
    if (!response.ok) return;
    const { applicationServerKey } = await response.json();
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (request.signal.aborted) return;
    configuration = { applicationServerKey, registration, subscription };
    updateButton(subscription);
  } catch {
    if (!request.signal.aborted)
      hint("Battery alerts are temporarily unavailable.");
  } finally {
    if (initialization === request) initialization = undefined;
  }
}

async function save(method, data, url = endpoint) {
  const response = await fetch(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!response.ok) throw new Error("Subscription could not be saved");
}

button.addEventListener("click", async () => {
  const settings = configuration;
  if (!settings) return;
  button.disabled = true;
  hint("");
  try {
    if (settings.subscription) {
      await save("DELETE", { endpoint: settings.subscription.endpoint });
      await settings.subscription.unsubscribe();
      settings.subscription = null;
      hint("Battery alerts disabled on this device.");
    } else {
      const permission = await window.Notification.requestPermission();
      if (permission !== "granted") {
        hint(
          "Allow notifications for Home Power in your browser or device settings.",
        );
        return;
      }
      const subscription = await settings.registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: settings.applicationServerKey,
      });
      try {
        await save("POST", subscription.toJSON());
      } catch (error) {
        await subscription.unsubscribe().catch(() => {});
        throw error;
      }
      settings.subscription = subscription;
      hint("Battery alerts enabled on this device.");
    }
    if (configuration === settings) updateButton(settings.subscription);
  } catch {
    if (configuration === settings)
      hint("Couldn't update battery alerts. Try again.");
  } finally {
    button.disabled = false;
  }
});

testButton.addEventListener("click", async () => {
  const subscription = configuration?.subscription;
  if (!subscription) return;
  testButton.disabled = true;
  try {
    await save("POST", { endpoint: subscription.endpoint }, endpoint + "?test");
    hint("Test alert sent.");
  } catch {
    hint("Couldn't send the test alert. Try again.");
  } finally {
    testButton.disabled = false;
  }
});
