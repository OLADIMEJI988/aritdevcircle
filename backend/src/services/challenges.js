// Administrator-side challenge management. Nothing in this file (or anywhere in
// the backend) creates a challenge on its own: every row starts from an admin action.
import { query, tx, uuid, dbNow, isDuplicate, isCheckViolation } from '../db.js';
import { audit } from './audit.js';
import { badRequest, conflict, notFound } from '../lib/http.js';
import { normaliseChallenge } from '../lib/validateChallenge.js';
import { CHALLENGE_COLS, publicChallenge } from '../lib/challengeShape.js';
import { buildBoard } from './leaderboard.js';

const PUBLISH_LOCK = 'publish-window'; // serialises publish/overlap checks

async function attemptCount(client, id) {
  const { rows } = await client.query('SELECT count(*) AS n FROM gc_attempts WHERE challenge_id = $1', [id]);
  return rows[0].n;
}

async function writeQuestions(client, challengeId, questions) {
  await client.query('DELETE FROM gc_questions WHERE challenge_id = $1', [challengeId]);
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    const qid = uuid();
    await client.query(
      'INSERT INTO gc_questions (id, challenge_id, position, text, explanation) VALUES ($1,$2,$3,$4,$5)',
      [qid, challengeId, i + 1, q.text, q.explanation]);
    for (let o = 0; o < q.options.length; o++) {
      await client.query('INSERT INTO gc_options (id, question_id, position, text, is_correct) VALUES ($1,$2,$3,$4,$5)',
        [uuid(), qid, o + 1, q.options[o], o === q.correctIndex ? 1 : 0]);
    }
  }
}

function mapDbError(e) {
  if (isDuplicate(e, 'challenges_date')) {
    return conflict('A challenge already exists for that date. Edit it, or choose another date.', 'DATE_TAKEN');
  }
  if (isCheckViolation(e)) return badRequest(e.sqlMessage || e.message, 'INVALID');
  return e;
}

/**
 * Publishing rule: exactly 5 questions, each with 2+ options and exactly one correct answer.
 * Checked here by the API; the optional triggers.sql repeats the same rule inside the database.
 */
async function assertPublishable(client, id, expected) {
  const qs = await client.query('SELECT id FROM gc_questions WHERE challenge_id = $1', [id]);
  if (qs.rows.length !== expected) throw badRequest(`A challenge needs exactly ${expected} questions to be published (it has ${qs.rows.length}).`, 'BAD_QUESTIONS');
  const bad = await client.query(
    `SELECT q.id FROM gc_questions q WHERE q.challenge_id = $1
       AND ( (SELECT COUNT(*) FROM gc_options o WHERE o.question_id = q.id) < 2
          OR (SELECT COUNT(*) FROM gc_options o WHERE o.question_id = q.id AND o.is_correct = 1) <> 1 )`, [id]);
  if (bad.rows.length) throw badRequest('Every question needs at least 2 options and exactly 1 correct answer.', 'BAD_QUESTION');
}

export async function adminList() {
  const { rows } = await query(`
    SELECT ${CHALLENGE_COLS},
      (SELECT count(*) FROM gc_attempts a WHERE a.challenge_id = c.id) AS attempts,
      (SELECT count(DISTINCT a.user_id) FROM gc_attempts a WHERE a.challenge_id = c.id) AS participants
    FROM gc_challenges c ORDER BY c.challenge_date DESC, c.created_at DESC`);
  return rows.map((r) => ({ ...publicChallenge(r), status: r.status, attempts: r.attempts, participants: r.participants, locked: r.attempts > 0 }));
}

export async function adminGet(id) {
  const { rows } = await query(`SELECT ${CHALLENGE_COLS} FROM gc_challenges c WHERE c.id = $1`, [id]);
  if (!rows[0]) throw notFound('Challenge not found.');
  const n = await attemptCount({ query }, id);
  const qs = await query('SELECT id, position, text, explanation FROM gc_questions WHERE challenge_id = $1 ORDER BY position', [id]);
  const opts = await query(
    `SELECT o.question_id, o.text, o.is_correct FROM gc_options o JOIN gc_questions q ON q.id = o.question_id
     WHERE q.challenge_id = $1 ORDER BY o.position`, [id]);
  return {
    ...publicChallenge(rows[0]), status: rows[0].status, locked: n > 0, attempts: n,
    questions: qs.rows.map((q) => {
      const mine = opts.rows.filter((o) => o.question_id === q.id);
      return { text: q.text, explanation: q.explanation, options: mine.map((o) => o.text), correctIndex: mine.findIndex((o) => o.is_correct) };
    }),
  };
}

