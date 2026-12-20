// Applies database/schema.sql (and, if the database allows it, the optional database/triggers.sql)
// to an EMPTY database. Safe to re-run: it does nothing if the tables already exist.
// Tip (Neon): run this with the DIRECT connection string (the host without "-pooler").
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { assertConfig } from '../src/config.js';
import { getPool, closePool } from '../src/db.js';

const read = (name) => readFileSync(fileURLToPath(new URL(`../database/${name}`, import.meta.url)), 'utf8');

// database/migrations/*.sql are idempotent (IF NOT EXISTS), so they are safe on new and existing databases alike.
async function applyMigrations(pool) {
  const dir = fileURLToPath(new URL('../database/migrations/', import.meta.url));
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) {
    await pool.query(readFileSync(dir + f, 'utf8'));
    console.log(`Migration ${f} applied.`);
  }
}

async function main() {
  assertConfig();
  const pool = getPool();
  const { rows } = await pool.query(`SELECT to_regclass('public.gc_challenges') AS t`);
  if (rows[0].t) {
    console.log('Game Centre tables already exist; checking for newer migrations.');
    await applyMigrations(pool);
    return;
  }
  // a script with no parameters is sent as one multi-statement batch and runs atomically
  await pool.query(read('schema.sql'));
  console.log('Schema applied. The Game Centre is empty and ready.');
  try {
    await pool.query(read('triggers.sql'));
    console.log('Optional database triggers installed.');
  } catch (e) {
    console.warn(`Optional triggers were skipped (${e.message}). The API enforces the same rules, so this is fine.`);
  }
  await applyMigrations(pool);
}

try { await main(); } catch (e) { console.error(e.message); process.exitCode = 1; } finally { await closePool(); }
