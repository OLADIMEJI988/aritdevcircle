// Ranking rules for the daily challenge. Pure functions, no I/O, so they can be
// unit-tested and re-used unchanged by a real backend.
//
//   1. Qualification: a completed, valid attempt with every question correct.
//   2. Rank:          shortest completion time first.
//   3. Tie-breaker:   earliest submission timestamp.
//
// Anyone who finishes without a perfect score is shown, but never ranked, so a
// fast-but-wrong attempt can never outrank a correct one.

import { QAC } from '../config';

export function isQualified(a) {
  return (
    a.status === 'completed' &&
    a.score === a.total &&
    Number.isFinite(a.durationMs) &&
    a.durationMs >= QAC.MIN_PLAUSIBLE_MS &&
    a.durationMs <= QAC.MAX_ATTEMPT_MS
  );
}

/** Comparator for qualified entries: faster first, then earlier submission. */
export function compareQualified(a, b) {
  if (a.durationMs !== b.durationMs) return a.durationMs - b.durationMs;
  if (a.finishedAt !== b.finishedAt) return a.finishedAt - b.finishedAt;
  return String(a.playerId) < String(b.playerId) ? -1 : 1; // stable, deterministic
}

/** Comparator for the "completed but not ranked" group: more correct, then faster. */
function compareUnranked(a, b) {
  if (a.score !== b.score) return b.score - a.score;
  const ad = Number.isFinite(a.durationMs) ? a.durationMs : Infinity;
  const bd = Number.isFinite(b.durationMs) ? b.durationMs : Infinity;
  if (ad !== bd) return ad - bd;
  return a.finishedAt - b.finishedAt;
}

/**
 * entries: [{ playerId, name, score, total, status, durationMs, finishedAt, ... }]
 * returns { ranked: [...entry, rank], unranked: [...entry, rank: null] }
 */
export function buildLeaderboard(entries) {
  const withQ = entries.map((e) => ({ ...e, qualified: isQualified(e) }));
  const ranked = withQ
    .filter((e) => e.qualified)
    .sort(compareQualified)
    .map((e, i) => ({ ...e, rank: i + 1 }));
  const unranked = withQ
    .filter((e) => !e.qualified)
    .sort(compareUnranked)
    .map((e) => ({ ...e, rank: null }));
  return { ranked, unranked };
}

/** Consecutive-day participation streak ending today (or yesterday, if today is still open). */
export function computeStreaks(playedDayKeys, todayKey, addDays) {
  const set = new Set(playedDayKeys);
  let current = 0;
  let cursor = set.has(todayKey) ? todayKey : addDays(todayKey, -1);
  while (set.has(cursor)) {
    current += 1;
    cursor = addDays(cursor, -1);
  }
  const sorted = [...set].sort();
  let best = 0;
  let run = 0;
  let prev = null;
  for (const k of sorted) {
    run = prev && addDays(prev, 1) === k ? run + 1 : 1;
    best = Math.max(best, run);
    prev = k;
  }
  return { current, best };
}
