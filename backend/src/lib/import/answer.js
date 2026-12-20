// Turns the text of an "answer" cell/line ("B", "(b)", "B. Abuja", "Abuja", "2") into the index of an option.
// It never invents an answer: anything unclear returns index = null with an explanatory flag.
import { norm, flag } from './limits.js';

export const LABELS = 'ABCDEFGH';
const stripQuotes = (s) => s.replace(/^["'“”‘’`]+|["'“”‘’`]+$/g, '');
const trimEndDot = (s) => s.replace(/[.\s]+$/, '');
const eq = (a, b) => norm(a).toLowerCase() === norm(b).toLowerCase();

/** Parses the raw value into a spec; options are not needed yet. */
export function parseAnswerValue(raw) {
  const original = stripQuotes(norm(raw).replace(/^[\s:=\-–—.]+/, '')).trim();
  // "Option B", "Choice (C)", "Letter D", "Ans. A" -> "B", "(C)", "D", "A"  (the unstripped text is still tried as option text)
  const value = original.replace(/^(?:option|choice|letter|answer|ans)\s*[:.\-–—]?\s*(?=\(?[A-Ha-h1-8]\)?(?:[\s.):\-–—]|$))/i, '');
  if (!value) return { kind: 'empty', value: '' };

  const multi = /^\(?([A-Ha-h])\)?(?:\s*(?:,|;|\/|&|\+|\band\b|\bor\b)\s*\(?([A-Ha-h])\)?)+\.?$/i;
  if (multi.test(value)) {
    return { kind: 'multi', value, letters: [...value.matchAll(/(?<![A-Za-z])([A-Ha-h])(?![A-Za-z])/g)].map((m) => m[1].toUpperCase()) };
  }
  const m = /^\(?([A-Ha-h])\)?(?:\s*[.):\-–—]\s*|\s+|$)(.*)$/.exec(value);
  if (m && (m[2] === '' || /^\(?[A-Ha-h]\)?\s*[.):\-–—]/.test(value) || /^\(.\)/.test(value) || m[2].length)) {
    return { kind: 'letter', value, original, letter: m[1].toUpperCase(), rest: norm(m[2]) };
  }
  const n = /^\(?([1-8])\)?\.?$/.exec(value);
  if (n) return { kind: 'number', value, number: Number(n[1]) };
  return { kind: 'text', value, original };
}

/**
 * options: [{ label?: 'A'..'H', text }]  (label = the label used in the document, when it had one)
 * Returns { index: number | null, flags: [] }.
 */
export function resolveAnswer(spec, options) {
  const flags = [];
  const none = (severity, code, message) => ({ index: null, flags: [flag(severity, code, message)] });
  if (!spec || spec.kind === 'empty') return none('error', 'NO_ANSWER', 'The answer line is empty, so no correct answer could be identified.');

  if (spec.kind === 'multi') {
    return none('error', 'AMBIGUOUS_ANSWER', `More than one correct answer was given (${spec.letters.join(', ')}). Only one correct answer is supported. Choose the right one.`);
  }
  const textHits = (s) => options.map((o, i) => (eq(trimEndDot(o.text), trimEndDot(s)) ? i : -1)).filter((i) => i >= 0);

  const candidates = new Map(); // index -> how it was found
  let extra = '';
  if (spec.kind === 'letter') {
    const byLabel = options.findIndex((o) => o.label === spec.letter);
    if (byLabel >= 0) candidates.set(byLabel, 'label');
    if (spec.rest) {
      const rest = textHits(spec.rest);
      rest.forEach((i) => { if (!candidates.has(i)) candidates.set(i, 'text'); });
      if (!rest.length && byLabel >= 0) extra = spec.rest;
    }
    // the whole value may itself be option text that merely begins with a letter ("A tablet", "C++")
    textHits(spec.value).forEach((i) => { if (!candidates.has(i)) candidates.set(i, 'text'); });
    if (spec.original && spec.original !== spec.value) textHits(spec.original).forEach((i) => { if (!candidates.has(i)) candidates.set(i, 'text'); });
  } else if (spec.kind === 'text') {
    textHits(spec.value).forEach((i) => candidates.set(i, 'text'));
    if (spec.original && spec.original !== spec.value) textHits(spec.original).forEach((i) => candidates.set(i, 'text'));
  } else if (spec.kind === 'number') {
    const byText = textHits(spec.value);
    if (byText.length) byText.forEach((i) => candidates.set(i, 'text'));
    else if (spec.number <= options.length) {
      candidates.set(spec.number - 1, 'number');
      flags.push(flag('warning', 'ANSWER_BY_NUMBER', `The answer "${spec.value}" was read as option number ${spec.number}. Please confirm it.`));
    }
  }

  if (candidates.size === 0) {
    return none('error', 'ANSWER_NO_MATCH', `The answer "${spec.value}" does not match any option, so no correct answer was selected.`);
  }
  if (candidates.size > 1) {
    const where = [...candidates.keys()].map((i) => options[i].label || LABELS[i]).join(' and ');
    return none('error', 'AMBIGUOUS_ANSWER', `The answer "${spec.value}" could mean more than one option (${where}). Choose the right one.`);
  }
  if (extra) flags.push(flag('warning', 'ANSWER_EXTRA_TEXT', `Text after the answer was not imported: "${extra.slice(0, 80)}${extra.length > 80 ? '…' : ''}". Add it as the explanation if it belongs there.`));
  return { index: [...candidates.keys()][0], flags };
}
