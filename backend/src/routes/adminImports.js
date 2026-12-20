// Bulk question import endpoints. Mounted under /api/admin/imports, so every route is behind requireAdmin
// (admin.js applies it before this router). Body parsers are local: the global 200 kB JSON limit is too small
// for a few hundred questions, and the file upload is a raw binary body.
import { Router } from 'express';
import express from 'express';
import { wrap, rateLimit, HttpError } from '../lib/http.js';
import { config } from '../config.js';
import { LIMITS } from '../lib/import/limits.js';
import { parseDocument, SUPPORTED_FORMATS } from '../lib/import/index.js';
import * as imports from '../services/questionImport.js';

const r = Router();
const perAdmin = (name, max) => rateLimit({ windowMs: 60_000, max, key: (req) => `${name}:${req.user?.id || req.ip}` }); // max: number or () => number
const jsonBody = express.json({ limit: '2mb' });
const rawBody = express.raw({ type: () => true, limit: config.import.maxFileBytes });

r.get('/config', (req, res) => res.json({
  maxFileBytes: config.import.maxFileBytes, maxQuestions: config.import.maxQuestions, perDay: LIMITS.QUESTIONS_PER_DAY,
  timezone: config.gameTimezone, formats: SUPPORTED_FORMATS.map(({ kind, label, extensions }) => ({ kind, label, extensions })),
  limits: { question: LIMITS.QUESTION_MAX, option: LIMITS.OPTION_MAX, explanation: LIMITS.EXPLANATION_MAX, options: LIMITS.OPTIONS_MAX },
}));

r.post('/parse', perAdmin('import-parse', () => config.import.parsePerMinute), rawBody, wrap(async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(400, 'NO_FILE', 'No file was received, or the file is empty.');
  res.json(await parseDocument(req.body, req.query.name));
}));
r.post('/plan', perAdmin('import-plan', 120), jsonBody, wrap(async (req, res) => res.json(await imports.plan(req.body))));
r.post('/commit', perAdmin('import-commit', () => config.import.commitPerMinute), jsonBody, wrap(async (req, res) => {
  const out = await imports.commit(req.user.id, req.body);
  res.status(out.alreadyImported ? 200 : 201).json(out);
}));

export default r;
