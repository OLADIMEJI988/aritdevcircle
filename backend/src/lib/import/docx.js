// .docx -> lines of text, INCLUDING the labels Word/Google Docs generate for numbered and lettered lists
// ("A.", "B.", "1." are usually not stored in the text at all; they come from numbering.xml).
// Hand-rolled on purpose: no XML library to patch, and every size is capped (zip-bomb guard).
import JSZip from 'jszip';
import { HttpError } from '../http.js';
import { config } from '../../config.js';

const bad = (message, code = 'UNREADABLE_FILE', status = 422) => new HttpError(status, code, message);

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decodeXml = (s) => s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-z]+);/g, (m, e) => {
  if (e[0] === '#') {
    const cp = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
  }
  return ENTITIES[e] ?? m;
});

/** Reads one zip entry, refusing to inflate more than `cap` bytes. */
function readCapped(entry, cap) {
  const declared = entry?._data?.uncompressedSize;
  if (typeof declared === 'number' && declared > cap) return Promise.reject(bad('This Word document is too large to process.', 'FILE_TOO_LARGE', 413));
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    const stream = entry.internalStream('uint8array');
    stream.on('data', (d) => {
      size += d.length;
      if (size > cap) { stream.pause(); reject(bad('This Word document is too large to process.', 'FILE_TOO_LARGE', 413)); return; }
      chunks.push(d);
    });
    stream.on('error', () => reject(bad('This Word document is damaged and could not be read.')));
    stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    stream.resume();
  });
}

/* ------------------------------ list numbering ------------------------------ */

const attr = (tag, name) => new RegExp(`${name}="([^"]*)"`).exec(tag)?.[1];
const val = (xml, tagName) => {
  const m = new RegExp(`<w:${tagName}\\b[^>]*?w:val="([^"]*)"`).exec(xml);
  return m ? m[1] : undefined;
};

function parseNumbering(xml) {
  const abstracts = new Map(); // abstractNumId -> Map(ilvl -> {start, fmt, text})
  const nums = new Map();      // numId -> { abstractId, overrides: Map(ilvl -> start) }
  if (!xml) return { abstracts, nums };
  for (const m of xml.matchAll(/<w:abstractNum\b([^>]*)>([\s\S]*?)<\/w:abstractNum>/g)) {
    const id = attr(m[1], 'w:abstractNumId');
    const levels = new Map();
    for (const l of m[2].matchAll(/<w:lvl\b([^>]*)>([\s\S]*?)<\/w:lvl>/g)) {
      const ilvl = Number(attr(l[1], 'w:ilvl'));
      levels.set(ilvl, { start: Number(val(l[2], 'start') ?? 1), fmt: val(l[2], 'numFmt') ?? 'decimal', text: val(l[2], 'lvlText') ?? `%${ilvl + 1}.` });
    }
    abstracts.set(id, levels);
  }
  for (const m of xml.matchAll(/<w:num\b([^>]*)>([\s\S]*?)<\/w:num>/g)) {
    const overrides = new Map();
    for (const o of m[2].matchAll(/<w:lvlOverride\b([^>]*)>([\s\S]*?)<\/w:lvlOverride>/g)) {
      const s = val(o[2], 'startOverride');
      if (s !== undefined) overrides.set(Number(attr(o[1], 'w:ilvl')), Number(s));
    }
    nums.set(attr(m[1], 'w:numId'), { abstractId: val(m[2], 'abstractNumId'), overrides });
  }
  return { abstracts, nums };
}

function parseStyleNumbering(xml) {
  const styles = new Map(); // styleId -> { basedOn, numId, ilvl }
  if (!xml) return styles;
  for (const m of xml.matchAll(/<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g)) {
    const id = attr(m[1], 'w:styleId');
    const numPr = /<w:numPr>([\s\S]*?)<\/w:numPr>/.exec(m[2])?.[1];
    styles.set(id, { basedOn: val(m[2], 'basedOn'), numId: numPr ? val(numPr, 'numId') : undefined, ilvl: numPr ? Number(val(numPr, 'ilvl') ?? 0) : undefined });
  }
  return styles;
}

const toLetters = (n, upper) => {
  let s = '';
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(97 + ((x - 1) % 26)) + s;
  return upper ? s.toUpperCase() : s;
};
const toRoman = (n, upper) => {
  const t = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
  let s = '';
  let x = Math.min(n, 3999);
  for (const [v, r] of t) while (x >= v) { s += r; x -= v; }
  return upper ? s.toUpperCase() : s;
};
function formatNumber(n, fmt) {
  switch (fmt) {
    case 'upperLetter': return toLetters(n, true);
    case 'lowerLetter': return toLetters(n, false);
    case 'upperRoman': return toRoman(n, true);
    case 'lowerRoman': return toRoman(n, false);
    case 'decimalZero': return String(n).padStart(2, '0');
    default: return String(n);
  }
}

