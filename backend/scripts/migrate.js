// Applies database/schema.sql (and, if the database allows it, the optional database/triggers.sql)
// to an EMPTY database. Safe to re-run: it does nothing if the tables already exist.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { assertConfig } from '../src/config.js';
import { getPool, closePool } from '../src/db.js';
import { splitSql } from '../src/lib/sql.js';

const read = (name) => readFileSync(fileURLToPath(new URL(`../database/${name}`, import.meta.url)), 'utf8');

async function main() {
  assertConfig();
  const pool = getPool();
  const [exists] = await pool.query(
    `SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'gc_challenges'`);
  if (Number(exists[0].n) > 0) {
    console.log('Game Centre tables already exist; nothing to do.');
    return;
  }
  for (const stmt of splitSql(read('schema.sql'))) await pool.query(stmt);
  console.log('Schema applied. The Game Centre is empty and ready.');
  try {
    for (const stmt of splitSql(read('triggers.sql'))) await pool.query(stmt);
    console.log('Optional database triggers installed.');
  } catch (e) {
    console.warn(`Optional triggers were skipped (${e.message}). The API enforces the same rules, so this is fine.`);
  }
}

try { await main(); } catch (e) { console.error(e.message); process.exitCode = 1; } finally { await closePool(); }
