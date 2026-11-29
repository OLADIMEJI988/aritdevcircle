// Playing a challenge. Every rule that decides the competition lives here, on the
// server: availability, the one-attempt limit, timing (database clock), grading,
// qualification. The browser only ever sends "which option did the player pick".
import { randomBytes } from 'node:crypto';
import { query, tx, dbNow, uuid } from '../db.js';
import { config } from '../config.js';
import { CHALLENGE_COLS, publicChallenge } from '../lib/challengeShape.js';
import { conflict, notFound } from '../lib/http.js';
import { seededShuffle } from '../lib/shuffle.js';
import { buildBoard } from './leaderboard.js';

async function loadQuestions(client, challengeId) {
  const { rows } = await client.query(
    'SELECT id, position, text, explanation FROM gc_questions WHERE challenge_id = $1 ORDER BY position', [challengeId]);
  const opts = await client.query(
    `SELECT o.id, o.question_id, o.text, o.is_correct FROM gc_options o JOIN gc_questions q ON q.id = o.question_id
     WHERE q.challenge_id = $1 ORDER BY o.position`, [challengeId]);
  return rows
    .map((q) => ({ ...q, options: opts.rows.filter((o) => o.question_id === q.id).map((o) => ({ id: o.id, text: o.text, correct: o.is_correct })) }))
    .filter((q) => q.options.length > 0);
}

const shuffledOptions = (q, seed) => seededShuffle(q.options, `${seed}|${q.id}`);

function servedQuestion(questions, seed, index) {
  const q = questions[index];
  return {
    id: q.id, index, total: questions.length, text: q.text,
    options: shuffledOptions(q, seed).map((o) => ({ id: o.id, text: o.text })), // never includes is_correct
  };
}

const publicAttempt = (a, now) => ({
  id: a.id, challengeId: a.challenge_id, attemptNo: a.attempt_no, status: a.status,
  startedAt: a.started_at.getTime(), serverNow: now,
  ...(a.status === 'in_progress' ? {} : { finishedAt: a.finished_at.getTime(), durationMs: a.duration_ms, score: a.score, total: a.total, qualified: a.qualified }),
});

/** Closes an open attempt that has run past the time limit (+ network grace). Caller holds a row lock. */
async function settleIfExpired(client, attempt, challenge) {
  if (attempt.status !== 'in_progress') return attempt;
  const limitMs = challenge.time_limit_seconds * 1000;
  const { rows } = await client.query(
    `SELECT TIMESTAMPDIFF(MICROSECOND, $1, UTC_TIMESTAMP(3)) DIV 1000 AS elapsed`, [attempt.started_at]);
  if (rows[0].elapsed <= limitMs + config.graceMs) return attempt;
  const sc = await client.query(
    `SELECT count(CASE WHEN is_correct = 1 THEN 1 END) AS score FROM gc_attempt_answers WHERE attempt_id = $1`, [attempt.id]);
  await client.query(
    `UPDATE gc_attempts SET status = 'expired', finished_at = DATE_ADD(started_at, INTERVAL $2 MICROSECOND),
       score = $3, total = $4, qualified = 0, invalid_reason = 'time limit exceeded'
     WHERE id = $1`, [attempt.id, limitMs * 1000, sc.rows[0].score, challenge.question_count]);
  return (await client.query('SELECT * FROM gc_attempts WHERE id = $1', [attempt.id])).rows[0];
}

async function getChallengeRow(client, id) {
  const { rows } = await client.query(`SELECT ${CHALLENGE_COLS} FROM gc_challenges c WHERE c.id = $1 AND c.status = 'published'`, [id]);
  return rows[0] || null;
}

/** The single live challenge right now, if an administrator has published one. */
export async function findLive(client = { query }) {
  const { rows } = await client.query(
    `SELECT ${CHALLENGE_COLS} FROM gc_challenges c
     WHERE c.status = 'published' AND c.starts_at <= UTC_TIMESTAMP(3) AND c.closes_at > UTC_TIMESTAMP(3)
     ORDER BY c.starts_at DESC LIMIT 1`);
  return rows[0] || null;
}

/** A member's relationship to a challenge: how many attempts, and whether they can play. */
export async function attemptStatus(userId, challengeRow) {
  if (!userId) return { state: 'signed_out', attemptsUsed: 0, maxAttempts: challengeRow.max_attempts, canPlay: false };
  await tx(async (c) => {
    // lazily expire any stale open attempt so status is accurate
    const { rows } = await c.query(`SELECT * FROM gc_attempts WHERE challenge_id = $1 AND user_id = $2 AND status = 'in_progress' FOR UPDATE`, [challengeRow.id, userId]);
    if (rows[0]) await settleIfExpired(c, rows[0], challengeRow);
  });
  const { rows } = await query(
    `SELECT count(CASE WHEN status <> 'in_progress' THEN 1 END) AS finished, count(CASE WHEN status = 'in_progress' THEN 1 END) AS open,
            max(attempt_no) AS last_no
     FROM gc_attempts WHERE challenge_id = $1 AND user_id = $2`, [challengeRow.id, userId]);
  const { finished, open } = rows[0];
  const used = finished + open;
  const live = challengeRow.lifecycle === 'live';
  let state = 'not_started';
  if (open) state = 'in_progress';
  else if (finished) state = used >= challengeRow.max_attempts ? 'completed' : 'can_retry';
  return { state, attemptsUsed: used, maxAttempts: challengeRow.max_attempts, canPlay: live && (open > 0 || used < challengeRow.max_attempts) };
}

