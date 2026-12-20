// Bulk question import: plan (dry run) and commit.
//
//   * The uploaded file is parsed elsewhere (lib/import) and never stored. What arrives here is the content the
//     administrator reviewed and approved.
//   * Everything is re-validated on the server with the same rules as the single-question editor (lib/import/limits.js);
//     nothing the browser says is trusted.
//   * Days are DRAFTS made with the existing challenge/question tables and writers. Nothing is published automatically.
//   * One transaction: any failure rolls back every day and question. A retried request (same importId) never duplicates.
import { createHash } from 'node:crypto';
import { query, tx, uuid, isDuplicate } from '../db.js';
import { config } from '../config.js';
import { audit } from './audit.js';
import { badRequest, conflict } from '../lib/http.js';
import { writeQuestions, mapDbError } from './challenges.js';
import { LIMITS, cleanQuestion, validateQuestion, dupKey, norm } from '../lib/import/limits.js';
import { mergeFlags } from '../lib/import/index.js';
import { duplicateFlags } from '../lib/import/duplicates.js';
import { planDays, isValidDate, isValidTime } from '../lib/import/schedule.js';
import { cleanFileName } from '../lib/import/detect.js';
import { requireUuid } from '../lib/http.js';

const MAX_DAYS = Math.ceil(500 / LIMITS.QUESTIONS_PER_DAY) + 20;

function readSchedule(input) {
  const s = input && typeof input === 'object' ? input : {};
  const errors = [];
  const bad = (field, message) => errors.push({ field, message });
  const startDate = typeof s.startDate === 'string' ? s.startDate : '';
  if (!isValidDate(startDate)) bad('startDate', 'Choose the date of Day 1.');
  const titlePrefix = norm(s.titlePrefix);
  if (titlePrefix.length < LIMITS.TITLE_MIN || titlePrefix.length > 60) bad('titlePrefix', 'The title prefix must be 3–60 characters (the day number is added automatically).');
  const topic = norm(s.topic).slice(0, LIMITS.TOPIC_MAX) || 'Tech';
  const description = norm(s.description);
  if (description.length > LIMITS.DESCRIPTION_MAX) bad('description', `The description can be at most ${LIMITS.DESCRIPTION_MAX} characters.`);
  if (!isValidTime(s.opensAt)) bad('opensAt', 'Enter the daily opening time.');
  if (!isValidTime(s.closesAt)) bad('closesAt', 'Enter the daily closing time.');
  if (isValidTime(s.opensAt) && isValidTime(s.closesAt) && s.closesAt <= s.opensAt) bad('closesAt', 'The closing time must be later than the opening time on the same day.');
  const timeLimitSeconds = Number(s.timeLimitSeconds);
  if (!Number.isInteger(timeLimitSeconds) || timeLimitSeconds < 30 || timeLimitSeconds > 3600) bad('timeLimitSeconds', 'Time allowance must be between 30 seconds and 60 minutes.');
  const maxAttempts = Number(s.maxAttempts);
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 5) bad('maxAttempts', 'Attempts allowed must be 1–5.');
  return { errors, value: { startDate, titlePrefix, topic, description, opensAt: s.opensAt, closesAt: s.closesAt, timeLimitSeconds, maxAttempts } };
}

async function existingQuestionKeys(client) {
  const { rows } = await client.query(
    `SELECT q.text, c.title, c.challenge_date FROM gc_questions q JOIN gc_challenges c ON c.id = q.challenge_id ORDER BY c.challenge_date DESC LIMIT 20000`);
  const m = new Map();
  for (const r of rows) { const k = dupKey(r.text); if (k && !m.has(k)) m.set(k, `"${r.title}" (${r.challenge_date})`); }
  return m;
}

/** Validates everything and works out the days. Pure with respect to the database apart from reads. */
async function buildPlan(input, client) {
  const raw = Array.isArray(input?.questions) ? input.questions : null;
  if (!raw || !raw.length) throw badRequest('There are no questions to import.', 'NO_QUESTIONS');
  if (raw.length > config.import.maxQuestions) throw badRequest(`At most ${config.import.maxQuestions} questions can be imported at once.`, 'TOO_MANY_QUESTIONS');

  const cleaned = raw.map(cleanQuestion);
  const dupes = duplicateFlags(cleaned, await existingQuestionKeys(client));
  const questions = cleaned.map((q, i) => ({ flags: mergeFlags([], validateQuestion(q)).concat(dupes[i]) }));

  const sched = readSchedule(input.schedule);
  const days = [];
  let conflicts = [];
  if (!sched.errors.length) {
    const planned = planDays(cleaned.length, sched.value, config.gameTimezone);
    if (planned.length > MAX_DAYS) throw badRequest('That would create too many days.', 'TOO_MANY_DAYS');
    const { rows } = await client.query(
      `SELECT challenge_date::text AS d, title FROM gc_challenges WHERE challenge_date = ANY($1::date[])`, [planned.map((d) => d.challengeDate)]);
    const taken = new Map(rows.map((r) => [r.d, r.title]));
    conflicts = planned.filter((d) => taken.has(d.challengeDate)).map((d) => ({ date: d.challengeDate, title: taken.get(d.challengeDate) }));
    for (const d of planned) {
      days.push({
        dayNumber: d.dayNumber, challengeDate: d.challengeDate, title: d.title,
        startsAt: d.startsAt.getTime(), closesAt: d.closesAt.getTime(),
        questionIndexes: d.questionIndexes, questionCount: d.questionIndexes.length, complete: d.complete,
        conflict: taken.get(d.challengeDate) ?? null,
      });
    }
  }
  const errorCount = questions.filter((q) => q.flags.some((f) => f.severity === 'error')).length;
  const partial = days.find((d) => !d.complete);
  return {
    cleaned, questions, days, conflicts, schedule: sched.value, scheduleErrors: sched.errors,
    summary: {
      questions: cleaned.length, days: days.length, completeDays: days.filter((d) => d.complete).length,
      partialDay: partial ? { dayNumber: partial.dayNumber, questionCount: partial.questionCount, missing: LIMITS.QUESTIONS_PER_DAY - partial.questionCount } : null,
      questionsWithErrors: errorCount,
    },
    canCommit: errorCount === 0 && !sched.errors.length && !conflicts.length,
  };
}

