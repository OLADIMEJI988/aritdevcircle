// Integration tests against a REAL PostgreSQL database.
//   TEST_DATABASE_URL=postgresql://user:pass@localhost:5432/scratch_db npm test
// The Game Centre tables in the target database are dropped and rebuilt from database/schema.sql
// (+ triggers.sql), so point it at a scratch DB (never your real one).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const URL_ = process.env.TEST_DATABASE_URL;
if (!URL_) { console.log('TEST_DATABASE_URL not set; skipping integration tests'); process.exit(0); }
process.env.DATABASE_URL = URL_;
process.env.JWT_SECRET = 'test-secret-test-secret';
process.env.CORS_ORIGINS = 'http://localhost:5173';
process.env.GAME_TIMEZONE = 'UTC'; // tests build "today" with UTC dates

const { createApp } = await import('../src/app.js');
const { config } = await import('../src/config.js');
const { query, closePool } = await import('../src/db.js');
const { createUser } = await import('../src/services/users.js');
config.minPlausibleMs = 1; // tests answer instantly; the "too fast" test restores the real value

let server, base;
const iso = (offsetMs) => new Date(Date.now() + offsetMs).toISOString();
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const H = 3600000;

async function api(method, path, { token, body } = {}) {
  const res = await fetch(base + path, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, body: json };
}
const questions = (tag = 'Q') => Array.from({ length: 5 }, (_, i) => ({
  text: `${tag} number ${i + 1}: which option is right?`, explanation: `Because ${i + 1}`,
  options: ['Alpha', 'Bravo', 'Charlie', 'Delta'], correctIndex: i % 4,
}));
const challengeBody = (o = {}) => ({
  title: 'Test Challenge', topic: 'Tech', description: 'desc', challengeDate: day(0),
  startsAt: iso(-H), closesAt: iso(H), timeLimitSeconds: 300, maxAttempts: 1, questions: questions(), ...o,
});

