import { chromium } from "playwright-core";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true,
});
try {
  const page = await browser.newPage({
    viewport: { width: 536, height: 724 },
    deviceScaleFactor: 2,
    hasTouch: true,
  });
  let count = 0,
    fail = false,
    auth = false,
    active = false,
    relay = true;
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const day = {
    date: "2026-12-16",
    status: "published",
    windows: [
      { start: 630, end: 780 },
      { start: 1140, end: 1380 },
    ],
  };
  const heat = {
    sync: "Synced",
    grid: 1,
    auto: true,
    desired: 22,
    reading: {
      room: 20.4,
      target: 22,
      min: 5,
      max: 35,
      manual: true,
      state: "Heating",
    },
  };
  const stamp = Date.parse("2026-12-16T14:47Z");
  await page.route("**/*", async (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path.startsWith("/kindle/")) {
      const name = path.split("/").pop() || "index.html";
      return r.fulfill({
        body: await readFile("web/kindle/" + name),
        contentType: name.endsWith("html")
          ? "text/html; charset=utf-8"
          : name.endsWith("js")
            ? "application/javascript"
            : "text/css",
      });
    }
    const k = path.split("/").pop();
    if (k === "session") {
      auth = true;
      return r.fulfill({ status: 204 });
    }
    if (!auth) return r.fulfill({ status: 401 });
    if (fail) return r.abort();
    if (r.request().method() === "POST") {
      count++;
      if (k === "heating") {
        await new Promise((resolve) => setTimeout(resolve, 250));
        return r.fulfill({ status: 409 });
      }
      if (k === "bluetti") relay = r.request().postDataJSON().relayOn;
    }
    const bluetti = {
      relayOn: relay,
      watts: relay ? 527 : 0,
      chargePhase: relay ? "charging" : "off",
    };
    const values = {
      time: { date: day.date, time: "16:47", now: stamp, dst: [0, 0] },
      dashboard: {
        checkedAt: 123,
        windowEnd: stamp / 1000,
        status: "online",
        bluettiControlEnabled: true,
        bluetti,
        battery: {
          chargePercent: 93,
          currentAmps: -3.6,
          voltageVolts: 13.4,
          forecast: { seconds: 79000, targetPercent: 10 },
        },
      },
      bluetti,
      heating: heat,
      alerts: { value: active ? "active" : "clear", at: stamp },
      weather: { value: { temp: -3, code: 71, low: -6, high: 0 }, at: stamp },
      rooms: [{ status: "Sensor pending" }, { status: "Sensor pending" }],
      "dtek-schedule": {
        today: day,
        tomorrow: { status: "unpublished", windows: [] },
      },
    };
    return r.fulfill({ json: values[k] });
  });
  page.setDefaultTimeout(5000);
  await page.goto("https://fixture.invalid/kindle/");
  await page.fill("#key", "mock");
  await page.tap("#login button");
  await page.waitForSelector("#plus:enabled");
  await page.waitForTimeout(350);
  console.log(
    errors,
    await page.evaluate(() => [
      document.body.innerText,
      document.documentElement.scrollHeight,
      document.documentElement.scrollWidth,
    ]),
  );
  assert.deepEqual(errors, []);
  assert(
    await page.evaluate(
      () =>
        document.documentElement.scrollHeight <= 724 &&
        document.documentElement.scrollWidth <= 536,
    ),
  );
  await page.screenshot({ path: "../preview.png" });
  await page.tap("#kiosk");
  await page.waitForFunction(() => document.fullscreenElement !== null);
  await page.tap("#kiosk");
  await page.waitForFunction(() => document.fullscreenElement === null);
  await page.tap("#tomorrow");
  assert.match(await page.innerText("#intervals"), /unavailable/);
  await page.tap("#today");
  await page.evaluate(() => {
    document.querySelector("#plus").click();
    document.querySelector("#plus").click();
  });
  await page.getByText(/Changed ·/).waitFor();
  assert.equal(count, 1);
  page.once("dialog", (d) => d.accept());
  await page.tap("#plug");
  await page.getByText("Outlet confirmed").waitFor();
  assert.equal(count, 2);
  active = true;
  await page.tap("#refresh");
  await page.getByText("AIR RAID ALERT").waitFor();
  fail = true;
  await page.waitForTimeout(200);
  await page.tap("#refresh");
  await page.getByText("Offline / stale").waitFor();
  assert(await page.isDisabled("#plus"));
  assert(await page.isDisabled("#plug"));
  fail = false;
  await page.tap("#refresh");
  await page.waitForSelector("#plus:enabled");
  assert.equal(count, 2);
  assert.deepEqual(errors, []);
  console.log("OK");
} finally {
  await browser.close();
}
