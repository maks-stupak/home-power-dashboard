import type { PlugState } from "./types.d.ts";
export type Settings = {
  auto: boolean;
  comfort: number;
  eco: number;
  grid: PlugState;
  pending?: number;
  attempts: number;
  retryAt: number;
};
export const defaults: Settings = {
  auto: false,
  comfort: 22,
  eco: 18,
  grid: null,
  attempts: 0,
  retryAt: 0,
};
export function queue(s: Settings, target?: number) {
  s.pending = target;
  s.attempts = 0;
  s.retryAt = 0;
}
export function transition(s: Settings, grid: PlugState) {
  if (!s.auto || grid === null || grid === s.grid) return;
  s.grid = grid;
  queue(s, grid === 1 ? s.comfort : s.eco);
}

export type Adjustment = {
  profile: "grid" | "eco" | "manual";
  expected: number;
  step: 0.5 | -0.5;
};
export type Change =
  { target: number } | { auto: boolean; comfort: number; eco: number };
export function applyChange(s: Settings, change: Change) {
  if ("target" in change) {
    s.auto = false;
    s.grid = null;
    queue(s, change.target);
    return;
  }
  // Explicitly saving automatic settings re-applies the active preset.
  // A fresh device read still suppresses duplicate writes.
  if (change.auto || s.auto || s.attempts >= 3) {
    s.grid = null;
    queue(s);
  }
  s.auto = change.auto;
  s.comfort = change.comfort;
  s.eco = change.eco;
}