export async function start(userId, challengeId) {
  return tx(async (c) => {
    await c.lock(`attempt:${challengeId}:${userId}`);
    const ch = await getChallengeRow(c, challengeId);
    if (!ch) throw notFound('That challenge does not exist.');
    if (ch.lifecycle !== 'live') throw conflict('This challenge is not open right now.', 'NOT_AVAILABLE');
    const open = await c.query(`SELECT * FROM gc_attempts WHERE challenge_id = $1 AND user_id = $2 AND status = 'in_progress' FOR UPDATE`, [challengeId, userId]);
    if (open.rows[0]) {
      const settled = await settleIfExpired(c, open.rows[0], ch);
      if (settled.status === 'in_progress') { // resume: the clock keeps running from the original start
        const qs = await loadQuestions(c, challengeId);
        return { attempt: publicAttempt(settled, await dbNow(c)), question: servedQuestion(qs, settled.seed, await answeredCount(c, settled.id)), challenge: publicChallenge(ch) };
      }
    }
    const used = await c.query('SELECT count(*) AS n FROM gc_attempts WHERE challenge_id = $1 AND user_id = $2', [challengeId, userId]);
    if (used.rows[0].n >= ch.max_attempts) throw conflict('You have used all your attempts for this challenge.', 'ALREADY_PLAYED');
    const qs = await loadQuestions(c, challengeId);
    if (qs.length !== ch.question_count) throw conflict('This challenge is not ready.', 'NOT_AVAILABLE');
    const attemptId = uuid();
    await c.query(
      `INSERT INTO gc_attempts (id, challenge_id, user_id, attempt_no, seed, started_at) VALUES ($1,$2,$3,$4,$5, UTC_TIMESTAMP(3))`,
      [attemptId, challengeId, userId, used.rows[0].n + 1, randomBytes(12).toString('hex')]);
    const ins = await c.query('SELECT * FROM gc_attempts WHERE id = $1', [attemptId]);
    return { attempt: publicAttempt(ins.rows[0], await dbNow(c)), question: servedQuestion(qs, ins.rows[0].seed, 0), challenge: publicChallenge(ch) };
  });
}

async function answeredCount(client, attemptId) {
  const { rows } = await client.query('SELECT count(*) AS n FROM gc_attempt_answers WHERE attempt_id = $1', [attemptId]);
  return rows[0].n;
}

/** Resume info for a member's open attempt on a challenge, or null. */
export async function active(userId, challengeId) {
  return tx(async (c) => {
    const ch = await getChallengeRow(c, challengeId);
    if (!ch) return null;
    const { rows } = await c.query(`SELECT * FROM gc_attempts WHERE challenge_id = $1 AND user_id = $2 AND status = 'in_progress' FOR UPDATE`, [challengeId, userId]);
    if (!rows[0]) return null;
    const settled = await settleIfExpired(c, rows[0], ch);
    if (settled.status !== 'in_progress') return null;
    const qs = await loadQuestions(c, challengeId);
    return { attempt: publicAttempt(settled, await dbNow(c)), question: servedQuestion(qs, settled.seed, await answeredCount(c, settled.id)), challenge: publicChallenge(ch) };
  });
}

