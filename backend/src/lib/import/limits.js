// Question limits and the one validator used for imported questions.
//
// The numbers mirror the existing database constraints (database/schema.sql: gc_questions, gc_options) and the
// existing admin validator (lib/validateChallenge.js). Imported content is validated against the SAME limits and is
// never silently truncated: anything that does not fit is flagged so an administrator can edit it.

export const LIMITS = Object.freeze({
  QUESTIONS_PER_DAY: 5,
  QUESTION_MIN: 8,
  QUESTION_MAX: 300,
  OPTIONS_MIN: 2,
  OPTIONS_MAX: 5,
  OPTION_MAX: 120,
  EXPLANATION_MAX: 240,
  TITLE_MIN: 3,
  TITLE_MAX: 80,
  TOPIC_MAX: 24,
  DESCRIPTION_MAX: 300,
});

const INVISIBLE = /[\u200B-\u200D\u2060\uFEFF\u00AD]/g; // zero-width chars, BOM, soft hyphen (layout artefacts, not wording)
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g; // PostgreSQL rejects NUL; others are never wanted
const SPACES = /[\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\s]+/g;

/** Collapses whitespace and removes invisible/control characters. Does not change any wording. */
export function norm(value) {
  return String(value ?? '').replace(INVISIBLE, '').replace(CONTROL, '').replace(SPACES, ' ').trim();
}

/** Key used only to spot duplicate questions (case, accents-composition and punctuation insensitive). */
export function dupKey(text) {
  return norm(text).normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export const flag = (severity, code, message) => ({ severity, code, message });

/**
 * Cleans one question payload from a client or a parser.
 * Blank option rows are dropped (and correctIndex re-mapped), nothing else is altered.
 * `correctIndex` of the result is an integer position in `options`, or null when none is selected.
 */
export function cleanQuestion(raw) {
  const q = raw && typeof raw === 'object' ? raw : {};
  const rawOptions = Array.isArray(q.options) ? q.options : [];
  const options = [];
  let correctIndex = null;
  let pointedAtBlank = false;
  rawOptions.forEach((o, i) => {
    const text = typeof o === 'string' || typeof o === 'number' ? norm(o) : '';
    if (!text) { if (q.correctIndex === i) pointedAtBlank = true; return; }
    if (q.correctIndex === i) correctIndex = options.length;
    options.push(text);
  });
  return {
    text: norm(q.text),
    options,
    correctIndex,
    explanation: norm(q.explanation),
    pointedAtBlank,
  };
}

/** Returns the list of problems with an already-cleaned question. `error` flags block the import; `warning` flags do not. */
export function validateQuestion(q) {
  const flags = [];
  const err = (code, message) => flags.push(flag('error', code, message));

  if (!q.text) err('NO_TEXT', 'The question text is missing.');
  else if (q.text.length < LIMITS.QUESTION_MIN) err('TEXT_TOO_SHORT', `The question must be at least ${LIMITS.QUESTION_MIN} characters (it has ${q.text.length}).`);
  else if (q.text.length > LIMITS.QUESTION_MAX) err('TEXT_TOO_LONG', `The question is ${q.text.length} characters; the limit is ${LIMITS.QUESTION_MAX}. Shorten it.`);

  if (q.options.length < LIMITS.OPTIONS_MIN) err('FEW_OPTIONS', `Needs at least ${LIMITS.OPTIONS_MIN} answer options (found ${q.options.length}).`);
  if (q.options.length > LIMITS.OPTIONS_MAX) err('MANY_OPTIONS', `Found ${q.options.length} options; a question can have at most ${LIMITS.OPTIONS_MAX}.`);
  q.options.forEach((o, i) => {
    if (o.length > LIMITS.OPTION_MAX) err('OPTION_TOO_LONG', `Option ${String.fromCharCode(65 + i)} is ${o.length} characters; the limit is ${LIMITS.OPTION_MAX}.`);
  });
  const seen = new Set();
  for (const o of q.options) {
    const k = o.toLowerCase();
    if (seen.has(k)) { err('DUPLICATE_OPTIONS', 'Two options have the same text. Each option must be different.'); break; }
    seen.add(k);
  }

  if (q.correctIndex == null) {
    if (q.pointedAtBlank) err('ANSWER_IS_BLANK', 'The selected correct answer is an empty option.');
    else if (!flags.some((f) => f.code === 'NO_ANSWER' || f.code === 'AMBIGUOUS_ANSWER')) err('NO_ANSWER', 'No correct answer is selected. Choose the correct option.');
  } else if (!Number.isInteger(q.correctIndex) || q.correctIndex < 0 || q.correctIndex >= q.options.length) {
    err('ANSWER_OUT_OF_RANGE', 'The correct answer does not match any option.');
  }

  if (q.explanation.length > LIMITS.EXPLANATION_MAX) {
    err('EXPLANATION_TOO_LONG', `The explanation is ${q.explanation.length} characters; the limit is ${LIMITS.EXPLANATION_MAX}. Shorten it (nothing is cut automatically).`);
  }
  return flags;
}

export const hasError = (flags) => flags.some((f) => f.severity === 'error');
