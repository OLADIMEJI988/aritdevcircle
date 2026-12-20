// parseDocument(buffer, fileName): bytes -> reviewable question drafts.
// The file is processed in memory only; nothing is stored.
import { HttpError } from '../http.js';
import { config } from '../../config.js';
import { detectKind, decodeText, cleanFileName, SUPPORTED_FORMATS } from './detect.js';
import { csvToDrafts } from './csv.js';
import { docxToLines } from './docx.js';
import { pdfToLines } from './pdf.js';
import { prepareLines, extractFromLines } from './extract.js';
import { cleanQuestion, validateQuestion, flag } from './limits.js';
import { duplicateFlags } from './duplicates.js';

export { SUPPORTED_FORMATS };

const ANSWER_CODES = new Set(['NO_ANSWER', 'AMBIGUOUS_ANSWER', 'ANSWER_NO_MATCH', 'CONFLICTING_ANSWERS']);

/** Combines parser flags with validator flags without repeating the same complaint about the answer. */
export function mergeFlags(parserFlags, validatorFlags) {
  const hasAnswerProblem = parserFlags.some((f) => ANSWER_CODES.has(f.code));
  return [...parserFlags, ...validatorFlags.filter((f) => !(f.code === 'NO_ANSWER' && hasAnswerProblem))];
}

/** Runs the shared validator over one draft and returns the reviewable shape. */
export function reviewable(draft) {
  const cleaned = cleanQuestion(draft);
  return {
    number: draft.number ?? null,
    source: draft.source ?? null,
    text: cleaned.text,
    options: cleaned.options,
    correctIndex: cleaned.correctIndex,
    explanation: cleaned.explanation,
    flags: mergeFlags(draft.flags || [], validateQuestion(cleaned)),
  };
}

export async function parseDocument(buffer, rawName) {
  const fileName = cleanFileName(rawName);
  const { kind, ext } = detectKind(buffer, fileName);
  const notes = [];
  let drafts;
  let ignoredLines = 0;

  if (kind === 'csv') {
    const { text, note } = decodeText(buffer);
    if (note) notes.push(flag('warning', 'ENCODING_FALLBACK', note));
    const res = csvToDrafts(text, ext);
    drafts = res.drafts; notes.push(...res.notes);
  } else {
    let lines;
    if (kind === 'text') {
      const { text, note } = decodeText(buffer);
      if (note) notes.push(flag('warning', 'ENCODING_FALLBACK', note));
      lines = text.split(/\r\n|\r|\n/);
    } else if (kind === 'docx') {
      ({ lines } = await docxToLines(buffer));
    } else {
      const res = await pdfToLines(buffer);
      lines = res.lines; notes.push(...res.notes);
    }
    if (!lines.some((l) => String(l).trim())) throw new HttpError(422, 'EMPTY_DOCUMENT', 'The document contains no text.');
    const res = extractFromLines(prepareLines(lines));
    drafts = res.drafts; notes.push(...res.notes); ignoredLines = res.ignored;
  }

  if (!drafts.length) {
    throw new HttpError(422, 'NO_QUESTIONS_FOUND',
      'No questions were found in this document. Each question needs a number or "Question 1:" label, options labelled A, B, C, D on their own lines, and a "Correct Answer: B" line. Example:\n1. What is the capital of Nigeria?\nA. Lagos\nB. Abuja\nCorrect Answer: B\nExplanation: (optional)');
  }
  if (drafts.length > config.import.maxQuestions) {
    throw new HttpError(422, 'TOO_MANY_QUESTIONS', `This document has ${drafts.length} questions; the limit per upload is ${config.import.maxQuestions}. Split it into smaller files.`);
  }

  const questions = drafts.map(reviewable);
  duplicateFlags(questions).forEach((fl, i) => questions[i].flags.push(...fl));

  const errors = (q) => q.flags.some((f) => f.severity === 'error');
  const stats = {
    questionsFound: questions.length,
    ready: questions.filter((q) => !errors(q)).length,
    needAttention: questions.filter(errors).length,
    withExplanation: questions.filter((q) => q.explanation).length,
    ignoredLines,
  };
  return { fileName, format: kind, questions, notes, stats };
}
