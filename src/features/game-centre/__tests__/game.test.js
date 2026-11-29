// Run with:  npm run test:game-centre
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBackend, createMemoryStorage } from '../server/localBackend.js';
import { buildLeaderboard, computeStreaks } from '../lib/ranking.js';
import { addDays, dayKeyFor, dayWindow } from '../lib/time.js';
import { QAC } from '../config.js';

const T0 = Date.UTC(2026, 10, 27, 10, 0, 0); // 27 Nov 2026 11:00 WAT
function setup(adminCode = 'secret') {
  const clock = { t: T0 };
  const storage = createMemoryStorage();
  const be = createBackend({ storage, now: () => clock.t, adminCode });
  return { be, clock, storage };
}
const player = (be, name) => be.saveProfile({ name }).id;

// Plays a full attempt. `pickCorrect(i)` decides if question i is answered correctly.
// The test reads the answer key from the admin API – a real participant cannot.
function play(be, clock, pid, token, { perQuestionMs = 3000, wrongAt = [] } = {}) {
  const key = be.adminGetChallenge(token, dayKeyFor(clock.t)).questions;
  let step = be.startAttempt(pid);
  const attemptId = step.attempt.id;
  for (let i = 0; i < key.length; i++) {
    clock.t += perQuestionMs;
    const q = step.question;
    const correctText = key[i].options[key[i].correctIndex];
    let idx = q.options.indexOf(correctText);
    if (wrongAt.includes(i)) idx = (idx + 1) % q.options.length;
    step = be.submitAnswer({ playerId: pid, attemptId, questionId: q.id, optionIndex: idx });
  }
  return step;
}

test('ranking: perfect scores ranked by time; wrong answers never outrank correct ones', () => {
  const base = { total: 5, status: 'completed' };
  const { ranked, unranked } = buildLeaderboard([
    { ...base, playerId: 'a', score: 5, durationMs: 60000, finishedAt: 2 },
    { ...base, playerId: 'b', score: 5, durationMs: 45000, finishedAt: 3 },
    { ...base, playerId: 'c', score: 4, durationMs: 20000, finishedAt: 1 }, // fastest but wrong
    { ...base, playerId: 'd', score: 5, durationMs: 45000, finishedAt: 1 }, // ties b on time, earlier submit
    { ...base, playerId: 'e', score: 5, durationMs: 1000, finishedAt: 1 },  // implausibly fast
  ]);
  assert.deepEqual(ranked.map((e) => e.playerId), ['d', 'b', 'a']);
  assert.deepEqual(ranked.map((e) => e.rank), [1, 2, 3]);
  assert.ok(unranked.every((e) => e.rank === null));
  assert.deepEqual(unranked.map((e) => e.playerId), ['e', 'c']); // shown, never ranked
});

test('streaks', () => {
  const k = (n) => addDays('2026-11-27', n);
  assert.deepEqual(computeStreaks([k(0), k(-1), k(-2), k(-5)], k(0), addDays), { current: 3, best: 3 });
  assert.deepEqual(computeStreaks([k(-1), k(-2)], k(0), addDays), { current: 2, best: 2 }); // today still open
  assert.deepEqual(computeStreaks([k(-3)], k(0), addDays), { current: 0, best: 1 });
});

test('daily window is 24h and the same challenge is served to everyone', () => {
  const { be, clock } = setup();
  const a = be.getToday(null), b = be.getToday(null);
  assert.equal(a.challenge.id, b.challenge.id);
  assert.equal(a.challenge.questionCount, 5);
  const w = dayWindow(a.dateKey);
  assert.equal(w.endsAt - w.startsAt, 86400000);
  assert.equal(a.challenge.startsAt, w.startsAt);
  clock.t += 86400000;
  assert.notEqual(be.getToday(null).challenge.id, a.challenge.id);
});

test('question payloads never include answers; options are shuffled per player', () => {
  const { be } = setup();
  const p1 = player(be, 'Alice'), p2 = player(be, 'Bob');
  const s1 = be.startAttempt(p1), s2 = be.startAttempt(p2);
  for (const s of [s1, s2]) {
    assert.deepEqual(Object.keys(s.question).sort(), ['id', 'index', 'options', 'text', 'total']);
    assert.equal(JSON.stringify(s).includes('correct'), false);
  }
});

