// PDF -> lines of text using pdf.js (text layer only). No OCR: a scanned PDF is detected and reported, never guessed at.
import { fileURLToPath } from 'node:url';
import { HttpError } from '../http.js';
import { config } from '../../config.js';

const fail = (message, code = 'UNREADABLE_FILE', status = 422) => new HttpError(status, code, message);
let pdfjsPromise;
const loadPdfjs = () => (pdfjsPromise ??= import('pdfjs-dist/legacy/build/pdf.mjs'));

const dirUrl = (rel) => fileURLToPath(new URL(rel, import.meta.url));
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const alnum = (s) => (s.match(/[\p{L}\p{N}]/gu) || []).length;

/** One page's text items -> [{ text, y, h }] (reading order = content-stream order, split where the baseline moves). */
function pageToRows(items) {
  const rows = [];
  let cur = null;
  for (const it of items) {
    if (typeof it.str !== 'string') continue;
    const [, , , , x, y] = it.transform;
    const h = Math.abs(it.height) || Math.abs(it.transform[3]) || 10;
    if (!cur || Math.abs(y - cur.y) > Math.max(2, h * 0.5)) {
      if (cur) rows.push(cur);
      cur = { text: '', y, h, endX: null };
    }
    if (it.str === '') { if (it.hasEOL) { rows.push(cur); cur = null; } continue; }
    const gap = cur.endX == null ? 0 : x - cur.endX;
    const needsSpace = cur.text && !/\s$/.test(cur.text) && !/^\s/.test(it.str) && gap > h * 0.15;
    cur.text += (needsSpace ? ' ' : '') + it.str;
    cur.endX = x + (it.width || 0);
    if (it.hasEOL) { rows.push(cur); cur = null; }
  }
  if (cur) rows.push(cur);
  return rows.filter((r) => r.text.trim());
}

export async function pdfToLines(buffer) {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({
    data: new Uint8Array(buffer), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0,
    cMapUrl: `${dirUrl('../../../node_modules/pdfjs-dist/cmaps/')}`, cMapPacked: true,
    standardFontDataUrl: `${dirUrl('../../../node_modules/pdfjs-dist/standard_fonts/')}`,
  });
  let timer;
  const timeout = new Promise((_, rej) => { timer = setTimeout(() => { task.destroy().catch(() => {}); rej(fail('Reading this PDF took too long and was stopped. Try a smaller or simpler file.', 'PARSE_TIMEOUT')); }, config.import.parseTimeoutMs); });

  const work = (async () => {
    let doc;
    try { doc = await task.promise; }
    catch (e) {
      if (e?.name === 'PasswordException') throw fail('This PDF is password-protected. Remove the password and upload it again.', 'ENCRYPTED_PDF');
      throw fail('This PDF is damaged or not a valid PDF and could not be read.');
    }
    try {
      if (doc.numPages > config.import.maxPdfPages) throw fail(`This PDF has ${doc.numPages} pages; the limit is ${config.import.maxPdfPages}. Split it into smaller files.`, 'TOO_MANY_PAGES');
      const pages = [];
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n);
        const content = await page.getTextContent();
        pages.push(pageToRows(content.items));
        page.cleanup();
      }
      return pages;
    } finally { doc.destroy().catch(() => {}); }
  })();

  let pages;
  try { pages = await Promise.race([work, timeout]); } finally { clearTimeout(timer); }

  const notes = [];
  const total = pages.reduce((n, rows) => n + rows.reduce((m, r) => m + alnum(r.text), 0), 0);
  const empties = pages.map((rows, i) => (rows.reduce((m, r) => m + alnum(r.text), 0) < 5 ? i + 1 : 0)).filter(Boolean);
  if (total < Math.max(25, pages.length * 15)) {
    throw fail('This PDF has no selectable text: it looks like a scan or a photo of a document. Text recognition (OCR) is not supported. Upload a PDF exported from Word or Google Docs, or a DOCX/CSV file.', 'SCANNED_PDF');
  }
  if (empties.length) notes.push({ severity: 'warning', code: 'PDF_EMPTY_PAGES', message: `Page${empties.length > 1 ? 's' : ''} ${empties.slice(0, 10).join(', ')} contain${empties.length > 1 ? '' : 's'} no selectable text (scanned images?) and ${empties.length > 1 ? 'were' : 'was'} skipped.` });

  // running headers/footers: identical (digits ignored) text at the very top/bottom of most pages
  const edgeKey = (t) => t.trim().replace(/\d+/g, '#').toLowerCase();
  const drop = new Set();
  // never treat something that looks like question content (option, answer, number, explanation) as a header/footer
  const structural = /^(?:[(\[]?[A-Ha-h][.)\]:]|\d{1,4}[.)]|(?:question|q)\b|(?:correct\s+)?(?:answer|ans|explanation|rationale|reason)\b)/i;
  if (pages.length >= 2) {
    const freq = new Map();
    pages.forEach((rows) => {
      const edge = new Set([...rows.slice(0, 2), ...rows.slice(-2)].map((r) => edgeKey(r.text)));
      edge.forEach((k) => freq.set(k, (freq.get(k) || 0) + 1));
    });
    for (const [k, n] of freq) if (n >= Math.max(2, Math.ceil(pages.length * 0.6)) && k.length <= 80 && !k.includes('?') && !structural.test(k)) drop.add(k);
  }

  const gaps = [];
  pages.forEach((rows) => rows.forEach((r, i) => { if (i) gaps.push(Math.abs(rows[i - 1].y - r.y)); }));
  const unit = median(gaps) || 14;

  const lines = [];
  pages.forEach((rows) => {
    const kept = rows.filter((r, i) => !((i < 2 || i >= rows.length - 2) && drop.has(edgeKey(r.text))));
    kept.forEach((r, i) => {
      if (i && Math.abs(kept[i - 1].y - r.y) > unit * 1.45) lines.push('');
      lines.push(r.text);
    });
    lines.push('');
  });
  return { lines, notes };
}
