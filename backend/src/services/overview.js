// Read models for the member-facing Game Centre. Everything is derived from rows
// that an administrator created and that real members produced. If there are none,
// the answer is simply empty.
import { query, dbNow } from '../db.js';
import { config } from '../config.js';
import { CHALLENGE_COLS, publicChallenge } from '../lib/challengeShape.js';
import { notFound } from '../lib/http.js';
import { attemptStatus, findLive } from './attempts.js';
import { buildBoard } from './leaderboard.js';

const PREVIEW_ROWS = 5;

async function nextUpcoming() {
  const { rows } = await query(
    `SELECT ${CHALLENGE_COLS} FROM gc_challenges c
     WHERE c.status = 'published' AND c.starts_at > UTC_TIMESTAMP(3) ORDER BY c.starts_at LIMIT 1`);
  return rows[0] || null;
}

/** Calendar day (YYYY-MM-DD) of an instant in the configured Game Centre timezone. */
export function dayKey(ms) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: config.gameTimezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
}

const teaser = (up) => (up ? { id: up.id, title: up.title, topic: up.topic, startsAt: up.starts_at.getTime(), closesAt: up.closes_at.getTime() } : null);

/**
 * True once nobody can still add a result: the challenge is closed AND no attempt that started
 * before the close is still inside its time allowance. Until then the board may still change.
 */
async function isFinalized(row) {
  if (row.lifecycle !== 'closed') return false;
  const { rows } = await query(
    `SELECT count(*) AS n FROM gc_attempts
     WHERE challenge_id = $1 AND status = 'in_progress'
       AND DATE_ADD(started_at, INTERVAL $2 MICROSECOND) > UTC_TIMESTAMP(3)`,
    [row.id, (row.time_limit_seconds * 1000 + config.graceMs) * 1000]);
  return rows[0].n === 0;
}

/**
 * The Game of the Day. A published challenge dated today stays here for the whole day:
 *   live      - inside its window; members can play
 *   upcoming  - published for today, window not open yet (preview + countdown)
 *   completed - window has ended; results and leaderboard are shown
 *   none      - no challenge exists for today (the genuine empty state)
 * Drafts are never returned. `upcoming` (a teaser) is only the next scheduled challenge on a later day.
 */
export async function today(userId) {
  const serverNow = await dbNow();
  const next = async () => teaser(await nextUpcoming());

  const live = await findLive();
  if (live) {
    return { serverNow, state: 'live', challenge: publicChallenge(live), attempt: await attemptStatus(userId, live), summary: null, upcoming: null };
  }

  const todayKey = dayKey(serverNow);
  let row = (await query(`SELECT ${CHALLENGE_COLS} FROM gc_challenges c WHERE c.status = 'published' AND c.challenge_date = $1 LIMIT 1`, [todayKey])).rows[0];
  if (!row) {
    // a game that ended earlier today but was dated for another day (e.g. ran past midnight)
    const recent = await query(
      `SELECT ${CHALLENGE_COLS} FROM gc_challenges c
       WHERE c.status = 'published' AND c.closes_at <= UTC_TIMESTAMP(3) AND c.closes_at > DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 2 DAY)
       ORDER BY c.closes_at DESC`);
    row = recent.rows.find((r) => dayKey(r.closes_at.getTime()) === todayKey);
  }
  if (!row) return { serverNow, state: 'none', challenge: null, attempt: null, summary: null, upcoming: await next() };

  const challenge = publicChallenge(row);
  if (row.lifecycle === 'scheduled') {
    return {
      serverNow, state: 'upcoming', challenge,
      attempt: { state: userId ? 'not_started' : 'signed_out', attemptsUsed: 0, maxAttempts: row.max_attempts, canPlay: false },
      summary: null, upcoming: null,
    };
  }

  // completed: results come from the real recorded attempts of this challenge
  const board = await buildBoard(row.id, userId);
  const top = board.ranked[0];
  return {
    serverNow, state: 'completed', challenge,
    attempt: await attemptStatus(userId, row),
    summary: {
      finalized: await isFinalized(row),
      participantCount: board.participantCount, qualifiedCount: board.qualifiedCount,
      winner: top ? { name: top.name, avatarUrl: top.avatarUrl, durationMs: top.durationMs } : null,
      fastestMs: top ? top.durationMs : null,
    },
    upcoming: await next(),
  };
}

/** Published challenges that have started, newest first: what the leaderboard picker offers. */
export async function playedChallenges(limit = 60) {
  const { rows } = await query(
    `SELECT ${CHALLENGE_COLS},
       (SELECT count(DISTINCT a.user_id) FROM gc_attempts a WHERE a.challenge_id = c.id AND a.status <> 'in_progress') AS participants
     FROM gc_challenges c WHERE c.status = 'published' AND c.starts_at <= UTC_TIMESTAMP(3)
     ORDER BY c.starts_at DESC LIMIT $1`, [limit]);
  return rows.map((r) => ({ ...publicChallenge(r), participants: r.participants }));
}

