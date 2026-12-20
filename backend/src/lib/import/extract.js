// Plain-text question extraction: lines -> question drafts.
//
// Principles
//  * Never invent anything. A missing/ambiguous answer stays null and is flagged; text that cannot be placed is
//    flagged (never silently merged into an explanation or an option).
//  * Questions are delimited by explicit markers ("Question 3:", "Q3.", "3.") or, in unnumbered documents, by
//    spotting option A right after a stem.
//  * Answers may be given as a letter, as the option text, by an inline marker, or in a trailing answer key.
import { norm, flag } from './limits.js';
import { LABELS, parseAnswerValue, resolveAnswer } from './answer.js';

const BULLET = /^[-*+•●▪◦‣▶►]\s+/;
const NOISE = /^(?:page\s*)?\d{1,4}(?:\s*(?:of|\/)\s*\d{1,4})?$|^[-–—]\s*\d{1,4}\s*[-–—]$/i;

const Q_EXPLICIT = /^(?:question|ques|qn|q)\.?\s*(?:no\.?|number|#)?\s*(\d{1,4})\s*(?:[:.)\-–—]\s*|\s+|$)(.*)$/i;
const Q_LABEL = /^(?:question|ques|qn|q)\s*[:\-–—]\s*(?:(\d{1,4})\s*[:.)\-–—]\s*)?(.*)$/i;
const Q_NUMERIC = /^\(?(\d{1,4})(?:[.)]|\])(?:\s+|(?=[A-Za-z"“'(]))(.*)$/;
const OPT = /^(?<mark>[*✓✔✅☑]\s*)?[(\[]?(?<label>[A-Ha-h])(?:(?:[.:])(?:\s+|$)|[)\]]\s*|\s+[-–—]\s+)(?<text>.*)$/;
const ANS = /^(?:the\s+)?(?:correct\s+(?:answer|option|choice|response)|right\s+(?:answer|option|choice)|model\s+answer|answer\s*key|answer|ans|key|correct)\s*(?:[:=\-–—]|\.\s|\bis\b)\s*(.*)$/i;
const ANS_BARE = /^(?:correct\s+)?(?:answer|ans)\s+\(?([A-Ha-h])\)?\.?$/i;
const EXP = /^(?:answer\s+)?(?:explanations?|explain|rationale|reasoning|reason|feedback|why)\s*(?:[:=\-–—.]\s*(.*)|)$/i;
const KEYHEAD = /^(?:answer\s*key|answers?(?:\s*(?:and|&)\s*explanations?)?|answer\s*sheet|marking\s*scheme|solutions?|key)\s*:?$/i;
const DIVIDER = /^(?:day|section|part|round|week|chapter|unit|set|quiz|level|stage)\s+(?:\d{1,3}|[A-Za-z]|[IVXLC]+)\b[^?]{0,60}$/i;
const TRAILING_MARK = /\s*(?:\((?:correct|answer|right|✓|✔)\)|\[(?:correct|x|✓|✔)\]|[✓✔✅☑]|\*+)\s*$/i;

/** "(A) x (B) y" / "A. x B. y" on one line -> { head, options } when labels run A, B, C… in order. */
export function splitInline(text) {
  const re = /(?:^|\s)[(\[]?([A-Ha-h])(?:[)\]]|\.(?=\s))\s*/g;
  const marks = [];
  for (const m of text.matchAll(re)) {
    const label = m[1];
    const closed = m[0].includes(')') || m[0].includes(']');
    if (!closed && label !== label.toUpperCase()) continue; // "a." inside a sentence is not a label
    marks.push({ label: label.toUpperCase(), start: m.index, end: m.index + m[0].length });
  }
  const first = marks.findIndex((m) => m.label === 'A');
  if (first < 0) return null;
  const seq = [marks[first]];
  for (let k = first + 1; k < marks.length; k++) {
    if (marks[k].label === LABELS[seq.length]) seq.push(marks[k]);
  }
  if (seq.length < 2) return null;
  const head = text.slice(0, seq[0].start).trim();
  const options = seq.map((m, i) => ({ label: m.label, text: text.slice(m.end, i + 1 < seq.length ? seq[i + 1].start : text.length).trim() }));
  return { head, options };
}

/** Light clean-up that applies to every text source (Markdown escapes, bullets, invisible characters). */
export function prepareLines(rawLines) {
  return rawLines.map((raw) => {
    let s = String(raw ?? '').replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, '').replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000\t]/g, ' ').trim();
    if (!s) return '';
    if (s.includes('\\')) s = s.replace(/\\([.)(\[\]*_#>\-:])/g, '$1');
    s = s.replace(/\*\*|__/g, '').replace(/^#{1,6}\s+/, '').replace(/^>\s?/, '').trim();
    if (BULLET.test(s)) {
      const rest = s.replace(BULLET, '');
      if (OPT.test(rest) || Q_EXPLICIT.test(rest) || Q_LABEL.test(rest) || ANS.test(rest) || EXP.test(rest) || Q_NUMERIC.test(rest)) s = rest;
    }
    return s;
  });
}

function tokenize(lines) {
  return lines.map((s, i) => {
    if (!s) return { t: 'BLANK', i };
    if (NOISE.test(s)) return { t: 'NOISE', i, raw: s };
    if (KEYHEAD.test(s)) return { t: 'KEYHEAD', i, raw: s };
    let m;
    if ((m = ANS.exec(s)) || (m = ANS_BARE.exec(s))) return { t: 'ANS', i, raw: s, value: m[1] ?? '' };
    if ((m = EXP.exec(s))) return { t: 'EXP', i, raw: s, text: m[1] ?? '' };
    if ((m = Q_EXPLICIT.exec(s))) return { t: 'Q', i, raw: s, explicit: true, number: Number(m[1]), text: m[2] };
    if ((m = Q_LABEL.exec(s))) return { t: 'Q', i, raw: s, explicit: true, number: m[1] ? Number(m[1]) : null, text: m[2] };
    if ((m = OPT.exec(s))) {
      const inline = splitInline(s);
      return { t: 'OPT', i, raw: s, label: m.groups.label.toUpperCase(), text: m.groups.text, mark: !!m.groups.mark, inline: inline && inline.head === '' ? inline : null };
    }
    if (DIVIDER.test(s)) return { t: 'DIV', i, raw: s };
    if ((m = Q_NUMERIC.exec(s))) return { t: 'Q', i, raw: s, explicit: false, number: Number(m[1]), text: m[2] };
    const inline = splitInline(s);
    if (s.length <= 60 && /^[A-Z0-9 &,'’\-–/]+$/.test(s) && /[A-Z]{3}/.test(s)) return { t: 'TEXT', i, raw: s, heading: true, inline };
    return { t: 'TEXT', i, raw: s, inline };
  });
}

const KEY_ENTRY = /(?:^|[\s,;])\(?(\d{1,4})\)?\s*[.):\-–—=]?\s*\(?([A-Ha-h])\)?(?=$|[\s,;.)])/g;
function parseKeyLine(s) {
  const entries = [...s.matchAll(KEY_ENTRY)];
  if (entries.length >= 2) {
    const rest = entries.reduce((acc, e) => acc.replace(e[0], ' '), s).replace(/[\s,;.]+/g, '');
    if (!rest) return entries.map((e) => ({ number: Number(e[1]), value: e[2] }));
  }
  const one = /^\(?(\d{1,4})\)?\s*[.):\-–—=]\s*(.+)$/.exec(s);
  return one ? [{ number: Number(one[1]), value: one[2] }] : [];
}

/**
 * lines (already prepared) -> { drafts, notes }
 * draft = { number, source, text, options[], correctIndex|null, explanation, flags[] }
 */
export function extractFromLines(lines) {
  const toks = tokenize(lines);
  const notes = [];
  const raws = [];
  const keyEntries = [];
  let ignoredKey = 0;
  let ignored = 0;

  let cur = null;
  let mode = 'idle'; // idle | stem | option | answer | explanation
  let lastNum = 0;
  let sawBlank = false;
  let keyMode = false;

  const open = (number, idx, extraFlags = []) => {
    cur = { number, source: `Line ${idx + 1}`, stem: [], options: [], answers: [], explanation: [], stray: [], flags: [...extraFlags], seenAnsOrExp: false, awaiting: false, labelWarned: false };
    mode = 'stem';
  };
  const close = () => { if (cur) raws.push(cur); cur = null; mode = 'idle'; };

  // true when an "A" option (or a line carrying inline options) follows within a few lines, before any other structure
  const optionAhead = (idx, maxText = 3) => {
    let text = 0;
    for (let j = idx + 1; j < toks.length && j <= idx + 14; j++) {
      const t = toks[j];
      if (t.t === 'BLANK') {
        // a blank line may separate a stem from its options, but never two blocks of text
        if (text > 0) return false;
        const nxt = toks.slice(j + 1).find((x) => x.t !== 'BLANK');
        if (!nxt || nxt.t !== 'OPT') return false;
        continue;
      }
      if (t.t === 'OPT') return t.label === 'A';
      if (t.t === 'TEXT') { if (t.inline && t.inline.options[0].label === 'A') return true; if (++text > maxText) return false; continue; }
      return false;
    }
    return false;
  };
  const pushOptions = (list, tokIdx) => {
    for (const o of list) addOption(o.label, o.text, false, tokIdx);
  };
  const addOption = (label, rawText, leadMark, tokIdx) => {
    let text = rawText;
    let marked = leadMark;
    const mm = TRAILING_MARK.exec(text);
    if (mm && text.slice(0, mm.index).trim()) { marked = true; text = text.slice(0, mm.index); }
    const expected = LABELS[cur.options.length];
    if (label !== expected && !cur.labelWarned) {
      cur.labelWarned = true;
      cur.flags.push(flag('warning', 'OPTION_LABELS', `The option labels do not run A, B, C… in order (expected ${expected}, found ${label}). Check that no option is missing.`));
    }
    cur.options.push({ label, text: text.trim(), marked });
    mode = 'option';
    void tokIdx;
  };

  for (let idx = 0; idx < toks.length; idx++) {
    const t = toks[idx];
    if (t.t === 'BLANK') { sawBlank = true; continue; }
    const hadBlank = sawBlank;
    sawBlank = false;
    if (t.t === 'NOISE') { ignored++; continue; }

    if (t.t === 'DIV' || (t.t === 'TEXT' && t.heading && hadBlank && !optionAhead(idx, 0))) {
      if (!(t.t === 'TEXT' && mode === 'stem' && cur && cur.options.length === 0 && !hadBlank)) {
        close(); lastNum = 0; keyMode = false; continue;
      }
    }
    if (t.t === 'KEYHEAD') { close(); keyMode = true; continue; }
    if (keyMode && t.t === 'Q' && t.explicit && optionAhead(idx)) keyMode = false;
    if (keyMode) {
      const parsed = parseKeyLine(t.raw ?? '');
      if (parsed.length) keyEntries.push(...parsed); else ignoredKey++;
      continue;
    }

    if (t.t === 'Q') {
      const nextTok = toks.slice(idx + 1).find((x) => x.t !== 'BLANK');
      const hasOptions = optionAhead(idx) || splitInline(t.text)?.options[0].label === 'A';
      // a numbered line followed directly by an answer/explanation is a question whose options are missing: keep it, flag it
      const lacksOptions = !!nextTok && (nextTok.t === 'ANS' || nextTok.t === 'EXP');
      const accept = t.explicit
        || (cur === null || mode === 'idle' ? (hasOptions || lacksOptions) : (t.number === lastNum + 1 || hasOptions || lacksOptions));
      if (accept) {
        close();
        const extra = [];
        if (t.number != null && lastNum > 0 && t.number > lastNum + 1) extra.push(flag('warning', 'NUMBER_GAP', `Numbering jumps from ${lastNum} to ${t.number}. A question may be missing from the file.`));
        else if (t.number != null && lastNum > 0 && t.number <= lastNum) extra.push(flag('warning', 'NUMBER_REPEAT', `Numbering does not continue from the previous question (${lastNum} → ${t.number}).`));
        open(t.number, t.i, extra);
        if (t.number != null) lastNum = t.number;
        const inline = splitInline(t.text);
        if (inline) { if (inline.head) cur.stem.push(inline.head); pushOptions(inline.options, idx); }
        else if (t.text) cur.stem.push(t.text);
        continue;
      }
      t.t = 'TEXT'; // a numbered line that is not a question start (e.g. a list inside an explanation)
      t.raw = t.raw; t.inline = splitInline(t.raw);
    }

    if (t.t === 'OPT') {
      const opts = t.inline ? t.inline.options : [{ label: t.label, text: t.text }];
      const startsNew = !cur || (opts[0].label === 'A' && cur.options.length > 0);
      if (startsNew) {
        const hasB = t.inline || toks.slice(idx + 1, idx + 8).some((x) => x.t === 'OPT' && x.label === 'B');
        if (opts[0].label !== 'A' || !hasB) { // "A. Heading" with no B, or a stray lettered line
          if (!cur) { ignored++; continue; }
        } else {
          close();
          open(null, t.i);
        }
      }
      if (!cur) { ignored++; continue; }
      if (t.inline) pushOptions(t.inline.options, idx);
      else addOption(t.label, t.text, t.mark, idx);
      continue;
    }

    if (t.t === 'ANS') {
      if (!cur) { ignored++; continue; }
      cur.seenAnsOrExp = true; mode = 'answer';
      if (t.value.trim()) cur.answers.push(t.value); else cur.awaiting = true;
      continue;
    }
    if (t.t === 'EXP') {
      if (!cur) { ignored++; continue; }
      cur.seenAnsOrExp = true; mode = 'explanation'; cur.awaiting = false;
      if (t.text.trim()) cur.explanation.push(t.text);
      continue;
    }

    // ---- plain text ----
    const text = t.raw;
    const stemAhead = optionAhead(idx) || (t.inline && t.inline.options[0].label === 'A');
    if (cur && cur.awaiting) { cur.answers.push(text); cur.awaiting = false; mode = 'answer'; continue; }

    if (!cur || mode === 'idle') {
      if (stemAhead) { close(); open(null, t.i); addStem(t); } else ignored++;
      continue;
    }
    if (mode === 'stem') {
      if (hadBlank && !stemAhead && cur.stem.length) { cur.stray.push(text); continue; }
      addStem(t);
      continue;
    }
    if (mode === 'option') {
      if (!hadBlank && t.inline && t.inline.head === '' && t.inline.options[0].label === LABELS[cur.options.length]) { pushOptions(t.inline.options, idx); continue; }
      const startsStem = stemAhead && (hadBlank || optionAhead(idx, 0));
      if (startsStem) { close(); open(null, t.i); addStem(t); continue; }
      if (!hadBlank) { const o = cur.options[cur.options.length - 1]; o.text = `${o.text} ${text}`.trim(); continue; }
      cur.stray.push(text);
      continue;
    }
    // after an answer / inside an explanation
    if (stemAhead && (hadBlank || optionAhead(idx, 0))) { close(); open(null, t.i); addStem(t); continue; }
    if (mode === 'explanation') { cur.explanation.push(text); continue; }
    cur.stray.push(text);
  }
  close();

  function addStem(t) {
    if (t.inline) {
      if (t.inline.head) cur.stem.push(t.inline.head);
      pushOptions(t.inline.options, t.i);
    } else cur.stem.push(t.raw);
  }

  // ----- trailing answer key -> questions by number -----
  if (keyEntries.length) {
    let matched = 0;
    for (const e of keyEntries) {
      const q = raws.find((r) => r.number === e.number);
      if (q) { q.answers.push(e.value); matched++; }
      else notes.push(flag('warning', 'KEY_UNMATCHED', `The answer key has an entry for question ${e.number}, but no question with that number was found.`));
    }
    if (!matched) notes.push(flag('error', 'KEY_NOT_MATCHED', 'An answer key was found, but its numbers do not match any question, so it was not used.'));
  }
  if (ignoredKey) notes.push(flag('warning', 'KEY_UNREADABLE', `${ignoredKey} line${ignoredKey > 1 ? 's' : ''} in the answer key could not be read (use the form "1. B").`));

  const drafts = raws.map(finalize);
  const noOptions = drafts.filter((d) => d.options.length < 2).length;
  if (drafts.length >= 3 && noOptions / drafts.length >= 0.5) {
    notes.push(flag('error', 'OPTIONS_NOT_RECOGNISED', 'Most questions have no recognisable answer options. Label the options A, B, C, D (for example "A. Lagos") on their own lines and upload again.'));
  }
  return { drafts, notes, ignored };
}

function finalize(q) {
  const flags = [...q.flags];
  const options = q.options.map((o) => ({ label: o.label, text: norm(o.text), marked: o.marked }));
  let correctIndex = null;
  const marked = options.map((o, i) => (o.marked ? i : -1)).filter((i) => i >= 0);

  if (q.answers.length) {
    const results = q.answers.map((v) => resolveAnswer(parseAnswerValue(v), options));
    results.forEach((r) => flags.push(...r.flags));
    const picked = [...new Set(results.map((r) => r.index).filter((i) => i != null))];
    if (picked.length > 1) {
      flags.push(flag('error', 'CONFLICTING_ANSWERS', `The document gives different answers for this question (${picked.map((i) => options[i].label || LABELS[i]).join(' and ')}). Choose the right one.`));
    } else if (picked.length === 1) {
      correctIndex = picked[0];
      if (marked.length && !marked.includes(correctIndex)) {
        correctIndex = null;
        flags.push(flag('error', 'CONFLICTING_ANSWERS', 'The answer line and the marked option disagree. Choose the right one.'));
      }
    }
  } else if (marked.length === 1) {
    correctIndex = marked[0];
    flags.push(flag('warning', 'ANSWER_FROM_MARKER', `The correct answer was taken from the mark next to option ${options[correctIndex].label || LABELS[correctIndex]}. Please confirm it.`));
  } else if (marked.length > 1) {
    flags.push(flag('error', 'AMBIGUOUS_ANSWER', 'More than one option is marked as correct. Choose the right one.'));
  }

  const explanation = norm(q.explanation.join(' '));
  if (/\?\s*$/.test(explanation)) {
    flags.push(flag('warning', 'EXPLANATION_ENDS_WITH_QUESTION', 'The explanation ends with a question mark. Check that the next question was not merged into it.'));
  }
  if (q.stray.length) {
    const sample = norm(q.stray.join(' '));
    flags.push(flag('warning', 'UNRECOGNISED_TEXT', `Some text near this question could not be placed and was not imported: "${sample.slice(0, 100)}${sample.length > 100 ? '…' : ''}". Add it to the question or explanation if it belongs there.`));
  }
  return {
    number: q.number,
    source: q.source,
    text: norm(q.stem.join(' ')),
    options: options.map((o) => o.text),
    correctIndex,
    explanation,
    flags,
  };
}
