// CSV / TSV reader and the mapping from columns to questions.
import { HttpError } from '../http.js';
import { norm, flag } from './limits.js';
import { LABELS, parseAnswerValue, resolveAnswer } from './answer.js';

const MAX_ROWS = 20000;
const MAX_FIELD = 20000;

/** Picks the delimiter that appears most (outside quotes) on the first non-empty line. */
export function detectDelimiter(text, hint) {
  if (hint === 'tsv') return '\t';
  const first = text.split(/\r?\n/).find((l) => l.trim()) || '';
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let q = false;
  for (const ch of first) {
    if (ch === '"') q = !q;
    else if (!q && ch in counts) counts[ch]++;
  }
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return best[1] > 0 ? best[0] : ',';
}

/** RFC 4180 parser: quoted fields, doubled quotes, newlines inside quotes, CRLF/LF/CR. */
export function parseCsv(text, delimiter = ',') {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  const pushField = () => {
    if (field.length > MAX_FIELD) throw new HttpError(422, 'UNREADABLE_FILE', 'A cell in this file is unreasonably long. Check that the file is a real CSV.');
    row.push(field); field = '';
  };
  const pushRow = () => {
    pushField();
    rows.push(row); row = [];
    if (rows.length > MAX_ROWS) throw new HttpError(422, 'TOO_MANY_ROWS', `This file has more than ${MAX_ROWS} rows. Split it into smaller files.`);
  };
  while (i < text.length) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQuotes = false; i++; continue;
      }
      field += ch; i++; continue;
    }
    if (ch === '"' && field === '') { inQuotes = true; i++; continue; }
    if (ch === delimiter) { pushField(); i++; continue; }
    if (ch === '\r') { pushRow(); i += text[i + 1] === '\n' ? 2 : 1; continue; }
    if (ch === '\n') { pushRow(); i++; continue; }
    field += ch; i++;
  }
  if (inQuotes) throw new HttpError(422, 'UNREADABLE_FILE', 'The CSV is malformed: a quoted cell is never closed. Check for a stray quotation mark.');
  if (field !== '' || row.length) pushRow();
  return rows;
}

const slug = (h) => norm(h).toLowerCase().replace(/[^a-z0-9]/g, '');
const QUESTION = new Set(['question', 'questions', 'questiontext', 'q', 'text', 'prompt', 'stem', 'questiontitle']);
const ANSWER = new Set(['correct', 'correctanswer', 'correctanswers', 'correctoption', 'correctchoice', 'answer', 'answers', 'ans', 'key', 'rightanswer', 'correctletter']);
const EXPLANATION = new Set(['explanation', 'explanations', 'rationale', 'reason', 'reasoning', 'feedback', 'why', 'answerexplanation', 'remarks']);
const OPTION = /^(?:option|choice|answer|opt|ans)?([a-h]|[1-8])$/;
const IGNORED = new Set(['no', 'number', 'id', 'sn', 's/n', 'sno', 'serial', 'questionnumber', 'qno', 'qn', '']);

function mapHeader(cells) {
  const map = { question: -1, answer: -1, explanation: -1, options: [], ignored: [] };
  cells.forEach((cell, idx) => {
    const s = slug(cell);
    if (QUESTION.has(s) && map.question < 0) map.question = idx;
    else if (EXPLANATION.has(s) && map.explanation < 0) map.explanation = idx;
    else if (ANSWER.has(s) && map.answer < 0) map.answer = idx;
    else {
      const m = OPTION.exec(s);
      if (m) {
        const label = /\d/.test(m[1]) ? LABELS[Number(m[1]) - 1] : m[1].toUpperCase();
        if (!map.options.some((o) => o.label === label)) { map.options.push({ idx, label }); return; }
      }
      if (!IGNORED.has(s)) map.ignored.push(norm(cell));
    }
  });
  map.options.sort((a, b) => a.label.localeCompare(b.label));
  return map;
}

/** CSV text -> { drafts, notes }. Throws 422 when no usable header row exists. */
export function csvToDrafts(text, extHint) {
  const rows = parseCsv(text, detectDelimiter(text, extHint));
  const nonEmpty = rows.map((r, i) => ({ r, i })).filter(({ r }) => r.some((c) => norm(c)));
  if (!nonEmpty.length) throw new HttpError(422, 'EMPTY_DOCUMENT', 'The file is empty.');

  let header = null;
  let headerPos = -1;
  for (let k = 0; k < Math.min(5, nonEmpty.length); k++) {
    const m = mapHeader(nonEmpty[k].r);
    if (m.question >= 0 && m.options.length >= 2) { header = m; headerPos = k; break; }
  }
  if (!header) {
    throw new HttpError(422, 'CSV_NO_HEADER',
      'Could not find the column headings. The first row must name the columns, for example: Question, Option A, Option B, Option C, Option D, Correct Answer, Explanation.');
  }
  const notes = [];
  if (header.answer < 0) notes.push(flag('error', 'CSV_NO_ANSWER_COLUMN', 'There is no "Correct Answer" column, so no question has a correct answer yet. Choose them in the review, or add the column and upload again.'));
  if (header.ignored.length) notes.push(flag('warning', 'CSV_IGNORED_COLUMNS', `These columns were not used: ${header.ignored.slice(0, 8).join(', ')}.`));

  const drafts = [];
  for (const { r, i } of nonEmpty.slice(headerPos + 1)) {
    const cell = (idx) => (idx >= 0 && idx < r.length ? r[idx] : '');
    const options = header.options.map((o) => ({ label: o.label, text: norm(cell(o.idx)) })).filter((o) => o.text);
    const flags = [];
    let correctIndex = null;
    if (header.answer >= 0) {
      const res = resolveAnswer(parseAnswerValue(cell(header.answer)), options);
      correctIndex = res.index;
      flags.push(...res.flags);
    }
    drafts.push({
      number: null,
      source: `Row ${i + 1}`,
      text: norm(cell(header.question)),
      options: options.map((o) => o.text),
      correctIndex,
      explanation: header.explanation >= 0 ? norm(cell(header.explanation)) : '',
      flags,
    });
  }
  return { drafts, notes };
}