let adminToken;
/** a live window that starts right after the last closed challenge, so windows never overlap */
async function nextWindow(hours = 2) {
  const { rows } = await query(`SELECT max(closes_at) AS m FROM gc_challenges WHERE status = 'published' AND closes_at <= clock_timestamp()`);
  const start = rows[0].m ? new Date(rows[0].m.getTime() + 1) : new Date(Date.now() - H);
  return { startsAt: start.toISOString(), closesAt: new Date(Date.now() + hours * H).toISOString() };
}
async function member(name) {
  const r = await api('POST', '/api/auth/register', { body: { email: `${name.toLowerCase()}@example.com`, displayName: name, password: 'password123' } });
  assert.equal(r.status, 201);
  return r.body.token;
}
/** play a full run: wrongAt = indexes answered wrongly */
async function play(token, challengeId, key, { wrongAt = [] } = {}) {
  const s = await api('POST', `/api/game/challenges/${challengeId}/attempts`, { token });
  assert.equal(s.status, 201, JSON.stringify(s.body));
  let step = s.body;
  for (let i = 0; i < 5; i++) {
    const q = step.question;
    const right = q.options.find((o) => o.text === key[i].options[key[i].correctIndex]);
    const pick = wrongAt.includes(i) ? q.options.find((o) => o.id !== right.id) : right;
    const r = await api('POST', `/api/game/attempts/${step.attempt.id}/answers`, { token, body: { questionId: q.id, optionId: pick.id } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    step = r.body;
  }
  assert.equal(step.done, true);
  return step;
}

before(async () => {
  await query('DROP VIEW IF EXISTS gc_leaderboard');
  for (const t of ['gc_attempt_answers', 'gc_attempts', 'gc_options', 'gc_questions', 'gc_audit_log', 'gc_challenges', 'gc_users']) await query(`DROP TABLE IF EXISTS ${t} CASCADE`);
  await query('DROP FUNCTION IF EXISTS gc_challenges_publish_guard() CASCADE');
  for (const f of ['schema.sql', 'triggers.sql']) {
    await query(readFileSync(fileURLToPath(new URL(`../database/${f}`, import.meta.url)), 'utf8')); // whole script, one batch
  }
  await createUser({ email: 'admin@example.com', displayName: 'Admin', password: 'adminpass123', role: 'admin' });
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  adminToken = (await api('POST', '/api/auth/login', { body: { email: 'admin@example.com', password: 'adminpass123' } })).body.token;
});
after(async () => { server?.close(); await closePool(); });

test('a clean database is genuinely empty: no challenge, leaderboard or history', async () => {
  for (const t of ['gc_challenges', 'gc_questions', 'gc_options', 'gc_attempts', 'gc_attempt_answers']) {
    assert.equal((await query(`SELECT count(*) AS n FROM ${t}`)).rows[0].n, 0, t);
  }
  const o = (await api('GET', '/api/game/overview')).body;
  assert.equal(o.today.state, 'none');
  assert.equal(o.today.challenge, null);
  assert.equal(o.today.upcoming, null);
  assert.equal(o.leaderboard, null);
  assert.deepEqual(o.history, []);
  assert.deepEqual((await api('GET', '/api/game/challenges')).body.challenges, []);
});

test('game of the day: upcoming -> live -> completed stays visible all day', async () => {
  const key = questions('Day');
  const c = await api('POST', '/api/admin/challenges', { token: adminToken, body: challengeBody({ title: 'Day Game', challengeDate: day(0), startsAt: iso(H), closesAt: iso(3 * H), questions: key }) });
  assert.equal(c.status, 201, JSON.stringify(c.body));
  const id = c.body.id;
  // a draft is invisible: still the genuine empty state
  assert.equal((await api('GET', '/api/game/today')).body.state, 'none');
  assert.equal((await api('POST', `/api/admin/challenges/${id}/publish`, { token: adminToken })).status, 200);

  // UPCOMING: published for today, not started yet -> preview, no questions, can't play
  let t = (await api('GET', '/api/game/today')).body;
  assert.equal(t.state, 'upcoming');
  assert.equal(t.challenge.title, 'Day Game');
  assert.equal(t.challenge.questionCount, 5);
  assert.equal(t.attempt.canPlay, false);
  assert.equal(JSON.stringify(t).includes('Alpha'), false);
  const early = await member('Gwen');
  assert.equal((await api('POST', `/api/game/challenges/${id}/attempts`, { token: early })).status, 409);
  assert.equal((await api('GET', '/api/game/overview')).body.leaderboard, null);

  // LIVE
  await query(`UPDATE gc_challenges SET starts_at = clock_timestamp() - interval '1 minute' WHERE id = $1`, [id]);
  t = (await api('GET', '/api/game/today', { token: early })).body;
  assert.equal(t.state, 'live');
  assert.equal(t.attempt.canPlay, true);
  const fast = await member('Hana');
  await play(early, id, key);
  await play(fast, id, key, { wrongAt: [1] });

  // COMPLETED: closed today -> still shown, with real results
  assert.equal((await api('POST', `/api/admin/challenges/${id}/close`, { token: adminToken })).status, 200);
  t = (await api('GET', '/api/game/today', { token: early })).body;
  assert.equal(t.state, 'completed');
  assert.equal(t.challenge.title, 'Day Game');
  assert.equal(t.attempt.canPlay, false);
  assert.equal(t.summary.finalized, true);
  assert.equal(t.summary.participantCount, 2);
  assert.equal(t.summary.qualifiedCount, 1);
  assert.equal(t.summary.winner.name, 'Gwen');
  assert.ok(t.summary.fastestMs > 0);
  const o = (await api('GET', '/api/game/overview', { token: early })).body;
  assert.equal(o.leaderboard.preview[0].name, 'Gwen');
  assert.equal(o.leaderboard.qualifiedCount, 1);
  assert.equal(o.history.length, 0); // not duplicated under "previous" on the same day
  // the completed game can't be started again
  assert.equal((await api('POST', `/api/game/challenges/${id}/attempts`, { token: fast })).status, 409);
  // anonymous visitors see the same completed state
  assert.equal((await api('GET', '/api/game/today')).body.state, 'completed');
  // an attempt that started before the close and is still inside its allowance means "not final yet"
  const late = await member('Ivy');
  await query(`UPDATE gc_challenges SET closes_at = clock_timestamp() + interval '1 hour' WHERE id = $1`, [id]);
  await api('POST', `/api/game/challenges/${id}/attempts`, { token: late });
  await query(`UPDATE gc_challenges SET closes_at = clock_timestamp() - interval '1 second' WHERE id = $1`, [id]);
  assert.equal((await api('GET', '/api/game/today')).body.summary.finalized, false);

  // NEW DAY: nothing dated today -> genuine empty state; the game moves to previous challenges
  await query(`UPDATE gc_challenges SET challenge_date = $2, starts_at = starts_at - interval '3 days', closes_at = closes_at - interval '3 days' WHERE id = $1`, [id, day(-3)]);
  assert.equal((await api('GET', '/api/game/today')).body.state, 'none');
  assert.equal((await api('GET', '/api/game/history')).body.history.length, 1);
  await query('DELETE FROM gc_challenges');
});

test('access control: anonymous and member cannot use admin or play endpoints', async () => {
  assert.equal((await api('GET', '/api/admin/challenges')).status, 401);
  const m = await member('Mia');
  assert.equal((await api('GET', '/api/admin/challenges', { token: m })).status, 403);
  assert.equal((await api('POST', '/api/admin/challenges', { token: m, body: challengeBody() })).status, 403);
  assert.equal((await api('POST', '/api/game/challenges/00000000-0000-4000-8000-000000000000/attempts')).status, 401);
  assert.equal((await api('GET', '/api/admin/challenges', { token: 'garbage.token.value' })).status, 401);
});

test('draft is not playable or visible; incomplete draft cannot be published', async () => {
  const draft = await api('POST', '/api/admin/challenges', { token: adminToken, body: challengeBody({ title: 'Draft only', challengeDate: day(10), questions: questions().slice(0, 2) }) });
  assert.equal(draft.status, 201);
  assert.equal(draft.body.status, 'draft');
  const id = draft.body.id;
  assert.equal((await api('GET', '/api/game/today')).body.state, 'none');
  assert.deepEqual((await api('GET', '/api/game/challenges')).body.challenges, []);
  assert.equal((await api('GET', `/api/game/challenges/${id}/leaderboard`)).status, 404);
  const m = await member('Dana');
  assert.equal((await api('POST', `/api/game/challenges/${id}/attempts`, { token: m })).status, 404);
  const pub = await api('POST', `/api/admin/challenges/${id}/publish`, { token: adminToken });
  assert.equal(pub.status, 400); // only 2 of 5 questions
  assert.equal((await api('DELETE', `/api/admin/challenges/${id}`, { token: adminToken })).status, 200);
});

test('scheduled challenge is hidden until it starts; shows as "upcoming" only', async () => {
  const c = await api('POST', '/api/admin/challenges', { token: adminToken, body: challengeBody({ title: 'Future one', challengeDate: day(3), startsAt: iso(48 * H), closesAt: iso(72 * H) }) });
  const pub = await api('POST', `/api/admin/challenges/${c.body.id}/publish`, { token: adminToken });
  assert.equal(pub.status, 200);
  assert.equal(pub.body.lifecycle, 'scheduled');
  const t = (await api('GET', '/api/game/today')).body;
  assert.equal(t.state, 'none');
  assert.equal(t.upcoming.title, 'Future one');
  const m = await member('Ella');
  assert.equal((await api('POST', `/api/game/challenges/${c.body.id}/attempts`, { token: m })).status, 409); // not open yet
  await api('POST', `/api/admin/challenges/${c.body.id}/unpublish`, { token: adminToken });
  await api('DELETE', `/api/admin/challenges/${c.body.id}`, { token: adminToken });
});

test('full lifecycle: publish, play, record, rank, lock, close, history', async () => {
  const created = await api('POST', '/api/admin/challenges', { token: adminToken, body: challengeBody({ title: 'Live Now' }) });
  const id = created.body.id;
  assert.equal((await api('POST', `/api/admin/challenges/${id}/publish`, { token: adminToken })).status, 200);

  const today = (await api('GET', '/api/game/today')).body;
  assert.equal(today.state, 'live');
  assert.equal(today.challenge.id, id);
  assert.equal(JSON.stringify(today).includes('correct'), false);

  // overlapping schedule and duplicate date are rejected
  const clash = await api('POST', '/api/admin/challenges', { token: adminToken, body: challengeBody({ title: 'Overlap', challengeDate: day(1), startsAt: iso(-30 * 60000), closesAt: iso(2 * H) }) });
  assert.equal((await api('POST', `/api/admin/challenges/${clash.body.id}/publish`, { token: adminToken })).status, 409);
  assert.equal((await api('POST', '/api/admin/challenges', { token: adminToken, body: challengeBody({ title: 'Same day', challengeDate: day(0) }) })).status, 409);

  const key = (await api('GET', `/api/admin/challenges/${id}`, { token: adminToken })).body.questions;
  const fast = await member('Fast');
  const slow = await member('Slow');
  const wrong = await member('Wrong');

  const s = await api('POST', `/api/game/challenges/${id}/attempts`, { token: fast });
  assert.equal(JSON.stringify(s.body).includes('correct'), false, 'question payload must not reveal answers');
  assert.equal(s.body.question.options.length, 4);
  // resume returns the same attempt and the same clock
  const again = await api('POST', `/api/game/challenges/${id}/attempts`, { token: fast });
  assert.equal(again.body.attempt.id, s.body.attempt.id);
  assert.equal(again.body.attempt.startedAt, s.body.attempt.startedAt);
  // out-of-order and bogus answers are rejected
  assert.equal((await api('POST', `/api/game/attempts/${s.body.attempt.id}/answers`, { token: fast, body: { questionId: '00000000-0000-4000-8000-000000000000', optionId: s.body.question.options[0].id } })).status, 409);
  assert.equal((await api('POST', `/api/game/attempts/${s.body.attempt.id}/answers`, { token: fast, body: { questionId: s.body.question.id, optionId: '00000000-0000-4000-8000-000000000000' } })).status, 409);
  // another member cannot answer for this attempt
  assert.equal((await api('POST', `/api/game/attempts/${s.body.attempt.id}/answers`, { token: slow, body: { questionId: s.body.question.id, optionId: s.body.question.options[0].id } })).status, 404);
  // finish the opened attempt
  let step = s.body;
  for (let i = 0; i < 5; i++) {
    const q = step.question;
    const right = q.options.find((o) => o.text === key[i].options[key[i].correctIndex]);
    step = (await api('POST', `/api/game/attempts/${step.attempt.id}/answers`, { token: fast, body: { questionId: q.id, optionId: right.id } })).body;
  }
  assert.equal(step.done, true);
  assert.equal(step.attempt.score, 5);
  assert.equal(step.attempt.qualified, true);

  const slowStep = await play(slow, id, key);
  await play(wrong, id, key, { wrongAt: [2] });
  // whoever has the shorter server-measured duration must lead
  const fastFirst = step.attempt.durationMs <= slowStep.attempt.durationMs;
  const [topName, topToken, secondName] = fastFirst ? ['Fast', fast, 'Slow'] : ['Slow', slow, 'Fast'];

  // one attempt only
  const retry = await api('POST', `/api/game/challenges/${id}/attempts`, { token: fast });
  assert.equal(retry.status, 409);
  assert.equal(retry.body.error.code, 'ALREADY_PLAYED');
  // finished attempt cannot take more answers (no re-submission)
  assert.equal((await api('POST', `/api/game/attempts/${step.attempt.id}/answers`, { token: fast, body: { questionId: key.length ? s.body.question.id : null, optionId: s.body.question.options[0].id } })).status, 409);

  // recorded in the database
  const rows = (await query(`SELECT status, score, qualified, duration_ms FROM gc_attempts WHERE challenge_id = $1 ORDER BY started_at`, [id])).rows;
  assert.equal(rows.length, 3);
  assert.equal((await query(`SELECT count(*) AS n FROM gc_attempt_answers`)).rows[0].n, 15);
  assert.deepEqual(rows.map((r) => [r.score, r.qualified]), [[5, true], [5, true], [4, false]]);

  // leaderboard: perfect scores ranked by time then submission; wrong answers never ranked
  const lb = (await api('GET', `/api/game/challenges/${id}/leaderboard`, { token: slow })).body;
  assert.deepEqual(lb.ranked.map((e) => e.name), [topName, secondName]);
  assert.ok(lb.ranked[0].durationMs <= lb.ranked[1].durationMs);
  assert.deepEqual(lb.ranked.map((e) => e.rank), [1, 2]);
  assert.deepEqual(lb.unranked.map((e) => [e.name, e.score]), [['Wrong', 4]]);
  assert.equal(lb.you.name, 'Slow');
  assert.equal(lb.you.isYou, true);

  // results: correct answer to a missed question is withheld while the challenge is open
  const res = (await api('GET', `/api/game/challenges/${id}/result`, { token: wrong })).body.result;
  assert.equal(res.qualified, false);
  assert.equal(res.reason, 'not_perfect');
  assert.equal(res.breakdown[2].correct, false);
  assert.equal(res.breakdown[2].correctIndex, null);
  const mine = (await api('GET', `/api/game/challenges/${id}/result`, { token: topToken })).body.result;
  assert.equal(mine.rank, 1);
  assert.ok(mine.breakdown.every((b) => b.correct && b.explanation));

  // locked: no edits or unpublish once players have started
  assert.equal((await api('PUT', `/api/admin/challenges/${id}`, { token: adminToken, body: challengeBody() })).status, 409);
  assert.equal((await api('POST', `/api/admin/challenges/${id}/unpublish`, { token: adminToken })).status, 409);
  assert.equal((await api('DELETE', `/api/admin/challenges/${id}`, { token: adminToken })).status, 409);

  // not history yet (still live); then close it
  assert.deepEqual((await api('GET', '/api/game/history')).body.history, []);
  assert.equal((await api('POST', `/api/admin/challenges/${id}/close`, { token: adminToken })).status, 200);
  // closed today -> stays as today's completed game (not empty, not yet "previous")
  const doneToday = (await api('GET', '/api/game/today', { token: topToken })).body;
  assert.equal(doneToday.state, 'completed');
  assert.equal(doneToday.challenge.title, 'Live Now');
  assert.equal((await api('GET', '/api/game/overview', { token: topToken })).body.history.length, 0); // not duplicated under "previous"
  // once the day has passed it becomes a previous challenge and today is empty again
  await query(`UPDATE gc_challenges SET challenge_date = $2, starts_at = starts_at - interval '3 days', closes_at = closes_at - interval '3 days' WHERE id = $1`, [id, day(-3)]);
  assert.equal((await api('GET', '/api/game/today')).body.state, 'none');
  const hist = (await api('GET', '/api/game/history', { token: topToken })).body.history;
  assert.equal(hist.length, 1);
  assert.equal(hist[0].challenge.title, 'Live Now');
  assert.equal(hist[0].winner.name, topName);
  assert.equal(hist[0].participantCount, 3);
  assert.equal(hist[0].mine.rank, 1);
  // after close, the missed answer is revealed
  const after = (await api('GET', `/api/game/challenges/${id}/result`, { token: wrong })).body.result;
  assert.notEqual(after.breakdown[2].correctIndex, null);
  // admin sees real results
  const ar = (await api('GET', `/api/admin/challenges/${id}/results`, { token: adminToken })).body;
  assert.equal(ar.totals.participants, 3);
  assert.equal(ar.totals.qualified, 2);
  assert.equal(ar.perQuestion[2].correct, 2);
  assert.ok((await api('GET', '/api/admin/audit', { token: adminToken })).body.entries.length >= 3);
});

test('attempt past the time limit is expired, unranked, and uses the attempt', async () => {
  const c = await api('POST', '/api/admin/challenges', { token: adminToken, body: challengeBody({ title: 'Timed', challengeDate: day(5), ...(await nextWindow(1)), timeLimitSeconds: 30 }) });
  await api('POST', `/api/admin/challenges/${c.body.id}/publish`, { token: adminToken });
  const m = await member('Late');
  const s = await api('POST', `/api/game/challenges/${c.body.id}/attempts`, { token: m });
  await query(`UPDATE gc_attempts SET started_at = clock_timestamp() - interval '10 minutes' WHERE id = $1`, [s.body.attempt.id]);
  const r = await api('POST', `/api/game/attempts/${s.body.attempt.id}/answers`, { token: m, body: { questionId: s.body.question.id, optionId: s.body.question.options[0].id } });
  assert.equal(r.status, 409);
  assert.equal(r.body.error.code, 'TIMED_OUT');
  assert.equal((await api('POST', `/api/game/challenges/${c.body.id}/attempts`, { token: m })).body.error.code, 'ALREADY_PLAYED');
  const res = (await api('GET', `/api/game/challenges/${c.body.id}/result`, { token: m })).body.result;
  assert.equal(res.reason, 'timed_out');
  assert.equal(res.rank, null);
  const lb = (await api('GET', `/api/game/challenges/${c.body.id}/leaderboard`)).body;
  assert.equal(lb.ranked.length, 0);
  assert.equal(lb.unranked[0].status, 'expired');
});

test('implausibly fast completions are invalid and never ranked', async () => {
  const live = (await api('GET', '/api/game/today')).body.challenge; // end the previous test's live challenge first
  if (live) await api('POST', `/api/admin/challenges/${live.id}/close`, { token: adminToken });
  const c = await api('POST', '/api/admin/challenges', { token: adminToken, body: challengeBody({ title: 'Bot check', challengeDate: day(2), ...(await nextWindow()) }) });
  assert.equal((await api('POST', `/api/admin/challenges/${c.body.id}/publish`, { token: adminToken })).status, 200);
  const key = (await api('GET', `/api/admin/challenges/${c.body.id}`, { token: adminToken })).body.questions;
  const m = await member('Robot');
  config.minPlausibleMs = 60_000; // anything under a minute counts as implausible for this test
  try {
    const step = await play(m, c.body.id, key);
    assert.equal(step.attempt.status, 'invalid');
    assert.equal(step.attempt.qualified, false);
  } finally { config.minPlausibleMs = 1; }
  assert.equal((await api('GET', `/api/game/challenges/${c.body.id}/leaderboard`)).body.ranked.length, 0);
});

test('multi-attempt challenges: best valid attempt counts, limit enforced', async () => {
  const live = (await api('GET', '/api/game/today')).body.challenge;
  if (live) await api('POST', `/api/admin/challenges/${live.id}/close`, { token: adminToken });
  const c = await api('POST', '/api/admin/challenges', { token: adminToken, body: challengeBody({ title: 'Two tries', challengeDate: day(4), ...(await nextWindow()), maxAttempts: 2 }) });
  assert.equal((await api('POST', `/api/admin/challenges/${c.body.id}/publish`, { token: adminToken })).status, 200);
  const key = (await api('GET', `/api/admin/challenges/${c.body.id}`, { token: adminToken })).body.questions;
  const m = await member('Retry');
  await play(m, c.body.id, key, { wrongAt: [0] });
  const status = (await api('GET', '/api/game/today', { token: m })).body.attempt;
  assert.equal(status.state, 'can_retry');
  assert.equal(status.canPlay, true);
  await play(m, c.body.id, key);
  assert.equal((await api('POST', `/api/game/challenges/${c.body.id}/attempts`, { token: m })).body.error.code, 'ALREADY_PLAYED');
  const lb = (await api('GET', `/api/game/challenges/${c.body.id}/leaderboard`)).body;
  assert.equal(lb.ranked.length, 1);
  assert.equal(lb.unranked.length, 0); // their perfect attempt supersedes the earlier miss
});

test('concurrency: parallel starts make one attempt; parallel creates for one date make one challenge', async () => {
  const live = (await api('GET', '/api/game/today')).body.challenge;
  if (live) await api('POST', `/api/admin/challenges/${live.id}/close`, { token: adminToken });
  const body = challengeBody({ title: 'Race check', challengeDate: day(20), ...(await nextWindow()) });
  const created = await Promise.all(Array.from({ length: 4 }, () => api('POST', '/api/admin/challenges', { token: adminToken, body })));
  assert.deepEqual(created.map((r) => r.status).sort(), [201, 409, 409, 409]);
  const c = created.find((r) => r.status === 201).body;
  assert.equal((await api('POST', `/api/admin/challenges/${c.id}/publish`, { token: adminToken })).status, 200);
  const m = await member('Racer');
  const starts = await Promise.all(Array.from({ length: 6 }, () => api('POST', `/api/game/challenges/${c.id}/attempts`, { token: m })));
  assert.ok(starts.every((r) => r.status === 201), JSON.stringify(starts.map((r) => r.status)));
  assert.equal(new Set(starts.map((r) => r.body.attempt.id)).size, 1);
  assert.equal((await query('SELECT count(*) AS n FROM gc_attempts WHERE challenge_id = $1', [c.id])).rows[0].n, 1);
});

test('database enforces integrity independently of the API', async () => {
  const cid = randomUUID();
  // can't publish an incomplete challenge directly in SQL (optional trigger, installed by the tests)
  await query(`INSERT INTO gc_challenges (id, title, challenge_date, starts_at, closes_at) VALUES ($1, 'Raw', '2030-01-01', clock_timestamp(), clock_timestamp() + interval '1 hour')`, [cid]);
  await assert.rejects(query(`UPDATE gc_challenges SET status = 'published', published_at = clock_timestamp() WHERE id = $1`, [cid]), /exactly 5 questions/);
  // only one correct option per question
  const qid = randomUUID();
  await query(`INSERT INTO gc_questions (id, challenge_id, position, text) VALUES ($1, $2, 1, 'A valid question text')`, [qid, cid]);
  await query(`INSERT INTO gc_options (id, question_id, position, text, is_correct) VALUES ($1, $2, 1, 'a', true)`, [randomUUID(), qid]);
  await assert.rejects(query(`INSERT INTO gc_options (id, question_id, position, text, is_correct) VALUES ($1, $2, 2, 'b', true)`, [randomUUID(), qid]), /gc_options_one_correct_uq/);
  await query(`INSERT INTO gc_options (id, question_id, position, text, is_correct) VALUES ($1, $2, 2, 'b', false)`, [randomUUID(), qid]);
  // check constraints are enforced (title too short, window reversed)
  await assert.rejects(query(`INSERT INTO gc_challenges (id, title, challenge_date, starts_at, closes_at) VALUES ($1, 'ab', '2030-01-02', clock_timestamp(), clock_timestamp() + interval '1 hour')`, [randomUUID()]), /gc_challenges_title_chk/);
  await assert.rejects(query(`INSERT INTO gc_challenges (id, title, challenge_date, starts_at, closes_at) VALUES ($1, 'Reversed', '2030-01-03', clock_timestamp(), clock_timestamp() - interval '1 hour')`, [randomUUID()]), /gc_challenges_window_chk/);
  await query('DELETE FROM gc_challenges WHERE id = $1', [cid]);
  assert.equal((await query('SELECT count(*) AS n FROM gc_questions WHERE id = $1', [qid])).rows[0].n, 0); // cascade
});

test('admin registration: closed by default, needs the invite code, assigns the admin role server-side', async () => {
  const body = { email: 'newadmin@example.com', displayName: 'New Admin', password: 'password123' };
  const saved = config.adminRegistrationToken;
  try {
    // 1. no ADMIN_REGISTRATION_TOKEN configured: the endpoint behaves as if it does not exist
    config.adminRegistrationToken = '';
    assert.equal((await api('POST', '/api/auth/admin/register', { body: { ...body, inviteCode: 'anything' } })).status, 404);

    config.adminRegistrationToken = 'test-invite-code-0123456789abcdef';
    // 2. missing / wrong code is rejected and creates nothing
    assert.equal((await api('POST', '/api/auth/admin/register', { body })).status, 403);
    assert.equal((await api('POST', '/api/auth/admin/register', { body: { ...body, inviteCode: 'wrong-code' } })).status, 403);
    assert.equal((await query(`SELECT count(*) AS n FROM gc_users WHERE email = $1`, [body.email])).rows[0].n, 0);

    // 3. correct code: account is an admin in the database, in the response and for the admin API
    const ok = await api('POST', '/api/auth/admin/register', { body: { ...body, inviteCode: config.adminRegistrationToken } });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.user.role, 'admin');
    assert.equal((await query(`SELECT role FROM gc_users WHERE email = $1`, [body.email])).rows[0].role, 'admin');
    assert.equal((await api('GET', '/api/admin/challenges', { token: ok.body.token })).status, 200);
    assert.equal((await api('GET', '/api/auth/me', { token: ok.body.token })).body.user.role, 'admin');
    assert.equal((await query(`SELECT count(*) AS n FROM gc_audit_log WHERE action = 'admin.register'`)).rows[0].n, 1);

    // 4. an existing member can never be upgraded through the admin sign-up
    await member('Plainjane');
    const up = await api('POST', '/api/auth/admin/register', { body: { email: 'plainjane@example.com', displayName: 'Plainjane2', password: 'password123', inviteCode: config.adminRegistrationToken } });
    assert.equal(up.status, 409);
    assert.equal((await query(`SELECT role FROM gc_users WHERE email = 'plainjane@example.com'`)).rows[0].role, 'member');
  } finally { config.adminRegistrationToken = saved; }
});

test('public registration can never create an admin, even if a role is sent', async () => {
  const r = await api('POST', '/api/auth/register', { body: { email: 'sneaky@example.com', displayName: 'Sneaky', password: 'password123', role: 'admin', inviteCode: 'x' } });
  assert.equal(r.status, 201);
  assert.equal(r.body.user.role, 'member');
  assert.equal((await query(`SELECT role FROM gc_users WHERE email = 'sneaky@example.com'`)).rows[0].role, 'member');
});

test('admin sign-in rejects members like a wrong password; members get 401/403 on every admin API', async () => {
  const memberLogin = await api('POST', '/api/auth/admin/login', { body: { email: 'sneaky@example.com', password: 'password123' } });
  assert.equal(memberLogin.status, 401);
  assert.equal(memberLogin.body.token, undefined);
  const adminLogin = await api('POST', '/api/auth/admin/login', { body: { email: 'admin@example.com', password: 'adminpass123' } });
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.body.user.role, 'admin');

  const memberToken = (await api('POST', '/api/auth/login', { body: { email: 'sneaky@example.com', password: 'password123' } })).body.token;
  const id = randomUUID();
  for (const [m, p] of [['GET', '/api/admin/challenges'], ['POST', '/api/admin/challenges'], ['GET', `/api/admin/challenges/${id}`], ['PUT', `/api/admin/challenges/${id}`],
    ['DELETE', `/api/admin/challenges/${id}`], ['POST', `/api/admin/challenges/${id}/publish`], ['GET', `/api/admin/challenges/${id}/results`], ['GET', '/api/admin/audit']]) {
    assert.equal((await api(m, p)).status, 401, `${m} ${p} signed out`);
    assert.equal((await api(m, p, { token: memberToken, body: m === 'GET' || m === 'DELETE' ? undefined : {} })).status, 403, `${m} ${p} as member`);
  }
});
