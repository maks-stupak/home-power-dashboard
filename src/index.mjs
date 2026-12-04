import { sample } from "./monitor.mjs";
import { handleDashboard } from "./dashboard-http.mjs";
import { createStore } from "./store.mjs";
import { handleTelegram } from "./telegram.mjs";

/** @satisfies {ExportedHandler<import("./types.d.ts").Env>} */
const worker = {
  scheduled(event, env) {
    return sample(
      env,
      createStore(env.DB),
      Math.floor(event.scheduledTime / 1000),
    );
  },

  fetch(request, env, ctx) {
    const store = createStore(env.DB);
    if (new URL(request.url).pathname.startsWith("/app/api/")) {
      return handleDashboard(request, env, store);
    }
    return handleTelegram(request, env, store, ctx);
  },
};

export default worker;
