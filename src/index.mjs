import { pollHeatingEvents } from "./heating-events.ts";
import { receiveClimate } from "./indoor-climate.ts";
import { tickHeating } from "./heating.ts";
import { monitorBluetti } from "./bluetti.mjs";
import { checkBatteryPowerTransition } from "./battery-power-transition.mjs";
import { bridgeHeartbeat } from "./battery-bridge-http.mjs";
import { deliverBatteryPush } from "./battery-push.mjs";
import { handleBatteryTelemetry } from "./battery-http.mjs";
import { publishPowerRestored, sample } from "./monitor.mjs";
import {
  claimTapoLossConfirmation,
  tapoConfirmsGrid,
  verifyPowerState,
} from "./power-verification.mjs";
import { handleDashboard } from "./dashboard-http.mjs";
import { createStore } from "./store.mjs";
import { handleTelegram } from "./telegram.mjs";

/** @satisfies {ExportedHandler<import("./types.d.ts").Env>} */
const worker = {
  async scheduled(event, env) {
    const now = Math.floor(event.scheduledTime / 1000);
    const store = createStore(env.DB, env.BATTERY_DB);
    const minuteTick = event.cron === "* * * * *";
    const autoCutoff =
      env.BLUETTI_AUTO_CUTOFF === "true" &&
      env.BLUETTI_CONTROL_ENABLED === "true";
    const bluetti =
      env.BLUETTI_READER_URL &&
      env.BLUETTI_READER_TOKEN &&
      minuteTick === autoCutoff
        ? monitorBluetti(
            store,
            env.BLUETTI_READER_URL,
            env.BLUETTI_READER_TOKEN,
            now,
            autoCutoff,
            minuteTick
              ? async () => {
                  if (await claimTapoLossConfirmation(env, store, now)) {
                    await sample(env, store, now);
                  }
                }
              : undefined,
          )
            .then(async () => {
              if (
                !minuteTick ||
                env.TAPO_GRID_SOURCE_ENABLED !== "true" ||
                (await store.latestKnownBefore(now))?.state !== 0 ||
                !(await tapoConfirmsGrid(env))
              )
                return;
              await verifyPowerState(
                store,
                1,
                now,
                Boolean(env.BATTERY_DB || env.BMS_INGEST_TOKEN),
              );
              await publishPowerRestored(env, store, now);
            })
            .catch((error) => {
              console.warn("Bluetti monitoring failed", error?.name);
            })
        : undefined;
    const heatingEvents =
      minuteTick && env.TUYA_HEATING_EVENTS
        ? pollHeatingEvents(env, store).catch((error) =>
            console.warn("Tuya heating event poll failed", error?.message),
          )
        : undefined;
    await Promise.all([
      minuteTick ? undefined : sample(env, store, now),
      bluetti,
    ]);
    await tickHeating(env, store, now).catch(() =>
      console.warn("Heating sync failed"),
    );
    await heatingEvents;
  },

  fetch(request, env, ctx) {
    const store = createStore(env.DB, env.BATTERY_DB);
    const { pathname } = new URL(request.url);
    if (pathname === "/telemetry/climate")
      return receiveClimate(request, env, store, Date.now());
    if (pathname === "/telemetry/bridge") {
      return bridgeHeartbeat(
        request,
        env.BMS_INGEST_TOKEN,
        env.BATTERY_DB ?? env.DB,
        Math.floor(Date.now() / 1000),
      );
    }
    if (pathname === "/telemetry") {
      return handleBatteryTelemetry(
        request,
        env.BMS_INGEST_TOKEN,
        store,
        Date.now(),
        env.PUSH_PUBLIC_KEY && env.PUSH_PRIVATE_KEY && env.PUSH_SUBJECT
          ? (message) => ctx.waitUntil(deliverBatteryPush(env, message))
          : undefined,
        () =>
          ctx.waitUntil(checkBatteryPowerTransition(env, store, Date.now())),
      );
    }
    if (pathname.startsWith("/app/api/")) {
      return handleDashboard(request, env, store);
    }
    return handleTelegram(request, env, store, ctx);
  },
};

export default worker;