export async function create(actorId, input) {
  const v = normaliseChallenge(input, { strict: false });
  try {
    const id = uuid();
    await tx(async (c) => {
      await c.query(
        `INSERT INTO gc_challenges (id, title, topic, description, challenge_date, starts_at, closes_at, time_limit_seconds, max_attempts, created_by, updated_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10)`,
        [id, v.title, v.topic, v.description, v.challengeDate, v.startsAt, v.closesAt, v.timeLimitSeconds, v.maxAttempts, actorId]);
      await writeQuestions(c, id, v.questions);
      await audit(c, actorId, 'challenge.create', 'challenge', id, { title: v.title });
    });
    return adminGet(id);
  } catch (e) { throw mapDbError(e); }
}

export async function update(actorId, id, input) {
  try {
    await tx(async (c) => {
      const cur = await c.query('SELECT status FROM gc_challenges WHERE id = $1 FOR UPDATE', [id]);
      if (!cur.rows[0]) throw notFound('Challenge not found.');
      if (await attemptCount(c, id) > 0) throw conflict('Players have already started this challenge, so it can no longer be edited.', 'LOCKED');
      const v = normaliseChallenge(input, { strict: cur.rows[0].status === 'published' });
      if (cur.rows[0].status === 'published') {
        await c.lock(PUBLISH_LOCK);
        const clash = await c.query(
          `SELECT title FROM gc_challenges WHERE status = 'published' AND id <> $1 AND starts_at < $3 AND closes_at > $2 LIMIT 1`,
          [id, v.startsAt, v.closesAt]);
        if (clash.rows[0]) throw conflict(`This schedule overlaps the published challenge "${clash.rows[0].title}".`, 'OVERLAP');
      }
      await c.query(
        `UPDATE gc_challenges SET title=$2, topic=$3, description=$4, challenge_date=$5, starts_at=$6, closes_at=$7,
           time_limit_seconds=$8, max_attempts=$9, updated_by=$10, updated_at=UTC_TIMESTAMP(3) WHERE id=$1`,
        [id, v.title, v.topic, v.description, v.challengeDate, v.startsAt, v.closesAt, v.timeLimitSeconds, v.maxAttempts, actorId]);
      await writeQuestions(c, id, v.questions);
      await audit(c, actorId, 'challenge.update', 'challenge', id, { title: v.title });
    });
    return adminGet(id);
  } catch (e) { throw mapDbError(e); }
}

export async function publish(actorId, id) {
  try {
    await tx(async (c) => {
      await c.lock(PUBLISH_LOCK);
      const { rows } = await c.query('SELECT * FROM gc_challenges WHERE id = $1 FOR UPDATE', [id]);
      const ch = rows[0];
      if (!ch) throw notFound('Challenge not found.');
      if (ch.status === 'published') throw conflict('This challenge is already published.', 'ALREADY_PUBLISHED');
      if (ch.closes_at.getTime() <= await dbNow(c)) throw badRequest('The closing time has already passed. Edit the schedule before publishing.', 'BAD_WINDOW');
      const clash = await c.query(
        `SELECT title FROM gc_challenges WHERE status = 'published' AND id <> $1 AND starts_at < $3 AND closes_at > $2 LIMIT 1`,
        [id, ch.starts_at, ch.closes_at]);
      if (clash.rows[0]) throw conflict(`This schedule overlaps the published challenge "${clash.rows[0].title}". Only one challenge can be live at a time.`, 'OVERLAP');
      await assertPublishable(c, id, ch.question_count);
      await c.query(`UPDATE gc_challenges SET status = 'published', published_at = UTC_TIMESTAMP(3), updated_by = $2, updated_at = UTC_TIMESTAMP(3) WHERE id = $1`, [id, actorId]);
      await audit(c, actorId, 'challenge.publish', 'challenge', id, { title: ch.title });
    });
    return adminGet(id);
  } catch (e) { throw mapDbError(e); }
}

