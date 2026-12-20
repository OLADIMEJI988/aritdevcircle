// File-format handling: real PDF / DOCX / CSV fixtures, plus hostile and broken input. No database needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { parseDocument } from '../src/lib/import/index.js';

const fx = (n) => readFileSync(fileURLToPath(new URL(`./fixtures/${n}`, import.meta.url)));
const rejects = (p, status, code) => assert.rejects(p, (e) => { assert.equal(e.status, status, `${e.status} ${e.code} ${e.message}`); if (code) assert.equal(e.code, code); return true; });
const key = (r) => r.questions.map((q) => [q.text, q.options, q.correctIndex, q.explanation]);

test('PDF, DOCX (typed), DOCX (Word auto-numbered), DOCX (style numbered) and CSV give identical questions', async () => {
  const [pdf, docx, auto, csv] = await Promise.all([
    parseDocument(fx('typed.pdf'), 'typed.pdf'), parseDocument(fx('typed.docx'), 'typed.docx'),
    parseDocument(fx('autonumbered.docx'), 'autonumbered.docx'), parseDocument(fx('questions.csv'), 'questions.csv'),
  ]);
  assert.equal(pdf.format, 'pdf');
  assert.equal(docx.questions.length, 6);
  assert.deepEqual(key(pdf), key(docx));
  assert.deepEqual(key(auto), key(docx)); // labels that exist only in numbering.xml are recovered
  // the CSV holds different questions but the first two are the same ones
  assert.deepEqual(key(csv).slice(0, 2), key(docx).slice(0, 2));
  assert.equal(docx.questions[1].explanation, ''); // no explanation in the document -> blank
  assert.equal(docx.stats.withExplanation, 3);
});

test('style-linked list numbering ("List Number") is resolved', async () => {
  const r = await parseDocument(fx('stylenumbered.docx'), 'x.docx');
  assert.equal(r.questions.length, 3);
  assert.equal(r.questions[2].correctIndex, 0);
});

test('soft line breaks inside one Word paragraph', async () => {
  const r = await parseDocument(fx('softbreaks.docx'), 'x.docx');
  assert.deepEqual(r.questions[0].options, ['Accra', 'Kumasi', 'Tamale']);
  assert.equal(r.questions[0].correctIndex, 0);
});

test('multi-page PDF: running header and page numbers never leak into content; order is kept', async () => {
  const r = await parseDocument(fx('many.pdf'), 'many.pdf');
  assert.equal(r.questions.length, 30);
  r.questions.forEach((q, i) => {
    assert.equal(q.text, `Generated question number ${i + 1} about the topic?`);
    assert.equal(q.correctIndex, (i + 1) % 4);
    assert.ok(!/Quiz Bank|Page \d/.test(q.explanation), q.explanation);
  });
});

test('CSV: quoting, blank answer flagged, semicolons and Windows-1252 accents', async () => {
  const r = await parseDocument(fx('questions.csv'), 'questions.csv');
  assert.equal(r.questions[3].text, 'Which is larger, "1/2" or 0.4?');
  assert.equal(r.questions[4].correctIndex, null);
  assert.ok(r.questions[4].flags.some((f) => f.code === 'NO_ANSWER' && f.severity === 'error'));
  const x = await parseDocument(fx('excel_semicolon.csv'), 'excel_semicolon.csv');
  assert.equal(x.questions[0].text, "Quelle est la capitale de la Côte d'Ivoire ?");
  assert.ok(x.notes.some((n) => n.code === 'ENCODING_FALLBACK'));
});

test('CSV without usable headings, with an unclosed quote, or empty', async () => {
  await rejects(parseDocument(Buffer.from('foo,bar\n1,2\n'), 'a.csv'), 422, 'CSV_NO_HEADER');
  await rejects(parseDocument(Buffer.from('Question,A,B,Correct\n"unclosed,x,y,A\n'), 'a.csv'), 422, 'UNREADABLE_FILE');
  await rejects(parseDocument(Buffer.from('\n\n'), 'a.csv'), 422, 'EMPTY_DOCUMENT');
});

test('CSV answer column variants: letter, option text, number, lower case; missing answer column is reported', async () => {
  const csv = 'Question,A,B,C,Answer\nWhich is a city in Nigeria?,Accra,Lagos,Lome,Lagos\nWhat is two plus two exactly?,3,4,5,b\nWhat colour is a fresh leaf?,Red,Blue,Green,3\n';
  const r = await parseDocument(Buffer.from(csv), 'a.csv');
  assert.deepEqual(r.questions.map((q) => q.correctIndex), [1, 1, 2]);
  assert.ok(r.questions[2].flags.some((f) => f.code === 'ANSWER_BY_NUMBER'));
  const noAns = await parseDocument(Buffer.from('Question,A,B\nWhich of these is a fruit?,Apple,Chair\n'), 'a.csv');
  assert.ok(noAns.notes.some((n) => n.code === 'CSV_NO_ANSWER_COLUMN'));
  assert.equal(noAns.questions[0].correctIndex, null);
});

test('plain text and Markdown files', async () => {
  const txt = '1. What is the capital of Nigeria?\nA. Lagos\nB. Abuja\nAnswer: B\nExplanation: It is Abuja.';
  for (const name of ['a.txt', 'a.md']) {
    const r = await parseDocument(Buffer.from(txt), name);
    assert.equal(r.questions[0].correctIndex, 1);
    assert.equal(r.questions[0].explanation, 'It is Abuja.');
  }
  const bom = await parseDocument(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(txt)]), 'a.txt');
  assert.equal(bom.questions.length, 1);
  const u16 = await parseDocument(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(txt, 'utf16le')]), 'a.txt');
  assert.equal(u16.questions.length, 1);
});

