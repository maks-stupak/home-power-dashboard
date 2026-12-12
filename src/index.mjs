import { checkBatteryPowerTransition } from "./battery-power-transition.mjs";
import { bridgeHeartbeat } from "./battery-bridge-http.mjs";
import { deliverBatteryPush } from "./battery-push.mjs";
import { handleBatteryTelemetry } from "./battery-http.mjs";
import { sample } from "./monitor.mjs";
import { handleDashboard } from "./dashboard-http.mjs";
import { createStore } from "./store.mjs";
import { handleTelegram } from "./telegram.mjs";

/** @satisfies {ExportedHandler<import("./types.d.ts").Env>} */
const worker = {
  scheduled(event, env) {
    return sample(
      env,
      createStore(env.DB, env.BATTERY_DB),
      Math.floor(event.scheduledTime / 1000),
    );
  },

  fetch(request, env, ctx) {
    const store = createStore(env.DB, env.BATTERY_DB);
    const { pathname } = new URL(request.url);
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