function makeLabeller(numbering, styles) {
  const counters = new Map(); // listKey -> number[] (current count per level)
  const styleNum = (styleId, depth = 0) => {
    const s = styles.get(styleId);
    if (!s || depth > 6) return null;
    if (s.numId !== undefined) return { numId: s.numId, ilvl: s.ilvl ?? 0 };
    return s.basedOn ? styleNum(s.basedOn, depth + 1) : null;
  };
  return (pPr) => {
    let numId;
    let ilvl = 0;
    const numPr = /<w:numPr>([\s\S]*?)<\/w:numPr>/.exec(pPr)?.[1];
    if (numPr !== undefined) { numId = val(numPr, 'numId'); ilvl = Number(val(numPr, 'ilvl') ?? 0); }
    else {
      const sid = val(pPr, 'pStyle');
      const fromStyle = sid ? styleNum(sid) : null;
      if (fromStyle) ({ numId, ilvl } = fromStyle);
    }
    if (numId === undefined || numId === '0') return '';
    const inst = numbering.nums.get(numId);
    const levels = inst && numbering.abstracts.get(inst.abstractId);
    const lvl = levels?.get(ilvl);
    if (!lvl) return '';

    const key = inst.overrides.size ? `n${numId}` : `a${inst.abstractId}`;
    const c = counters.get(key) || [];
    const startAt = (l) => inst.overrides.get(l) ?? levels.get(l)?.start ?? 1;
    c[ilvl] = c[ilvl] === undefined ? startAt(ilvl) : c[ilvl] + 1;
    for (let l = ilvl + 1; l < c.length; l++) c[l] = undefined; // deeper levels restart
    counters.set(key, c);

    if (lvl.fmt === 'bullet' || lvl.fmt === 'none') return '';
    return lvl.text.replace(/%(\d)/g, (_, d) => {
      const l = Number(d) - 1;
      const f = levels.get(l)?.fmt ?? 'decimal';
      return formatNumber(c[l] ?? startAt(l), f === 'bullet' ? 'decimal' : f);
    }).trim();
  };
}

/* ---------------------------------- main ---------------------------------- */

export async function docxToLines(buffer) {
  let zip;
  try { zip = await JSZip.loadAsync(buffer, { checkCRC32: false }); }
  catch { throw bad('This file is not a valid Word document (.docx), or it is corrupted.'); }
  const names = Object.keys(zip.files);
  if (names.length > 5000) throw bad('This document contains an unreasonable number of parts.');
  if (!zip.file('word/document.xml')) {
    const hint = names.some((n) => n.startsWith('xl/')) ? 'an Excel workbook (save it as CSV instead)'
      : names.some((n) => n.startsWith('ppt/')) ? 'a PowerPoint file' : 'not a Word document';
    throw new HttpError(415, 'UNSUPPORTED_TYPE', `This is ${hint}, so it cannot be read as a question document.`);
  }
  const cap = config.import.maxDocxXmlBytes;
  const [docXml, numXml, styXml] = await Promise.all([
    readCapped(zip.file('word/document.xml'), cap),
    zip.file('word/numbering.xml') ? readCapped(zip.file('word/numbering.xml'), cap) : null,
    zip.file('word/styles.xml') ? readCapped(zip.file('word/styles.xml'), cap) : null,
  ]);
  if (/<!DOCTYPE|<!ENTITY/i.test(docXml)) throw bad('This document contains unsupported content and was not processed.');

  const labeller = makeLabeller(parseNumbering(numXml), parseStyleNumbering(styXml));
  const body = docXml.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, ''); // Word stores text boxes twice
  const lines = [];

  const paraRe = /<w:p(?:\s[^>]*)?\/>|<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g;
  const tokenRe = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br(?:\s[^>]*)?\/>|<w:cr\s*\/>|<w:noBreakHyphen\s*\/>/g;
  for (const p of body.matchAll(paraRe)) {
    const inner = p[1];
    if (inner === undefined) { lines.push(''); continue; }
    const pPr = /<w:pPr>([\s\S]*?)<\/w:pPr>/.exec(inner)?.[1] ?? '';
    const label = labeller(pPr);
    let current = '';
    const out = [];
    for (const t of inner.matchAll(tokenRe)) {
      if (t[1] !== undefined) current += decodeXml(t[1]);
      else if (t[0].startsWith('<w:tab')) current += ' ';
      else if (t[0].startsWith('<w:noBreakHyphen')) current += '-';
      else { out.push(current); current = ''; } // soft line break inside a paragraph
    }
    out.push(current);
    if (label && out[0].trim()) out[0] = `${label} ${out[0].trim()}`;
    else if (label && out.length === 1) out[0] = label;
    lines.push(...out);
  }
  return { lines };
}