export async function unpublish(actorId, id) {
  await tx(async (c) => {
    const { rows } = await c.query('SELECT status, title FROM gc_challenges WHERE id = $1 FOR UPDATE', [id]);
    if (!rows[0]) throw notFound('Challenge not found.');
    if (rows[0].status !== 'published') throw conflict('This challenge is not published.', 'NOT_PUBLISHED');
    if (await attemptCount(c, id) > 0) throw conflict('Players have already started this challenge. Use "Close now" to end it instead.', 'LOCKED');
    await c.query(`UPDATE gc_challenges SET status = 'draft', published_at = NULL, updated_by = $2, updated_at = UTC_TIMESTAMP(3) WHERE id = $1`, [id, actorId]);
    await audit(c, actorId, 'challenge.unpublish', 'challenge', id, { title: rows[0].title });
  });
  return adminGet(id);
}

/** Ends a live challenge immediately. Attempts already in progress may finish within their time limit. */
export async function closeNow(actorId, id) {
  await tx(async (c) => {
    const { rows } = await c.query(
      `SELECT status, starts_at, closes_at, title FROM gc_challenges WHERE id = $1 FOR UPDATE`, [id]);
    const ch = rows[0];
    if (!ch) throw notFound('Challenge not found.');
    const now = await dbNow(c);
    if (ch.status !== 'published' || ch.starts_at.getTime() > now || ch.closes_at.getTime() <= now) throw conflict('Only a live challenge can be closed.', 'NOT_LIVE');
    await c.query('UPDATE gc_challenges SET closes_at = UTC_TIMESTAMP(3), updated_by = $2, updated_at = UTC_TIMESTAMP(3) WHERE id = $1', [id, actorId]);
    await audit(c, actorId, 'challenge.close', 'challenge', id, { title: ch.title });
  });
  return adminGet(id);
}

export async function remove(actorId, id) {
  await tx(async (c) => {
    const { rows } = await c.query('SELECT status, title FROM gc_challenges WHERE id = $1 FOR UPDATE', [id]);
    if (!rows[0]) throw notFound('Challenge not found.');
    if (rows[0].status !== 'draft') throw conflict('Unpublish the challenge before deleting it.', 'NOT_DRAFT');
    if (await attemptCount(c, id) > 0) throw conflict('This challenge has recorded attempts and cannot be deleted.', 'LOCKED');
    await c.query('DELETE FROM gc_challenges WHERE id = $1', [id]);
    await audit(c, actorId, 'challenge.delete', 'challenge', id, { title: rows[0].title });
  });
  return { ok: true };
}

/** Real participants + results + per-question accuracy for one challenge. */
export async function adminResults(id) {
  const ch = await query(`SELECT ${CHALLENGE_COLS} FROM gc_challenges c WHERE c.id = $1`, [id]);
  if (!ch.rows[0]) throw notFound('Challenge not found.');
  const board = await buildBoard(id, null);
  const att = await query(
    `SELECT count(*) AS attempts, count(CASE WHEN status = 'in_progress' THEN 1 END) AS in_progress FROM gc_attempts WHERE challenge_id = $1`, [id]);
  const perQ = await query(`
    SELECT q.id, q.position, q.text,
      count(aa.question_id) AS answered, count(CASE WHEN aa.is_correct = 1 THEN 1 END) AS correct
    FROM gc_questions q LEFT JOIN gc_attempt_answers aa ON aa.question_id = q.id
    WHERE q.challenge_id = $1 GROUP BY q.id ORDER BY q.position`, [id]);
  return {
    challenge: { ...publicChallenge(ch.rows[0]), status: ch.rows[0].status },
    totals: { participants: board.participantCount, qualified: board.qualifiedCount, attempts: att.rows[0].attempts, inProgress: att.rows[0].in_progress },
    rows: [...board.ranked, ...board.unranked],
    perQuestion: perQ.rows.map((r) => ({ id: r.id, text: r.text, answered: r.answered, correct: r.correct })),
  };
}

export async function recentAudit(limit = 50) {
  const { rows } = await query(
    `SELECT a.id, a.action, a.entity_id, a.details, a.created_at, u.display_name AS actor
     FROM gc_audit_log a LEFT JOIN gc_users u ON u.id = a.actor_id ORDER BY a.id DESC LIMIT $1`, [limit]);
  return rows.map((r) => ({ id: Number(r.id), action: r.action, entityId: r.entity_id, details: typeof r.details === 'string' ? JSON.parse(r.details) : r.details, at: r.created_at.getTime(), actor: r.actor }));
}