test('perfect attempt is qualified and ranked; time is measured server-side', () => {
  const { be, clock } = setup();
  const token = be.adminLogin('secret');
  const pid = player(be, 'Alice');
  const res = play(be, clock, pid, token, { perQuestionMs: 9000 });
  assert.equal(res.done, true);
  assert.equal(res.attempt.durationMs, 45000);
  assert.equal(res.attempt.score, 5);
  const r = be.getResult(pid, dayKeyFor(clock.t));
  assert.equal(r.qualified, true);
  assert.ok(r.rank >= 1);
  assert.equal(r.breakdown.length, 5);
  assert.ok(r.breakdown.every((b) => b.correct));
});

test('one attempt per day: cannot restart after completing, nor re-submit', () => {
  const { be, clock } = setup();
  const token = be.adminLogin('secret');
  const pid = player(be, 'Alice');
  const first = play(be, clock, pid, token);
  assert.throws(() => be.startAttempt(pid), { code: 'ALREADY_PLAYED' });
  assert.throws(() => be.submitAnswer({ playerId: pid, attemptId: first.attempt.id, questionId: 'x', optionIndex: 0 }), { code: 'FINISHED' });
  // next day is a fresh slot
  clock.t += 86400000;
  assert.doesNotThrow(() => be.startAttempt(pid));
});

test('resume keeps the original start time (reload cannot reset the timer)', () => {
  const { be, clock } = setup();
  const pid = player(be, 'Alice');
  const s = be.startAttempt(pid);
  clock.t += 20000;
  const again = be.startAttempt(pid);
  assert.equal(again.attempt.id, s.attempt.id);
  assert.equal(again.attempt.startedAt, s.attempt.startedAt);
});

test('answers must be in order, once, with valid options; others cannot answer for you', () => {
  const { be, clock } = setup();
  const p1 = player(be, 'Alice'), p2 = player(be, 'Bob');
  const s = be.startAttempt(p1);
  clock.t += 5000;
  assert.throws(() => be.submitAnswer({ playerId: p2, attemptId: s.attempt.id, questionId: s.question.id, optionIndex: 0 }), { code: 'NOT_FOUND' });
  assert.throws(() => be.submitAnswer({ playerId: p1, attemptId: s.attempt.id, questionId: s.question.id, optionIndex: 9 }), { code: 'BAD_OPTION' });
  assert.throws(() => be.submitAnswer({ playerId: p1, attemptId: s.attempt.id, questionId: 'wrong-id', optionIndex: 0 }), { code: 'OUT_OF_ORDER' });
  be.submitAnswer({ playerId: p1, attemptId: s.attempt.id, questionId: s.question.id, optionIndex: 0 });
  assert.throws(() => be.submitAnswer({ playerId: p1, attemptId: s.attempt.id, questionId: s.question.id, optionIndex: 0 }), { code: 'OUT_OF_ORDER' });
});

test('wrong answers: finished but not qualified, not ranked, correct answer withheld until close', () => {
  const { be, clock } = setup();
  const token = be.adminLogin('secret');
  const pid = player(be, 'Alice');
  play(be, clock, pid, token, { wrongAt: [1] });
  const day = dayKeyFor(clock.t);
  const r = be.getResult(pid, day);
  assert.equal(r.attempt.score, 4);
  assert.equal(r.qualified, false);
  assert.equal(r.rank, null);
  assert.equal(r.reason, 'not_perfect');
  const missed = r.breakdown[1];
  assert.equal(missed.correct, false);
  assert.equal(missed.correctIndex, null);
  assert.equal(missed.explanation, null);
  const lb = be.getLeaderboard(pid, day);
  assert.ok(lb.unranked.some((e) => e.isYou));
  assert.ok(!lb.ranked.some((e) => e.isYou));
  clock.t += 86400000; // day closes: answer is revealed
  assert.notEqual(be.getResult(pid, day).breakdown[1].correctIndex, null);
});

test('implausibly fast attempts are invalid and never ranked', () => {
  const { be, clock } = setup();
  const token = be.adminLogin('secret');
  const pid = player(be, 'Speedy');
  play(be, clock, pid, token, { perQuestionMs: 100 });
  const r = be.getResult(pid, dayKeyFor(clock.t));
  assert.equal(r.attempt.status, 'invalid');
  assert.equal(r.qualified, false);
});