const publicPlan = (p) => ({
  timezone: config.gameTimezone, perDay: LIMITS.QUESTIONS_PER_DAY,
  questions: p.questions, days: p.days, conflicts: p.conflicts, summary: p.summary,
  scheduleErrors: p.scheduleErrors, canCommit: p.canCommit,
});

/** Dry run for the review screen: nothing is written. */
export async function plan(input) {
  return publicPlan(await buildPlan(input, { query }));
}

const fingerprint = (p) => createHash('sha256').update(JSON.stringify({
  q: p.cleaned.map((q) => [q.text, q.options, q.correctIndex, q.explanation]), s: p.schedule,
})).digest('hex');

async function loadDays(client, ids) {
  const { rows } = await client.query(
    `SELECT c.id, c.title, c.challenge_date::text AS d, c.starts_at, c.closes_at, c.question_count,
            (SELECT count(*) FROM gc_questions q WHERE q.challenge_id = c.id) AS n
     FROM gc_challenges c WHERE c.id = ANY($1::uuid[]) ORDER BY c.challenge_date`, [ids]);
  return rows.map((r) => ({ id: r.id, title: r.title, challengeDate: r.d, startsAt: r.starts_at.getTime(), closesAt: r.closes_at.getTime(), questionCount: r.n, complete: r.n === r.question_count }));
}

export async function commit(actorId, input) {
  const importId = requireUuid(input?.importId, 'importId');
  const fileName = cleanFileName(input?.fileName || 'import').slice(0, 200);
  try {
    return await tx(async (c) => {
      await c.lock(`import:${importId}`); // a retry waits here, then sees the finished import
      const prev = await c.query('SELECT payload_sha256, challenge_ids, question_count FROM gc_question_imports WHERE id = $1', [importId]);
      const p = await buildPlan(input, c);
      if (prev.rows[0]) {
        if (prev.rows[0].payload_sha256.trim() !== fingerprint(p)) throw conflict('This import id was already used for different content. Start a new import.', 'IMPORT_ID_REUSED');
        const days = await loadDays(c, prev.rows[0].challenge_ids);
        return { importId, alreadyImported: true, fileName, questionCount: prev.rows[0].question_count, days, incompleteDays: days.filter((d) => !d.complete).length };
      }

      if (p.scheduleErrors.length) throw badRequest(p.scheduleErrors[0].message, 'BAD_SCHEDULE');
      if (p.summary.questionsWithErrors) {
        throw badRequest(`${p.summary.questionsWithErrors} question${p.summary.questionsWithErrors > 1 ? 's still need' : ' still needs'} attention. Fix or remove ${p.summary.questionsWithErrors > 1 ? 'them' : 'it'} before importing.`, 'QUESTIONS_INVALID');
      }
      await c.lock('import-dates'); // serialise date claims between concurrent imports
      const fresh = await buildPlan(input, c); // re-check dates under the lock
      if (fresh.conflicts.length) {
        const list = fresh.conflicts.slice(0, 5).map((x) => x.date).join(', ');
        throw conflict(`A challenge already exists for ${list}${fresh.conflicts.length > 5 ? ' and more' : ''}. Choose a start date where all ${fresh.days.length} days are free. Nothing was imported.`, 'DATE_TAKEN');
      }

      const ids = [];
      for (const day of fresh.days) {
        const id = uuid();
        await c.query(
          `INSERT INTO gc_challenges (id, title, topic, description, challenge_date, starts_at, closes_at, time_limit_seconds, max_attempts, created_by, updated_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10)`,
          [id, day.title, fresh.schedule.topic, fresh.schedule.description, day.challengeDate, new Date(day.startsAt), new Date(day.closesAt),
            fresh.schedule.timeLimitSeconds, fresh.schedule.maxAttempts, actorId]);
        await writeQuestions(c, id, day.questionIndexes.map((i) => fresh.cleaned[i]));
        ids.push(id);
      }
      await c.query(
        `INSERT INTO gc_question_imports (id, created_by, file_name, payload_sha256, question_count, challenge_ids) VALUES ($1,$2,$3,$4,$5,$6)`,
        [importId, actorId, fileName, fingerprint(fresh), fresh.cleaned.length, ids]);
      await audit(c, actorId, 'questions.import', 'import', importId, {
        title: fileName, questions: fresh.cleaned.length, days: ids.length, firstDate: fresh.days[0].challengeDate, lastDate: fresh.days.at(-1).challengeDate,
      });
      const days = await loadDays(c, ids);
      return { importId, alreadyImported: false, fileName, questionCount: fresh.cleaned.length, days, incompleteDays: days.filter((d) => !d.complete).length };
    });
  } catch (e) {
    if (isDuplicate(e, 'question_imports')) throw conflict('This import is already being processed. Please wait a moment and check the Challenges list.', 'IMPORT_IN_PROGRESS');
    throw mapDbError(e);
  }
}
