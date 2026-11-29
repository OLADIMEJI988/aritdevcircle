import { badRequest } from './http.js';

const str = (v) => (typeof v === 'string' ? v.trim() : '');

function parseDate(v, label) {
  const d = new Date(v);
  if (!v || Number.isNaN(d.getTime())) throw badRequest(`${label} is not a valid date/time.`, 'BAD_DATE');
  return d;
}

/**
 * Normalises an admin payload. `strict` (used for publishing) requires a complete
 * challenge: exactly 5 questions, each with 2–5 options and exactly one correct answer.
 * Drafts may be saved incomplete: blank questions/options are dropped.
 */
export function normaliseChallenge(input, { strict }) {
  if (!input || typeof input !== 'object') throw badRequest('Missing challenge data.');
  const title = str(input.title);
  if (title.length < 3 || title.length > 80) throw badRequest('Title must be 3–80 characters.', 'BAD_TITLE');
  const topic = str(input.topic).slice(0, 24) || 'Tech';
  const description = str(input.description).slice(0, 300);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str(input.challengeDate)) || Number.isNaN(new Date(input.challengeDate).getTime())) {
    throw badRequest('Choose the challenge date.', 'BAD_DATE');
  }
  const startsAt = parseDate(input.startsAt, 'Start time');
  const closesAt = parseDate(input.closesAt, 'Closing time');
  if (closesAt <= startsAt) throw badRequest('The closing time must be after the start time.', 'BAD_WINDOW');
  const timeLimitSeconds = Number(input.timeLimitSeconds);
  if (!Number.isInteger(timeLimitSeconds) || timeLimitSeconds < 30 || timeLimitSeconds > 3600) {
    throw badRequest('Time allowance must be between 30 seconds and 60 minutes.', 'BAD_TIME_LIMIT');
  }
  const maxAttempts = Number(input.maxAttempts);
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 5) throw badRequest('Attempts allowed must be 1–5.', 'BAD_ATTEMPTS');

  const rawQs = Array.isArray(input.questions) ? input.questions : [];
  if (rawQs.length > 5) throw badRequest('A challenge has exactly 5 questions.', 'BAD_QUESTIONS');
  const questions = [];
  rawQs.forEach((q, i) => {
    const text = str(q?.text);
    const explanation = str(q?.explanation).slice(0, 240);
    const rawOpts = Array.isArray(q?.options) ? q.options.map(str) : [];
    const keep = [];
    rawOpts.forEach((o, oi) => { if (o) keep.push({ text: o, orig: oi }); });
    const blank = !text && !keep.length;
    if (blank && !strict) return;
    if (text.length < 8 || text.length > 300) throw badRequest(`Question ${i + 1}: text must be 8–300 characters.`, 'BAD_QUESTION');
    if (keep.length > 5) throw badRequest(`Question ${i + 1}: at most 5 options.`, 'BAD_QUESTION');
    if (keep.some((o) => o.text.length > 120)) throw badRequest(`Question ${i + 1}: options can be at most 120 characters.`, 'BAD_QUESTION');
    if (new Set(keep.map((o) => o.text.toLowerCase())).size !== keep.length) throw badRequest(`Question ${i + 1}: options must be different.`, 'BAD_QUESTION');
    const correctPos = keep.findIndex((o) => o.orig === q.correctIndex);
    if (strict && (keep.length < 2 || correctPos < 0)) {
      throw badRequest(`Question ${i + 1}: needs at least 2 options and one marked correct answer.`, 'BAD_QUESTION');
    }
    questions.push({ text, explanation, options: keep.map((o) => o.text), correctIndex: correctPos });
  });
  if (strict && questions.length !== 5) throw badRequest('A challenge needs exactly 5 complete questions before it can be published.', 'BAD_QUESTIONS');

  return {
    title, topic, description, challengeDate: str(input.challengeDate),
    startsAt, closesAt, timeLimitSeconds, maxAttempts, questions,
  };
}