/** Closed published challenges only: the real history. */
export async function history(userId, limit = 20, excludeId = null) {
  const { rows } = await query(
    `SELECT ${CHALLENGE_COLS} FROM gc_challenges c
     WHERE c.status = 'published' AND c.closes_at <= UTC_TIMESTAMP(3) AND ($2 IS NULL OR c.id <> $2)
     ORDER BY c.closes_at DESC LIMIT $1`, [limit, excludeId]);
  const out = [];
  for (const r of rows) {
    const board = await buildBoard(r.id, userId);
    const you = board.you;
    out.push({
      challenge: publicChallenge(r),
      mine: you ? { status: you.status, score: you.score, total: you.total, durationMs: you.durationMs, rank: you.rank, qualified: you.rank != null } : null,
      winner: board.ranked[0] ? { name: board.ranked[0].name, avatarUrl: board.ranked[0].avatarUrl, durationMs: board.ranked[0].durationMs } : null,
      participantCount: board.participantCount, qualifiedCount: board.qualifiedCount,
    });
  }
  return out;
}

/** Member performance: derived from their real attempts only. */
export async function stats(userId) {
  const empty = { played: 0, perfect: 0, bestTimeMs: null, bestRank: null, streak: 0, bestStreak: 0, averageScore: null };
  const chs = await query(
    `SELECT c.id, (CASE WHEN UTC_TIMESTAMP(3) < c.closes_at THEN 1 ELSE 0 END) AS open,
       EXISTS (SELECT 1 FROM gc_attempts a WHERE a.challenge_id = c.id AND a.user_id = $1 AND a.status <> 'in_progress') AS played,
       EXISTS (SELECT 1 FROM gc_attempts a WHERE a.challenge_id = c.id AND a.user_id = $1 AND a.qualified = 1) AS perfect
     FROM gc_challenges c WHERE c.status = 'published' AND c.starts_at <= UTC_TIMESTAMP(3)
     ORDER BY c.starts_at DESC`, [userId]);
  if (!chs.rows.length) return { stats: empty, form: [] };

  const rows = chs.rows;
  // streak = consecutive published challenges played; an open challenge not yet played doesn't break it
  let streak = 0;
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].played) streak++;
    else if (i === 0 && rows[i].open) continue;
    else break;
  }
  let best = 0, run = 0;
  for (const r of [...rows].reverse()) { run = r.played ? run + 1 : 0; best = Math.max(best, run); }

  const agg = await query(
    `SELECT count(DISTINCT challenge_id) AS played, count(DISTINCT CASE WHEN qualified = 1 THEN challenge_id END) AS perfect,
            min(CASE WHEN qualified = 1 THEN duration_ms END) AS best_time, round(avg(score), 1) AS avg_score
     FROM gc_attempts WHERE user_id = $1 AND status <> 'in_progress'`, [userId]);
  const rank = await query('SELECT min(\`rank\`) AS r FROM gc_leaderboard WHERE user_id = $1', [userId]);
  const a = agg.rows[0];
  const form = rows.slice(0, 14).reverse().map((r) => ({
    challengeId: r.id, state: r.perfect ? 'perfect' : r.played ? 'played' : r.open ? 'open' : 'missed',
  }));
  return {
    stats: { played: a.played, perfect: a.perfect, bestTimeMs: a.best_time, bestRank: rank.rows[0].r, streak, bestStreak: best, averageScore: a.avg_score == null ? null : Number(a.avg_score) },
    form,
  };
}

export async function overview(userId) {
  const t = await today(userId);
  let board = null;
  if (t.state === 'live' || t.state === 'completed') {
    const b = await buildBoard(t.challenge.id, userId);
    board = {
      challengeId: t.challenge.id, preview: b.ranked.slice(0, PREVIEW_ROWS),
      you: b.you && b.you.rank ? b.you : null, youUnranked: b.you && !b.you.rank ? b.you : null,
      qualifiedCount: b.qualifiedCount, participantCount: b.participantCount,
    };
  }
  const s = userId ? await stats(userId) : { stats: null, form: [] };
  return { serverNow: t.serverNow, today: t, leaderboard: board, stats: s.stats, form: s.form, history: await history(userId, 10, t.state === 'completed' ? t.challenge.id : null) };
}

export async function publicChallengeById(id) {
  const { rows } = await query(
    `SELECT ${CHALLENGE_COLS} FROM gc_challenges c WHERE c.id = $1 AND c.status = 'published' AND c.starts_at <= UTC_TIMESTAMP(3)`, [id]);
  if (!rows[0]) throw notFound('Challenge not found.');
  return publicChallenge(rows[0]);
}
