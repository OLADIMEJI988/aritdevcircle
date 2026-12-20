// Decides what an uploaded file really is from its CONTENT (magic bytes), not its name, and decodes text files.
import { HttpError } from '../http.js';

const unsupported = (message, code = 'UNSUPPORTED_TYPE') => new HttpError(415, code, message);
const unreadable = (message, code = 'UNREADABLE_FILE') => new HttpError(422, code, message);

export const SUPPORTED_FORMATS = [
  { kind: 'pdf', label: 'PDF (.pdf)', extensions: ['pdf'] },
  { kind: 'docx', label: 'Word (.docx)', extensions: ['docx'] },
  { kind: 'csv', label: 'CSV (.csv, .tsv)', extensions: ['csv', 'tsv'] },
  { kind: 'text', label: 'Plain text / Markdown (.txt, .md)', extensions: ['txt', 'text', 'md', 'markdown'] },
];
const TEXT_EXT = new Set(['txt', 'text', 'md', 'markdown']);
const CSV_EXT = new Set(['csv', 'tsv']);

const startsWith = (buf, bytes, at = 0) => bytes.every((b, i) => buf[at + i] === b);

export function cleanFileName(raw) {
  let name = String(raw || '');
  try { name = decodeURIComponent(name); } catch { /* keep as sent */ }
  name = name.replace(/[\u0000-\u001f\u007f]/g, '').split(/[\\/]/).pop().trim();
  return name.slice(0, 200) || 'upload';
}
export const extensionOf = (name) => (/\.([A-Za-z0-9]{1,8})$/.exec(name)?.[1] || '').toLowerCase();

/**
 * Returns { kind: 'pdf' | 'docx' | 'csv' | 'text', ext }.
 * Throws an HttpError (415 for unsupported types, 422 for unreadable content) with an actionable message.
 */
export function detectKind(buf, fileName) {
  if (!Buffer.isBuffer(buf) || buf.length === 0) throw new HttpError(400, 'NO_FILE', 'No file was received, or the file is empty.');
  const ext = extensionOf(fileName);

  const head = buf.subarray(0, 1024).toString('latin1');
  const isPdf = head.includes('%PDF-');
  const isZip = startsWith(buf, [0x50, 0x4b, 0x03, 0x04]) || startsWith(buf, [0x50, 0x4b, 0x05, 0x06]);
  const isOle = startsWith(buf, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

  if (isOle) throw unsupported('This looks like an old Microsoft Office file (.doc / .xls). Open it in Word or Excel and save it as .docx (or export to PDF / CSV), then upload that.');
  if (startsWith(buf, [0x89, 0x50, 0x4e, 0x47]) || startsWith(buf, [0xff, 0xd8, 0xff]) || head.startsWith('GIF8') || (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP')) {
    throw unsupported('Images are not supported: the system cannot read text from pictures (no OCR). Upload a PDF, DOCX, CSV or text file instead.');
  }
  if (head.startsWith('{\\rtf')) throw unsupported('RTF files are not supported. Save the document as .docx or PDF and upload that.');

  if (isPdf) {
    if (ext && ext !== 'pdf') throw unsupported(`The file is named ".${ext}" but its content is a PDF. Rename it to .pdf or re-export it.`);
    return { kind: 'pdf', ext: 'pdf' };
  }
  if (isZip) {
    if (ext && ext !== 'docx') throw unsupported(`".${ext}" files are not supported. For Word documents use .docx (Google Docs: File → Download → Microsoft Word).`);
    return { kind: 'docx', ext: 'docx' };
  }
  if (ext === 'pdf') throw unsupported('The file is named .pdf but its content is not a PDF, so it cannot be processed. Re-export it as a PDF.');
  if (ext === 'docx') throw unsupported('The file is named .docx but its content is not a Word document, so it cannot be processed.');

  if (CSV_EXT.has(ext)) return { kind: 'csv', ext };
  if (TEXT_EXT.has(ext)) return { kind: 'text', ext };
  throw unsupported(ext
    ? `".${ext}" files are not supported. Upload a PDF, DOCX, CSV, TXT or Markdown file.`
    : 'The file type could not be determined. Upload a PDF, DOCX, CSV, TXT or Markdown file.');
}

/** Decodes a text file. Throws 422 for binary content. `note` is set when a fallback encoding was used. */
export function decodeText(buf) {
  let encoding = 'utf-8';
  let body = buf;
  if (startsWith(buf, [0xef, 0xbb, 0xbf])) body = buf.subarray(3);
  else if (startsWith(buf, [0xff, 0xfe])) { encoding = 'utf-16le'; body = buf.subarray(2); }
  else if (startsWith(buf, [0xfe, 0xff])) { encoding = 'utf-16be'; body = buf.subarray(2); }
  else if (buf.includes(0)) throw unreadable('This file contains binary data, not text, so it cannot be read as a text/CSV file.');

  let note = null;
  let text;
  try {
    text = new TextDecoder(encoding, { fatal: true }).decode(body);
  } catch {
    if (encoding !== 'utf-8') throw unreadable('The text in this file could not be decoded.');
    text = new TextDecoder('windows-1252').decode(body);
    note = 'This file is not UTF-8; it was read as Windows-1252. Check that accented characters and symbols look right in the review.';
  }
  let control = 0;
  for (let i = 0; i < Math.min(text.length, 20000); i++) {
    const c = text.charCodeAt(i);
    if (c < 32 && c !== 9 && c !== 10 && c !== 13 && c !== 12) control++;
  }
  if (control > 20) throw unreadable('This file does not look like readable text.');
  return { text, note, encoding };
}