test('scanned (image-only) PDF is refused with an honest OCR message, not "processed"', async () => {
  await assert.rejects(parseDocument(fx('scanned.pdf'), 'scan.pdf'), (e) => { assert.equal(e.code, 'SCANNED_PDF'); assert.match(e.message, /OCR/); return true; });
});

test('password-protected PDF', async () => { await rejects(parseDocument(fx('encrypted.pdf'), 'e.pdf'), 422, 'ENCRYPTED_PDF'); });

test('documents with no questions / no text are reported, not "successfully" processed', async () => {
  await rejects(parseDocument(Buffer.from('Hello there.\nThis is a letter, not a quiz.'), 'a.txt'), 422, 'NO_QUESTIONS_FOUND');
  await rejects(parseDocument(Buffer.from('   \n\n  '), 'a.txt'), 422, 'EMPTY_DOCUMENT');
  await rejects(parseDocument(Buffer.alloc(0), 'a.txt'), 400, 'NO_FILE');
});

test('the file extension is never trusted', async () => {
  const pdf = fx('typed.pdf'); const docx = fx('typed.docx');
  await rejects(parseDocument(docx, 'quiz.pdf'), 415);                     // docx named .pdf
  await rejects(parseDocument(pdf, 'quiz.docx'), 415);                     // pdf named .docx
  await rejects(parseDocument(Buffer.from('plain text here'), 'quiz.pdf'), 415);
  await rejects(parseDocument(Buffer.from('plain text here'), 'quiz.docx'), 415);
  await rejects(parseDocument(pdf, 'quiz.txt'), 415);                      // pdf named .txt
  await rejects(parseDocument(Buffer.from('1. x'), 'quiz.exe'), 415);
  await rejects(parseDocument(Buffer.from('1. x'), 'quiz'), 415);
  await rejects(parseDocument(Buffer.from('1. x'), 'quiz.html'), 415);
  // a real PDF without an extension is still recognised by content
  assert.equal((await parseDocument(pdf, 'quiz')).format, 'pdf');
});

test('legacy .doc, images, RTF, other zips and binary-as-CSV are refused with advice', async () => {
  await rejects(parseDocument(Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(600)]), 'old.doc'), 415);
  await rejects(parseDocument(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(100)]), 'photo.png'), 415);
  await rejects(parseDocument(Buffer.from('{\\rtf1 hello}'), 'a.rtf'), 415);
  const xlsx = new JSZip(); xlsx.file('[Content_Types].xml', '<x/>'); xlsx.file('xl/workbook.xml', '<x/>');
  await assert.rejects(parseDocument(await xlsx.generateAsync({ type: 'nodebuffer' }), 'a.docx'), (e) => { assert.equal(e.status, 415); assert.match(e.message, /Excel/); return true; });
  await rejects(parseDocument(await xlsx.generateAsync({ type: 'nodebuffer' }), 'a.xlsx'), 415);
  await rejects(parseDocument(Buffer.concat([Buffer.from('a,b\n'), Buffer.alloc(50)]), 'a.csv'), 422);
});

test('corrupted files fail cleanly', async () => {
  const pdf = fx('typed.pdf'); const docx = fx('typed.docx');
  await rejects(parseDocument(pdf.subarray(0, 400), 'a.pdf'), 422);
  await rejects(parseDocument(Buffer.from('%PDF-1.4\nthis is not really a pdf'), 'a.pdf'), 422);
  await rejects(parseDocument(docx.subarray(0, 3000), 'a.docx'), 422);
  const noBody = new JSZip(); noBody.file('[Content_Types].xml', '<x/>');
  await rejects(parseDocument(await noBody.generateAsync({ type: 'nodebuffer' }), 'a.docx'), 415);
});

test('zip bomb: a tiny .docx that inflates to hundreds of MB is rejected quickly without exhausting memory', async () => {
  const z = new JSZip();
  z.file('[Content_Types].xml', '<x/>');
  z.file('word/document.xml', Buffer.alloc(300 * 1024 * 1024, 0x61), { compression: 'DEFLATE', compressionOptions: { level: 9 } });
  const bomb = await z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  assert.ok(bomb.length < 1024 * 1024, `bomb is ${bomb.length} bytes`);
  const t0 = Date.now();
  await rejects(parseDocument(bomb, 'bomb.docx'), 413);
  assert.ok(Date.now() - t0 < 5000);
});

test('XML entity / DOCTYPE tricks in a docx are refused', async () => {
  const z = new JSZip();
  z.file('[Content_Types].xml', '<x/>');
  z.file('word/document.xml', '<?xml version="1.0"?><!DOCTYPE d [<!ENTITY a "aaaa">]><w:document><w:body><w:p><w:r><w:t>&a;</w:t></w:r></w:p></w:body></w:document>');
  await rejects(parseDocument(await z.generateAsync({ type: 'nodebuffer' }), 'x.docx'), 422);
});

test('more questions than the per-upload limit is refused with advice', async () => {
  const text = Array.from({ length: 501 }, (_, i) => `${i + 1}. Generated question number ${i + 1}?\nA. a\nB. b\nAnswer: A`).join('\n');
  await rejects(parseDocument(Buffer.from(text), 'big.txt'), 422, 'TOO_MANY_QUESTIONS');
});

test('duplicate questions inside one file are flagged', async () => {
  const q = (n) => `${n}. What is the capital of Nigeria?\nA. Lagos\nB. Abuja\nAnswer: B`;
  const r = await parseDocument(Buffer.from(`${q(1)}\n${q(2)}`), 'a.txt');
  assert.ok(!r.questions[0].flags.some((f) => f.code === 'DUPLICATE_IN_FILE'));
  assert.ok(r.questions[1].flags.some((f) => f.code === 'DUPLICATE_IN_FILE' && f.severity === 'warning'));
});