export async function answer(userId, attemptId, { questionId, optionId }) {
  return tx(async (c) => {
    const { rows } = await c.query('SELECT * FROM gc_attempts WHERE id = $1 AND user_id = $2 FOR UPDATE', [attemptId, userId]);
    let a = rows[0];
    if (!a) throw notFound('Attempt not found.');
    const ch = (await c.query(`SELECT ${CHALLENGE_COLS} FROM gc_challenges c WHERE c.id = $1`, [a.challenge_id])).rows[0];
    a = await settleIfExpired(c, a, ch);
    if (a.status === 'expired') throw conflict('Time ran out for this attempt.', 'TIMED_OUT');
    if (a.status !== 'in_progress') throw conflict('This attempt is already finished.', 'FINISHED');

    const qs = await loadQuestions(c, a.challenge_id);
    const k = await answeredCount(c, a.id);
    const expected = qs[k];
    if (!expected || expected.id !== questionId) throw conflict('That question was already answered or is out of order.', 'OUT_OF_ORDER');
    const opt = expected.options.find((o) => o.id === optionId);
    if (!opt) throw conflict('Invalid answer option.', 'BAD_OPTION');

    const prev = await c.query(
      `SELECT answered_at FROM gc_attempt_answers WHERE attempt_id = $1 ORDER BY answered_at DESC LIMIT 1`, [a.id]);
    const since = prev.rows[0] ? prev.rows[0].answered_at : a.started_at;
    await c.query(
      `INSERT INTO gc_attempt_answers (attempt_id, question_id, option_id, is_correct, answered_at, time_ms)
       VALUES ($1,$2,$3,$4, UTC_TIMESTAMP(3), TIMESTAMPDIFF(MICROSECOND, $5, UTC_TIMESTAMP(3)) DIV 1000)`,
      [a.id, questionId, optionId, opt.correct ? 1 : 0, since]);
    const ins = await c.query('SELECT answered_at FROM gc_attempt_answers WHERE attempt_id = $1 AND question_id = $2', [a.id, questionId]);

    if (k + 1 < qs.length) {
      return { done: false, attempt: publicAttempt(a, await dbNow(c)), question: servedQuestion(qs, a.seed, k + 1) };
    }
    // final answer: the server stamps the finish time and computes duration, score and qualification
    const score = (await c.query('SELECT count(CASE WHEN is_correct = 1 THEN 1 END) AS s FROM gc_attempt_answers WHERE attempt_id = $1', [a.id])).rows[0].s;
    const durationMs = Math.round((ins.rows[0].answered_at.getTime() - a.started_at.getTime()));
    const tooFast = durationMs < config.minPlausibleMs;
    const status = tooFast ? 'invalid' : 'completed';
    const qualified = !tooFast && score === qs.length;
    await c.query(
      `UPDATE gc_attempts SET status=$2, finished_at=$3, duration_ms=$4, score=$5, total=$6, qualified=$7, invalid_reason=$8
       WHERE id=$1`,
      [a.id, status, ins.rows[0].answered_at, durationMs, score, qs.length, qualified ? 1 : 0, tooFast ? 'completed faster than humanly plausible' : null]);
    const fin = await c.query('SELECT * FROM gc_attempts WHERE id = $1', [a.id]);
    return { done: true, attempt: publicAttempt(fin.rows[0], await dbNow(c)) };
  });
}

/** Result of the member's most recent finished attempt, with breakdown and leaderboard position. */
export async function result(userId, challengeId) {
  const chRes = await query(
    `SELECT ${CHALLENGE_COLS} FROM gc_challenges c WHERE c.id = $1 AND c.status = 'published' AND c.starts_at <= UTC_TIMESTAMP(3)`, [challengeId]);
  const ch = chRes.rows[0];
  if (!ch) throw notFound('Challenge not found.');
  // settle a stale open attempt first, so a timed-out run shows its result
  await attemptStatus(userId, ch);
  const att = await query(
    `SELECT * FROM gc_attempts WHERE challenge_id = $1 AND user_id = $2 AND status <> 'in_progress' ORDER BY attempt_no DESC LIMIT 1`, [challengeId, userId]);
  const a = att.rows[0];
  if (!a) {
    const open = await query(`SELECT 1 FROM gc_attempts WHERE challenge_id = $1 AND user_id = $2 AND status = 'in_progress'`, [challengeId, userId]);
    if (open.rows[0]) throw conflict('Finish the challenge to see your results.', 'NOT_FINISHED');
    return null;
  }
  const qs = await loadQuestions({ query }, challengeId);
  const answers = (await query('SELECT * FROM gc_attempt_answers WHERE attempt_id = $1', [a.id])).rows;
  const closed = ch.lifecycle === 'closed';
  const breakdown = qs.map((q) => {
    const ans = answers.find((x) => x.question_id === q.id);
    const opts = shuffledOptions(q, a.seed);
    const correct = !!ans && ans.is_correct;
    const reveal = correct || closed; // a missed question's answer stays hidden while the challenge is open
    return {
      id: q.id, text: q.text, options: opts.map((o) => o.text),
      yourIndex: ans ? opts.findIndex((o) => o.id === ans.option_id) : null,
      answered: !!ans, correct,
      correctIndex: reveal ? opts.findIndex((o) => o.correct) : null,
      explanation: reveal && q.explanation ? q.explanation : null,
      timeMs: ans ? ans.time_ms : null,
    };
  });
  const board = await buildBoard(challengeId, userId);
  const rank = board.ranked.find((e) => e.isYou)?.rank ?? null;
  const reason = a.status === 'expired' ? 'timed_out' : a.status === 'invalid' ? 'invalid' : !a.qualified ? 'not_perfect' : null;
  const used = (await query('SELECT count(*) AS n FROM gc_attempts WHERE challenge_id = $1 AND user_id = $2', [challengeId, userId])).rows[0].n;
  return {
    serverNow: await dbNow(), challenge: publicChallenge(ch), closed,
    attempt: publicAttempt(a, 0), breakdown, rank, qualified: !!a.qualified && rank != null,
    qualifiedCount: board.qualifiedCount, participantCount: board.participantCount, reason,
    attemptsUsed: used, maxAttempts: ch.max_attempts, bestCounts: ch.max_attempts > 1,
    closesAt: ch.closes_at.getTime(),
  };
}
