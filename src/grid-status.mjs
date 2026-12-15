import { bridgeIsReachable } from "./power-verification.mjs";
import { MAX_GAP } from "./domain.mjs";
/** @param {import("./types.d.ts").Sample|null} latest @param {import("./types.d.ts").Sample|null} live @param {number|null} heartbeat @param {boolean} bridgeEnabled @param {number} now */
export function gridStatus(latest, live, heartbeat, bridgeEnabled, now) {
  const liveIsNewer =
    live && now - live.ts <= 180 && live.ts > (latest?.ts ?? 0);
  const observation = liveIsNewer ? live : latest;
  const onlineRecently =
    observation?.state === 1 && bridgeIsReachable(observation.ts, now);
  const homeUnreachable =
    bridgeEnabled && !onlineRecently && !bridgeIsReachable(heartbeat, now);
  const current =
    !homeUnreachable && observation && now - observation.ts <= MAX_GAP
      ? observation.state
      : null;
  return { current, liveIsNewer, homeUnreachable, observation };
}
