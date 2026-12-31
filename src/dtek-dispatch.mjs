/** @param {string | null | undefined} pendingUntil @param {string | null | undefined} failed @param {number} now */
export function dtekRefreshStatus(pendingUntil, failed, now) {
  const until = Number(pendingUntil) || 0;
  const dtekPending = until > now;
  return {
    dtekPending,
    dtekRefreshFailed: !dtekPending && (failed === "1" || until > 0),
  };
}

/** @param {import("./types.d.ts").Env} env @param {string} [chatId] */
export async function startDtekLookup(env, chatId = "") {
  const { DTEK_GITHUB_REPOSITORY: repository, DTEK_GITHUB_TOKEN: token } = env;
  if (!repository || !token) return false;

  try {
    const response = await fetch(
      `https://api.github.com/repos/${repository}/actions/workflows/dtek.yml/dispatches`,
      {
        method: "POST",
        headers: {
          accept: "application/vnd.github+json",
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          "user-agent": "Home-Power-Monitor",
          "x-github-api-version": "2026-03-10",
        },
        body: JSON.stringify({ ref: "main", inputs: { chat_id: chatId } }),
        signal: AbortSignal.timeout(8000),
      },
    );
    if (response.ok) return true;
    console.warn("DTEK workflow dispatch failed", response.status);
  } catch {
    console.warn("DTEK workflow dispatch failed");
  }
  return false;
}

/** @param {import("./types.d.ts").Env} env @param {string} chatId */
export async function dispatchDtek(env, chatId) {
  if (!env.DTEK_GITHUB_REPOSITORY || !env.DTEK_GITHUB_TOKEN) {
    return "DTEK lookup is not configured yet.";
  }
  return (await startDtekLookup(env, chatId))
    ? "Checking DTEK…"
    : "Could not start the DTEK lookup. Try /dtek again later.";
}