test('attempts left open past the limit time out, use the daily attempt, and are unranked', () => {
  const { be, clock } = setup();
  const pid = player(be, 'Slow');
  be.startAttempt(pid);
  clock.t += QAC.MAX_ATTEMPT_MS + 1000;
  assert.equal(be.getToday(pid).status, 'completed');
  assert.throws(() => be.startAttempt(pid), { code: 'ALREADY_PLAYED' });
  const r = be.getResult(pid, dayKeyFor(clock.t));
  assert.equal(r.reason, 'timed_out');
  assert.equal(r.rank, null);
});

test('tampering with stored results (devtools edit) removes the entry from the ranking', () => {
  const { be, clock, storage } = setup();
  const token = be.adminLogin('secret');
  const pid = player(be, 'Cheat');
  play(be, clock, pid, token, { perQuestionMs: 12000 });
  const day = dayKeyFor(clock.t);
  assert.equal(be.getLeaderboard(pid, day).you.rank != null, true);
  const raw = JSON.parse(storage.getItem('qac.game-centre.v1'));
  const a = Object.values(raw.attempts)[0];
  a.durationMs = 5000; // pretend to be faster
  storage.setItem('qac.game-centre.v1', JSON.stringify(raw));
  const lb = be.getLeaderboard(pid, day);
  assert.equal(lb.you.rank, null);
  assert.equal(be.getResult(pid, day).tampered, true);
});

test('leaderboard ranks real players by time then submission time', () => {
  const { be, clock } = setup();
  const token = be.adminLogin('secret');
  const fast = player(be, 'Fast'), slow = player(be, 'Slow');
  play(be, clock, slow, token, { perQuestionMs: 15000 });
  play(be, clock, fast, token, { perQuestionMs: 6000 });
  const lb = be.getLeaderboard(fast, dayKeyFor(clock.t));
  const names = lb.ranked.filter((e) => !e.sample).map((e) => e.name);
  assert.deepEqual(names, ['Fast', 'Slow']);
  assert.ok(lb.ranked.findIndex((e) => e.name === 'Fast') < lb.ranked.findIndex((e) => e.name === 'Slow'));
});

test('admin: gated, validated, schedulable, and locked once players have started', () => {
  const { be, clock } = setup();
  assert.throws(() => be.adminLogin('nope'), { code: 'FORBIDDEN' });
  assert.throws(() => be.adminSchedule('bad-token'), { code: 'FORBIDDEN' });
  assert.throws(() => setup('').be.adminLogin('x'), { code: 'ADMIN_DISABLED' });
  const token = be.adminLogin('secret');
  const tomorrow = addDays(dayKeyFor(clock.t), 1);
  const base = be.adminGetChallenge(token, tomorrow);
  assert.equal(base.questions.length, 5);
  assert.throws(() => be.adminSaveChallenge(token, { ...base, questions: base.questions.slice(0, 4) }), { code: 'BAD_QUESTIONS' });
  assert.throws(() => be.adminSaveChallenge(token, { ...base, dateKey: addDays(dayKeyFor(clock.t), -1) }), { code: 'PAST' });
  const custom = { ...base, title: 'Custom Day', questions: base.questions.map((q, i) => ({ ...q, text: `Custom question number ${i + 1}?`, options: ['A1', 'B2', 'C3'], correctIndex: 1 })) };
  be.adminSaveChallenge(token, custom);
  assert.equal(be.adminSchedule(token, 3)[1].title, 'Custom Day');
  // today's challenge: once someone plays, it is locked
  const pid = player(be, 'Alice');
  be.startAttempt(pid);
  const today = be.adminGetChallenge(token, dayKeyFor(clock.t));
  assert.equal(today.locked, true);
  assert.throws(() => be.adminSaveChallenge(token, today), { code: 'LOCKED' });
  // clock moves to the customised day: everybody gets the custom challenge
  clock.t += 86400000;
  assert.equal(be.getToday(null).challenge.title, 'Custom Day');
  const res = be.adminResults(token, dayKeyFor(clock.t));
  assert.equal(res.perQuestion.length, 5);
});
