// Leaderboards are always derived from real recorded attempts of ONE challenge.
import { query, dbNow } from '../db.js';
import { CHALLENGE_COLS, publicChallenge } from '../lib/challengeShape.js';
import { notFound } from '../lib/http.js';

/**
 * Ranked: members whose best attempt is a qualified one (all correct, valid time),
 *         ordered by shortest time, then earliest submission (see gc_leaderboard view).
 * Unranked: members who finished but never qualified, shown for transparency only.
 */
export async function buildBoard(challengeId, viewerId) {
  const ranked = await query(
    `SELECT l.\`rank\` AS \`rank\`, l.user_id, l.duration_ms, l.finished_at, l.score, l.total, u.display_name, u.avatar_url
     FROM gc_leaderboard l JOIN gc_users u ON u.id = l.user_id
     WHERE l.challenge_id = $1 ORDER BY l.\`rank\``, [challengeId]);
  const unranked = await query(
    `SELECT t.user_id, t.status, t.score, t.total, t.duration_ms, t.finished_at, u.display_name, u.avatar_url
     FROM (
       SELECT a.user_id, a.status, a.score, a.total, a.duration_ms, a.finished_at,
              ROW_NUMBER() OVER (PARTITION BY a.user_id ORDER BY a.score DESC, (a.duration_ms IS NULL), a.duration_ms, a.finished_at) AS rn
       FROM gc_attempts a
       WHERE a.challenge_id = $1 AND a.status <> 'in_progress'
         AND NOT EXISTS (SELECT 1 FROM gc_attempts q WHERE q.challenge_id = a.challenge_id AND q.user_id = a.user_id AND q.qualified = 1)
     ) t JOIN gc_users u ON u.id = t.user_id
     WHERE t.rn = 1`, [challengeId]);

  const map = (r, rank) => ({
    rank, userId: r.user_id, name: r.display_name, avatarUrl: r.avatar_url || null,
    score: r.score, total: r.total, status: rank ? 'completed' : r.status,
    durationMs: r.duration_ms, finishedAt: r.finished_at.getTime(), isYou: !!viewerId && r.user_id === viewerId,
  });
  const r = ranked.rows.map((x) => map(x, x.rank));
  const u = unranked.rows.map((x) => map(x, null))
    .sort((a, b) => b.score - a.score || (a.durationMs ?? Infinity) - (b.durationMs ?? Infinity) || a.finishedAt - b.finishedAt);
  return {
    ranked: r, unranked: u, qualifiedCount: r.length, participantCount: r.length + u.length,
    you: r.find((e) => e.isYou) || u.find((e) => e.isYou) || null,
  };
}

/** Public leaderboard for a published challenge that has started. */
export async function leaderboardFor(challengeId, viewerId) {
  const { rows } = await query(
    `SELECT ${CHALLENGE_COLS} FROM gc_challenges c WHERE c.id = $1 AND c.status = 'published' AND c.starts_at <= UTC_TIMESTAMP(3)`, [challengeId]);
  if (!rows[0]) throw notFound('That challenge has no leaderboard.');
  const board = await buildBoard(challengeId, viewerId);
  return { serverNow: await dbNow(), challenge: publicChallenge(rows[0]), ...board };
}
