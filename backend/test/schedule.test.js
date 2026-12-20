import test from 'node:test';
import assert from 'node:assert/strict';
import { chunk, planDays, addDays, isValidDate, zonedToUtc } from '../src/lib/import/schedule.js';

const sched = { startDate: '2027-01-05', titlePrefix: 'Quiz', opensAt: '09:00', closesAt: '21:00' };

test('distribution table from the brief: total questions -> questions per day', () => {
  const table = { 5: [5], 10: [5, 5], 15: [5, 5, 5], 20: [5, 5, 5, 5], 25: [5, 5, 5, 5, 5], 27: [5, 5, 5, 5, 5, 2], 1: [1], 4: [4], 6: [5, 1], 100: Array(20).fill(5) };
  for (const [n, expected] of Object.entries(table)) {
    assert.deepEqual(planDays(Number(n), sched, 'UTC').map((d) => d.questionIndexes.length), expected, `${n} questions`);
  }
});

test('questions keep their original order and every question is used exactly once', () => {
  const days = planDays(27, sched, 'UTC');
  assert.deepEqual(days.flatMap((d) => d.questionIndexes), Array.from({ length: 27 }, (_, i) => i));
  assert.equal(days[0].questionIndexes[0], 0);
  assert.deepEqual(days[5].questionIndexes, [25, 26]);
  assert.deepEqual(days.map((d) => d.complete), [true, true, true, true, true, false]);
});

test('days are consecutive calendar dates across month, year and leap-day boundaries', () => {
  assert.deepEqual(planDays(15, { ...sched, startDate: '2026-12-30' }, 'UTC').map((d) => d.challengeDate), ['2026-12-30', '2026-12-31', '2027-01-01']);
  assert.deepEqual(planDays(15, { ...sched, startDate: '2028-02-28' }, 'UTC').map((d) => d.challengeDate), ['2028-02-28', '2028-02-29', '2028-03-01']);
  assert.deepEqual(planDays(10, { ...sched, startDate: '2027-02-28' }, 'UTC').map((d) => d.challengeDate), ['2027-02-28', '2027-03-01']);
  assert.equal(addDays('2027-01-31', 1), '2027-02-01');
});

test('titles number the days', () => {
  assert.deepEqual(planDays(10, sched, 'UTC').map((d) => d.title), ['Quiz – Day 1', 'Quiz – Day 2']);
});

test('wall-clock times are converted in the game time zone (Lagos is UTC+1, no DST)', () => {
  assert.equal(zonedToUtc('2027-01-05', '09:00', 'Africa/Lagos').toISOString(), '2027-01-05T08:00:00.000Z');
  assert.equal(zonedToUtc('2027-01-05', '00:30', 'Africa/Lagos').toISOString(), '2027-01-04T23:30:00.000Z');
  assert.equal(zonedToUtc('2027-01-05', '09:00', 'UTC').toISOString(), '2027-01-05T09:00:00.000Z');
  assert.equal(zonedToUtc('2027-01-05', '09:00', 'America/New_York').toISOString(), '2027-01-05T14:00:00.000Z'); // EST
  assert.equal(zonedToUtc('2027-07-05', '09:00', 'America/New_York').toISOString(), '2027-07-05T13:00:00.000Z'); // EDT
  assert.equal(zonedToUtc('2027-07-05', '09:00', 'Europe/London').toISOString(), '2027-07-05T08:00:00.000Z');  // BST
  const d = planDays(2, sched, 'Africa/Lagos')[0];
  assert.equal(new Date(d.startsAt).toISOString(), '2027-01-05T08:00:00.000Z');
  assert.equal(new Date(d.closesAt).toISOString(), '2027-01-05T20:00:00.000Z');
});

test('date validation rejects impossible dates', () => {
  for (const bad of ['2027-02-30', '2027-13-01', '2027-1-1', '', 'tomorrow', null]) assert.equal(isValidDate(bad), false, String(bad));
  assert.equal(isValidDate('2028-02-29'), true);
  assert.equal(isValidDate('2027-02-29'), false);
  assert.deepEqual(chunk([1, 2, 3], 2), [[1, 2], [3]]);
});
