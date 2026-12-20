import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Minimal .env loader (no dependency). Real environment variables always win.
const envFile = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m || line.trim().startsWith('#')) continue;
    let v = m[2];
    if (/^(".*"|'.*')$/.test(v)) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}
const env = process.env;
const bool = (v, d) => (v === undefined || v === '' ? d : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase()));

// "Today" for the Game Centre is the calendar day in this IANA timezone (admins schedule by local date).
function validTz(tz) {
  try { new Intl.DateTimeFormat('en-CA', { timeZone: tz }); return tz; } catch { return 'UTC'; }
}

export const config = {
  env: env.NODE_ENV || 'development',
  port: Number(env.PORT) || 4000,
  databaseUrl: env.DATABASE_URL,
  dbSsl: bool(env.DB_SSL, false),
  jwtSecret: env.JWT_SECRET,
  corsOrigins: (env.CORS_ORIGINS || 'http://localhost:5173').split(',').map((s) => s.trim()).filter(Boolean),
  allowRegistration: bool(env.ALLOW_REGISTRATION, true),
  // Secret invitation code required to create an administrator account. Empty = admin sign-up is closed.
  adminRegistrationToken: (env.ADMIN_REGISTRATION_TOKEN || '').trim(),
  trustProxy: env.TRUST_PROXY || '',
  gameTimezone: validTz(env.GAME_TIMEZONE || 'UTC'),
  minPlausibleMs: Number(env.MIN_PLAUSIBLE_MS) || 4000,
  // slack for network latency when enforcing the per-attempt time limit
  graceMs: 3000,
  tokenTtlSeconds: 7 * 24 * 3600,
  // Bulk question import (see lib/import and services/questionImport.js). Uploaded files are processed in memory
  // and never written to disk or the database.
  import: {
    maxFileBytes: Number(env.IMPORT_MAX_FILE_BYTES) || 5 * 1024 * 1024,
    maxQuestions: Number(env.IMPORT_MAX_QUESTIONS) || 500,
    maxPdfPages: Number(env.IMPORT_MAX_PDF_PAGES) || 200,
    // cap on decompressed document.xml inside a .docx (zip-bomb guard)
    maxDocxXmlBytes: 25 * 1024 * 1024,
    parseTimeoutMs: 30_000,
    // per administrator, per minute
    parsePerMinute: Number(env.IMPORT_PARSE_PER_MINUTE) || 20,
    commitPerMinute: Number(env.IMPORT_COMMIT_PER_MINUTE) || 20,
  },
};

export function assertConfig() {
  const problems = [];
  if (!config.databaseUrl) problems.push('DATABASE_URL is not set');
  if (!config.jwtSecret || config.jwtSecret.length < 16) problems.push('JWT_SECRET must be set to a long random string (16+ chars)');
  if (config.adminRegistrationToken && config.adminRegistrationToken.length < 24) problems.push('ADMIN_REGISTRATION_TOKEN must be at least 24 characters (or leave it empty to close admin sign-up)');
  if (problems.length) throw new Error(`Invalid configuration: ${problems.join('; ')}`);
}
