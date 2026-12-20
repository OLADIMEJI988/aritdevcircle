// Integration tests against a REAL PostgreSQL database.
//   TEST_DATABASE_URL=postgresql://user:pass@localhost:5432/scratch_db npm test
// The Game Centre tables in the target database are dropped and rebuilt from database/schema.sql
// (+ triggers.sql), so point it at a scratch DB (never your real one).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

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
  for (const t of ['gc_question_imports', 'gc_attempt_answers', 'gc_attempts', 'gc_options', 'gc_questions', 'gc_audit_log', 'gc_challenges', 'gc_users']) await query(`DROP TABLE IF EXISTS ${t} CASCADE`);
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

/* =============================================================================
 * Bulk question import
 * ========================================================================== */
config.import.parsePerMinute = 10_000; config.import.commitPerMinute = 10_000; // the rate limit has its own test below
const FX = (n) => readFileSync(fileURLToPath(new URL(`./fixtures/${n}`, import.meta.url)));
const importQs = (n, tag = 'Imp') => Array.from({ length: n }, (_, i) => ({
  text: `${tag} question number ${i + 1}: pick the right one?`,
  options: ['Alpha', 'Bravo', 'Charlie', 'Delta'], correctIndex: i % 4,
  explanation: i % 2 === 0 ? `Because ${tag} ${i + 1}.` : '',
}));
const importBody = (n, o = {}) => ({
  importId: randomUUID(), fileName: 'bulk.docx', questions: importQs(n, o.tag),
  schedule: { startDate: '2040-03-01', titlePrefix: 'Bulk Quiz', topic: 'Imported', description: 'From a document', opensAt: '09:00', closesAt: '21:00', timeLimitSeconds: 300, maxAttempts: 1, ...o.schedule },
  ...o.extra,
});
const rawUpload = async (name, buf, { token = adminToken, type = 'application/octet-stream' } = {}) => {
  const res = await fetch(`${base}/api/admin/imports/parse?name=${encodeURIComponent(name)}`, {
    method: 'POST', headers: { 'Content-Type': type, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: buf,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};
const countAll = async () => Object.fromEntries(await Promise.all(['gc_challenges', 'gc_questions', 'gc_options', 'gc_question_imports'].map(async (t) => [t, (await query(`SELECT count(*) AS n FROM ${t}`)).rows[0].n])));

test('import: only administrators may use any import endpoint', async () => {
  const m = await member('ImportMember');
  for (const [method, path] of [['GET', '/api/admin/imports/config'], ['POST', '/api/admin/imports/plan'], ['POST', '/api/admin/imports/commit']]) {
    assert.equal((await api(method, path, { body: method === 'POST' ? importBody(5) : undefined })).status, 401, `${path} anonymous`);
    assert.equal((await api(method, path, { token: m, body: method === 'POST' ? importBody(5) : undefined })).status, 403, `${path} member`);
  }
  const before = await countAll();
  assert.equal((await rawUpload('a.csv', FX('questions.csv'), { token: null })).status, 401);
  assert.equal((await rawUpload('a.csv', FX('questions.csv'), { token: m })).status, 403);
  assert.equal((await api('POST', '/api/admin/imports/commit', { token: m, body: importBody(5) })).status, 403);
  assert.deepEqual(await countAll(), before); // nothing was created
});

test('import: upload over HTTP for CSV, DOCX and PDF; bad uploads get clear errors', async () => {
  for (const [name, fmt] of [['typed.docx', 'docx'], ['autonumbered.docx', 'docx'], ['typed.pdf', 'pdf'], ['questions.csv', 'csv']]) {
    const r = await rawUpload(name, FX(name));
    assert.equal(r.status, 200, `${name}: ${JSON.stringify(r.body)}`);
    assert.equal(r.body.format, fmt);
    assert.ok(r.body.questions.length >= 5);
    assert.equal(r.body.questions[0].text, 'What is the capital of Nigeria?');
    assert.equal(r.body.questions[0].correctIndex, 1);
    assert.equal(r.body.questions[0].explanation, 'Abuja is the capital city of Nigeria.');
    assert.equal(r.body.questions[1].explanation, '');
  }
  const csv = await rawUpload('questions.csv', FX('questions.csv'));
  assert.equal(csv.body.questions[4].correctIndex, null);                 // missing answer is flagged, never guessed
  assert.ok(csv.body.questions[4].flags.some((f) => f.code === 'NO_ANSWER'));
  assert.equal((await rawUpload('x.exe', Buffer.from('MZ junk'))).status, 415);
  assert.equal((await rawUpload('x.pdf', FX('typed.docx'))).status, 415);  // extension is not trusted
  assert.equal((await rawUpload('scan.pdf', FX('scanned.pdf'))).body.error.code, 'SCANNED_PDF');
  assert.equal((await rawUpload('empty.txt', Buffer.alloc(0))).status, 400);
  assert.equal((await rawUpload('none.txt', Buffer.from('nothing to see here'))).body.error.code, 'NO_QUESTIONS_FOUND');
  const huge = await rawUpload('huge.txt', Buffer.alloc(config.import.maxFileBytes + 1024, 0x61));
  assert.equal(huge.status, 413);
});

test('import: the config endpoint describes limits and the daily maximum', async () => {
  const c = (await api('GET', '/api/admin/imports/config', { token: adminToken })).body;
  assert.equal(c.perDay, 5);
  assert.equal(c.limits.explanation, 240);
  assert.deepEqual(c.formats.map((f) => f.kind).sort(), ['csv', 'docx', 'pdf', 'text']);
});

test('import: 20 approved questions become 4 consecutive draft days of 5, in document order', async () => {
  const body = importBody(20, { tag: 'Twenty', schedule: { startDate: '2040-03-01' } });
  const before = await countAll();
  const res = await api('POST', '/api/admin/imports/commit', { token: adminToken, body });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.alreadyImported, false);
  assert.deepEqual(res.body.days.map((d) => d.questionCount), [5, 5, 5, 5]);
  assert.deepEqual(res.body.days.map((d) => d.challengeDate), ['2040-03-01', '2040-03-02', '2040-03-03', '2040-03-04']);
  assert.equal(res.body.incompleteDays, 0);
  const after = await countAll();
  assert.equal(after.gc_challenges - before.gc_challenges, 4);
  assert.equal(after.gc_questions - before.gc_questions, 20);
  assert.equal(after.gc_options - before.gc_options, 80);
  assert.equal(after.gc_question_imports - before.gc_question_imports, 1);

  // every day is a DRAFT (never auto-published), uses the existing tables and keeps order, answers and explanations
  const rows = (await query(`SELECT c.id, c.title, c.status, c.question_count, c.topic, c.max_attempts, c.time_limit_seconds, c.starts_at, c.closes_at, c.created_by FROM gc_challenges c WHERE c.title LIKE 'Bulk Quiz%' AND c.challenge_date BETWEEN '2040-03-01' AND '2040-03-04' ORDER BY c.challenge_date`)).rows;
  assert.equal(rows.length, 4);
  assert.ok(rows.every((r) => r.status === 'draft' && r.question_count === 5 && r.topic === 'Imported' && r.max_attempts === 1 && r.time_limit_seconds === 300));
  assert.deepEqual(rows.map((r) => r.title), ['Bulk Quiz – Day 1', 'Bulk Quiz – Day 2', 'Bulk Quiz – Day 3', 'Bulk Quiz – Day 4']);
  assert.equal(rows[0].starts_at.toISOString(), '2040-03-01T09:00:00.000Z');
  assert.equal(rows[0].closes_at.toISOString(), '2040-03-01T21:00:00.000Z');
  assert.ok(rows.every((r) => r.created_by));
  for (let d = 0; d < 4; d++) {
    const got = (await api('GET', `/api/admin/challenges/${rows[d].id}`, { token: adminToken })).body;
    assert.equal(got.status, 'draft');
    assert.equal(got.questions.length, 5);
    got.questions.forEach((q, k) => {
      const src = body.questions[d * 5 + k];
      assert.equal(q.text, src.text);
      assert.deepEqual(q.options, src.options);
      assert.equal(q.correctIndex, src.correctIndex);
      assert.equal(q.explanation, src.explanation); // '' stays '' (nothing invented)
    });
  }
  // drafts are invisible to players
  assert.equal(JSON.stringify((await api('GET', '/api/game/challenges')).body).includes('Bulk Quiz'), false);
  // audit trail
  assert.ok((await api('GET', '/api/admin/audit', { token: adminToken })).body.entries.some((e) => e.action === 'questions.import' && e.details.questions === 20 && e.details.days === 4));
  await query(`DELETE FROM gc_challenges WHERE challenge_date BETWEEN '2040-03-01' AND '2040-03-04'`);
  await query(`DELETE FROM gc_question_imports`);
});

test('import: 27 questions -> 6 days, last day holds 2 and cannot be published until it has 5', async () => {
  const body = importBody(27, { tag: 'TwentySeven', schedule: { startDate: '2041-05-01' } });
  const res = await api('POST', '/api/admin/imports/commit', { token: adminToken, body });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.deepEqual(res.body.days.map((d) => d.questionCount), [5, 5, 5, 5, 5, 2]);
  assert.deepEqual(res.body.days.map((d) => d.complete), [true, true, true, true, true, false]);
  assert.equal(res.body.incompleteDays, 1);
  const last = res.body.days[5];
  const pub = await api('POST', `/api/admin/challenges/${last.id}/publish`, { token: adminToken });
  assert.equal(pub.status, 400); // the existing "exactly 5 questions" rule is unchanged
  assert.match(pub.body.error.message, /5 questions/);
  // a complete future day publishes normally with the existing publish rules
  assert.equal((await api('POST', `/api/admin/challenges/${res.body.days[0].id}/publish`, { token: adminToken })).status, 200);
  await api('POST', `/api/admin/challenges/${res.body.days[0].id}/unpublish`, { token: adminToken });
  await query(`DELETE FROM gc_challenges WHERE challenge_date >= '2041-05-01' AND challenge_date <= '2041-05-06'`);
  await query(`DELETE FROM gc_question_imports`);
});

test('import: 5, 10, 25 and 1 question(s) give 1, 2, 5 and 1 day(s)', async () => {
  let month = 1;
  for (const [n, days] of [[5, 1], [10, 2], [25, 5], [1, 1]]) {
    const date = `2042-0${month++}-10`;
    const r = await api('POST', '/api/admin/imports/commit', { token: adminToken, body: importBody(n, { schedule: { startDate: date } }) });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.days.length, days, `${n} questions`);
    assert.equal(r.body.days.reduce((a, d) => a + d.questionCount, 0), n);
  }
  await query(`DELETE FROM gc_challenges WHERE challenge_date >= '2042-01-01' AND challenge_date <= '2042-12-31'`);
  await query(`DELETE FROM gc_question_imports`);
});

test('import: plan (dry run) reports days, flags and date conflicts and writes nothing', async () => {
  await api('POST', '/api/admin/challenges', { token: adminToken, body: challengeBody({ title: 'Existing day', challengeDate: '2043-01-03', startsAt: iso(-H), closesAt: iso(H), questions: questions() }) });
  await query(`UPDATE gc_challenges SET challenge_date = '2043-01-03' WHERE title = 'Existing day'`);
  const qs = importQs(12);
  qs[3].correctIndex = null; qs[4].options = ['only one']; qs[5].explanation = 'x'.repeat(241); qs[6].text = 'short';
  const before = await countAll();
  const p = (await api('POST', '/api/admin/imports/plan', { token: adminToken, body: { ...importBody(12), questions: qs, schedule: { ...importBody(1).schedule, startDate: '2043-01-02' } } })).body;
  assert.deepEqual(await countAll(), before);
  assert.deepEqual(p.days.map((d) => d.questionCount), [5, 5, 2]);
  assert.deepEqual(p.conflicts.map((c) => c.date), ['2043-01-03']);
  assert.equal(p.days[1].conflict, 'Existing day');
  assert.equal(p.canCommit, false);
  const err = (i) => p.questions[i].flags.filter((f) => f.severity === 'error').map((f) => f.code);
  assert.deepEqual(err(3), ['NO_ANSWER']);
  assert.deepEqual(err(4), ['FEW_OPTIONS']);
  assert.deepEqual(err(5), ['EXPLANATION_TOO_LONG']);
  assert.deepEqual(err(6), ['TEXT_TOO_SHORT']);
  assert.equal(p.summary.questionsWithErrors, 4);
  assert.deepEqual(p.summary.partialDay, { dayNumber: 3, questionCount: 2, missing: 3 });
  const bad = (await api('POST', '/api/admin/imports/plan', { token: adminToken, body: { ...importBody(5), schedule: { startDate: '2043-13-45', titlePrefix: 'x', opensAt: '22:00', closesAt: '10:00', timeLimitSeconds: 5, maxAttempts: 9 } } })).body;
  assert.deepEqual(bad.scheduleErrors.map((e) => e.field).sort(), ['closesAt', 'maxAttempts', 'startDate', 'timeLimitSeconds', 'titlePrefix']);
  assert.equal(bad.canCommit, false);
  await query(`DELETE FROM gc_challenges WHERE title = 'Existing day'`);
});

test('import: duplicates inside the batch and against existing questions are flagged as warnings', async () => {
  await api('POST', '/api/admin/challenges', { token: adminToken, body: challengeBody({ title: 'Has Q', challengeDate: '2043-02-01', questions: questions('Dupe') }) });
  const qs = importQs(6);
  qs[1] = { ...qs[0] };
  qs[2].text = 'dupe number 1: which option is right?';
  const p = (await api('POST', '/api/admin/imports/plan', { token: adminToken, body: { ...importBody(6), questions: qs, schedule: { ...importBody(1).schedule, startDate: '2043-02-10' } } })).body;
  assert.ok(p.questions[1].flags.some((f) => f.code === 'DUPLICATE_IN_FILE' && f.severity === 'warning'));
  assert.ok(p.questions[2].flags.some((f) => f.code === 'DUPLICATE_IN_DB' && /Has Q/.test(f.message)));
  assert.equal(p.canCommit, true); // warnings do not block
  await query(`DELETE FROM gc_challenges WHERE title = 'Has Q'`);
});

test('import: invalid questions block the import and nothing is created', async () => {
  const qs = importQs(10);
  qs[7].correctIndex = null;
  const before = await countAll();
  const r = await api('POST', '/api/admin/imports/commit', { token: adminToken, body: { ...importBody(10), questions: qs } });
  assert.equal(r.status, 400);
  assert.equal(r.body.error.code, 'QUESTIONS_INVALID');
  assert.deepEqual(await countAll(), before);
  // the server never trusts the client: an out-of-range answer, 6 options, over-long fields are all rejected server-side
  const evil = importQs(5);
  evil[0].correctIndex = 9; evil[1].options = ['a', 'b', 'c', 'd', 'e', 'f']; evil[2].text = 'x'.repeat(301); evil[3].options[0] = 'y'.repeat(121); evil[4].explanation = 'z'.repeat(241);
  const r2 = await api('POST', '/api/admin/imports/commit', { token: adminToken, body: { ...importBody(5), questions: evil } });
  assert.equal(r2.status, 400);
  assert.deepEqual(await countAll(), before);
});

test('import: a date clash on ANY day cancels the whole import (no partial days)', async () => {
  await api('POST', '/api/admin/challenges', { token: adminToken, body: challengeBody({ title: 'Clash day', challengeDate: '2044-04-03' }) });
  const before = await countAll();
  const r = await api('POST', '/api/admin/imports/commit', { token: adminToken, body: importBody(20, { schedule: { startDate: '2044-04-01' } }) }); // days 1,2 free, day 3 clashes
  assert.equal(r.status, 409);
  assert.equal(r.body.error.code, 'DATE_TAKEN');
  assert.match(r.body.error.message, /2044-04-03/);
  assert.deepEqual(await countAll(), before);
  assert.equal((await query(`SELECT count(*) AS n FROM gc_challenges WHERE challenge_date IN ('2044-04-01','2044-04-02')`)).rows[0].n, 0);
  // the pre-existing challenge is untouched
  assert.equal((await query(`SELECT title FROM gc_challenges WHERE challenge_date = '2044-04-03'`)).rows[0].title, 'Clash day');
  await query(`DELETE FROM gc_challenges WHERE title = 'Clash day'`);
});

test('import: a failure half-way through rolls back every day and question', async () => {
  await query(`CREATE OR REPLACE FUNCTION gc_test_boom() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.text LIKE '%EXPLODE%' THEN RAISE EXCEPTION 'simulated database failure' USING ERRCODE = 'XX000'; END IF; RETURN NEW; END $$`);
  await query(`CREATE TRIGGER gc_test_boom_t BEFORE INSERT ON gc_questions FOR EACH ROW EXECUTE FUNCTION gc_test_boom()`);
  try {
    const qs = importQs(15, 'Boom');
    qs[12].text = 'Boom question EXPLODE in the third day?'; // days 1 and 2 are fully written before this fails
    const before = await countAll();
    const r = await api('POST', '/api/admin/imports/commit', { token: adminToken, body: { ...importBody(15), questions: qs, schedule: { ...importBody(1).schedule, startDate: '2045-01-01' } } });
    assert.equal(r.status, 500);
    assert.deepEqual(await countAll(), before);
    assert.equal((await query(`SELECT count(*) AS n FROM gc_challenges WHERE challenge_date >= '2045-01-01' AND challenge_date <= '2045-01-03'`)).rows[0].n, 0);
  } finally {
    await query('DROP TRIGGER gc_test_boom_t ON gc_questions'); await query('DROP FUNCTION gc_test_boom()');
  }
});

test('import: retrying the same request never duplicates days or questions', async () => {
  const body = importBody(10, { schedule: { startDate: '2046-02-01' } });
  const first = await api('POST', '/api/admin/imports/commit', { token: adminToken, body });
  assert.equal(first.status, 201);
  const mid = await countAll();
  const retry = await api('POST', '/api/admin/imports/commit', { token: adminToken, body });
  assert.equal(retry.status, 200);
  assert.equal(retry.body.alreadyImported, true);
  assert.deepEqual(retry.body.days.map((d) => d.id), first.body.days.map((d) => d.id));
  assert.deepEqual(await countAll(), mid);
  // same id, different content: refused rather than silently ignored
  const other = await api('POST', '/api/admin/imports/commit', { token: adminToken, body: { ...body, questions: importQs(10, 'Different') } });
  assert.equal(other.status, 409);
  assert.equal(other.body.error.code, 'IMPORT_ID_REUSED');
  assert.deepEqual(await countAll(), mid);
  await query(`DELETE FROM gc_challenges WHERE challenge_date >= '2046-02-01' AND challenge_date <= '2046-02-02'`);
  await query(`DELETE FROM gc_question_imports`);
});

test('import: concurrent identical requests (double-click / retry storm) create exactly one import', async () => {
  const body = importBody(15, { schedule: { startDate: '2047-03-01' } });
  const before = await countAll();
  const rs = await Promise.all(Array.from({ length: 6 }, () => api('POST', '/api/admin/imports/commit', { token: adminToken, body })));
  assert.deepEqual(rs.map((r) => r.status).sort(), [200, 200, 200, 200, 200, 201]);
  assert.equal(new Set(rs.map((r) => r.body.days.map((d) => d.id).join())).size, 1);
  const after = await countAll();
  assert.equal(after.gc_challenges - before.gc_challenges, 3);
  assert.equal(after.gc_questions - before.gc_questions, 15);
  assert.equal(after.gc_question_imports - before.gc_question_imports, 1);
  // two DIFFERENT imports racing for the same dates: exactly one wins, the other changes nothing
  const a = importBody(10, { tag: 'RaceA', schedule: { startDate: '2047-09-01' } });
  const b = importBody(10, { tag: 'RaceB', schedule: { startDate: '2047-09-02' } }); // overlaps on 09-02
  const mid = await countAll();
  const race = await Promise.all([a, b].map((x) => api('POST', '/api/admin/imports/commit', { token: adminToken, body: x })));
  assert.deepEqual(race.map((r) => r.status).sort(), [201, 409]);
  const end = await countAll();
  assert.equal(end.gc_challenges - mid.gc_challenges, 2);
  assert.equal(end.gc_questions - mid.gc_questions, 10);
  await query(`DELETE FROM gc_challenges WHERE challenge_date >= '2047-03-01' AND challenge_date <= '2047-09-30'`);
  await query(`DELETE FROM gc_question_imports`);
});

test('import: field limits are accepted exactly at the limit and no wording is altered', async () => {
  const q = { text: 'Q'.repeat(300), options: ['o'.repeat(120), 'p'.repeat(120), 'q', 'r', 's'], correctIndex: 4, explanation: 'e'.repeat(240) };
  const body = { ...importBody(1), questions: [q], schedule: { ...importBody(1).schedule, startDate: '2048-01-01' } };
  const r = await api('POST', '/api/admin/imports/commit', { token: adminToken, body });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const got = (await api('GET', `/api/admin/challenges/${r.body.days[0].id}`, { token: adminToken })).body.questions[0];
  assert.equal(got.text, q.text); assert.deepEqual(got.options, q.options); assert.equal(got.correctIndex, 4); assert.equal(got.explanation, q.explanation);
  await query(`DELETE FROM gc_challenges WHERE challenge_date = '2048-01-01'`); await query('DELETE FROM gc_question_imports');
  // special characters survive intact
  const tricky = { text: `What does "<b>bold</b>" & 'quotes' mean in HTML — ñandú ✓ 日本語?`, options: ['<script>alert(1)</script>', "Robert'); DROP TABLE gc_users;--", '日本語', 'a\\b'], correctIndex: 1, explanation: 'Line one — still one line; ünïcode ✓' };
  const r2 = await api('POST', '/api/admin/imports/commit', { token: adminToken, body: { ...importBody(1), questions: [tricky], schedule: { ...importBody(1).schedule, startDate: '2048-01-02' } } });
  assert.equal(r2.status, 201);
  const got2 = (await api('GET', `/api/admin/challenges/${r2.body.days[0].id}`, { token: adminToken })).body.questions[0];
  assert.deepEqual(got2, { text: tricky.text, options: tricky.options, correctIndex: 1, explanation: tricky.explanation });
  assert.equal((await query('SELECT count(*) AS n FROM gc_users')).rows[0].n > 0, true);
  await query(`DELETE FROM gc_challenges WHERE challenge_date = '2048-01-02'`); await query('DELETE FROM gc_question_imports');
});

test('import -> play: imported questions are graded from the stored key and explanations follow the existing reveal rules', async () => {
  const live = (await api('GET', '/api/game/today')).body.challenge;
  if (live) await api('POST', `/api/admin/challenges/${live.id}/close`, { token: adminToken });
  // import 5 questions (parsed from a real DOCX so the whole chain is exercised), then open that day now
  const parsed = (await rawUpload('typed.docx', FX('typed.docx'))).body.questions.slice(0, 5);
  const imp = await api('POST', '/api/admin/imports/commit', { token: adminToken, body: { importId: randomUUID(), fileName: 'typed.docx', questions: parsed, schedule: { ...importBody(1).schedule, startDate: '2049-07-01', titlePrefix: 'Docx Day' } } });
  assert.equal(imp.status, 201, JSON.stringify(imp.body));
  const id = imp.body.days[0].id;
  const win = await nextWindow();
  await query(`UPDATE gc_challenges SET challenge_date = $2, starts_at = $3, closes_at = $4 WHERE id = $1`, [id, day(60), win.startsAt, win.closesAt]);
  assert.equal((await api('POST', `/api/admin/challenges/${id}/publish`, { token: adminToken })).status, 200);

  const key = parsed.map((q) => ({ options: q.options, correctIndex: q.correctIndex }));
  const right = await member('Importer1'); const wrong = await member('Importer2');
  const start = await api('POST', `/api/game/challenges/${id}/attempts`, { token: right });
  assert.equal(start.status, 201);
  const wire = JSON.stringify(start.body);
  assert.equal(wire.includes('is_correct') || wire.includes('correct') || wire.includes('Abuja is the capital'), false, 'the served question must not reveal answers or explanations');

  await play(right, id, key); // all correct
  await play(wrong, id, key, { wrongAt: [0, 3] }); // Q1 (has explanation) and Q4 (none) wrong

  const good = (await api('GET', `/api/game/challenges/${id}/result`, { token: right })).body.result;
  assert.equal(good.attempt.score, 5);
  assert.equal(good.qualified, true);
  assert.equal(good.breakdown[0].explanation, 'Abuja is the capital city of Nigeria.');
  assert.equal(good.breakdown[1].explanation, null); // no explanation in the document -> nothing shown, not even ''
  assert.equal(good.breakdown[2].explanation, 'Water is made of two hydrogen atoms and one oxygen atom.');
  assert.ok(good.breakdown.every((b) => b.correct && b.correctIndex != null));

  const bad = (await api('GET', `/api/game/challenges/${id}/result`, { token: wrong })).body.result;
  assert.equal(bad.attempt.score, 3);
  assert.equal(bad.qualified, false);
  assert.deepEqual(bad.breakdown.map((b) => b.correct), [false, true, true, false, true]);
  // while the challenge is open, the answer AND explanation of missed questions stay hidden
  assert.equal(bad.breakdown[0].correctIndex, null); assert.equal(bad.breakdown[0].explanation, null);
  assert.equal(bad.breakdown[3].correctIndex, null);
  assert.equal(bad.breakdown[2].explanation, 'Water is made of two hydrogen atoms and one oxygen atom.'); // answered correctly -> shown

  // after the close, the key and the explanation are revealed; a missing explanation is still null (no placeholder)
  await api('POST', `/api/admin/challenges/${id}/close`, { token: adminToken });
  const after = (await api('GET', `/api/game/challenges/${id}/result`, { token: wrong })).body.result;
  assert.equal(after.closed, true);
  assert.equal(after.breakdown[0].explanation, 'Abuja is the capital city of Nigeria.');
  assert.equal(after.breakdown[0].options[after.breakdown[0].correctIndex], 'Abuja');
  assert.equal(after.breakdown[3].explanation, null);
  assert.equal(after.breakdown[3].options[after.breakdown[3].correctIndex], 'Chinua Achebe');
  // recorded answers match the stored key
  const rec = (await query(`SELECT a.is_correct, o.is_correct AS key_correct FROM gc_attempt_answers a JOIN gc_options o ON o.id = a.option_id`)).rows.filter((r) => true);
  assert.ok(rec.every((r) => r.is_correct === r.key_correct));
  await query(`DELETE FROM gc_attempts WHERE challenge_id = $1`, [id]);
});

test('import: existing games, questions, attempts and scores are untouched by an import', async () => {
  const snap = async () => JSON.stringify([
    (await query('SELECT id, title, status, challenge_date::text, question_count FROM gc_challenges ORDER BY id')).rows,
    (await query('SELECT * FROM gc_questions ORDER BY id')).rows, (await query('SELECT * FROM gc_options ORDER BY id')).rows,
    (await query('SELECT * FROM gc_attempts ORDER BY id')).rows, (await query('SELECT * FROM gc_attempt_answers ORDER BY attempt_id, question_id')).rows,
    (await query('SELECT * FROM gc_leaderboard ORDER BY attempt_id')).rows,
  ]);
  const before = await snap();
  const r = await api('POST', '/api/admin/imports/commit', { token: adminToken, body: importBody(10, { schedule: { startDate: '2050-01-01' } }) });
  assert.equal(r.status, 201);
  await query(`DELETE FROM gc_challenges WHERE challenge_date >= '2050-01-01' AND challenge_date <= '2050-01-02'`); await query('DELETE FROM gc_question_imports');
  assert.equal(await snap(), before);
});

test('migration 001 upgrades a database created before the import feature, and is safe to re-run', async () => {
  const sql = readFileSync(fileURLToPath(new URL('../database/migrations/001_question_imports.sql', import.meta.url)), 'utf8');
  await query('DROP TABLE gc_question_imports');
  assert.equal((await query(`SELECT to_regclass('public.gc_question_imports') AS t`)).rows[0].t, null);
  await query(sql); await query(sql);
  assert.equal((await query(`SELECT to_regclass('public.gc_question_imports') AS t`)).rows[0].t, 'gc_question_imports');
  const r = await api('POST', '/api/admin/imports/commit', { token: adminToken, body: importBody(5, { schedule: { startDate: '2051-01-01' } }) });
  assert.equal(r.status, 201);
  await query(`DELETE FROM gc_challenges WHERE challenge_date = '2051-01-01'`); await query('DELETE FROM gc_question_imports');
});

test('import: parse and commit are rate limited per administrator', async () => {
  const saved = [config.import.parsePerMinute, config.import.commitPerMinute];
  try {
    config.import.parsePerMinute = 3;
    const codes = [];
    for (let i = 0; i < 5; i++) codes.push((await rawUpload('a.txt', Buffer.from('1. What is the capital of Nigeria?\nA. Lagos\nB. Abuja\nAnswer: B'))).status);
    assert.ok(codes.includes(429), codes.join());
  } finally { [config.import.parsePerMinute, config.import.commitPerMinute] = saved; }
});
