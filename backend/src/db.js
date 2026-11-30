import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { config } from './config.js';

export const uuid = () => randomUUID();

// Result typing: bigint (count(*), row_number()) -> number, date -> 'YYYY-MM-DD' string (no timezone shifting).
// timestamptz columns come back as JS Date objects (exact instants).
pg.types.setTypeParser(20, (v) => Number(v));
pg.types.setTypeParser(1082, (v) => v);

let pool;
export function getPool() {
  if (!pool) {
    pool = new pg.Pool({
      connectionString: config.databaseUrl,
      // Neon/Render need TLS. sslmode=... in DATABASE_URL is honoured; DB_SSL=true forces it.
      ssl: config.dbSsl ? { rejectUnauthorized: false } : undefined,
      max: 10,
      idleTimeoutMillis: 30_000,
      // a suspended Neon database needs a few seconds to wake on the first query
      connectionTimeoutMillis: 30_000,
      keepAlive: true,
    });
    // An idle connection can be dropped by the server (e.g. Neon suspending its compute).
    // Without this handler that would crash the whole process; pg discards the dead client itself.
    pool.on('error', (err) => console.warn(`Idle database connection dropped: ${err.message}`));
  }
  return pool;
}

const TRANSIENT = new Set(['57P01', '57P02', '57P03', '08000', '08003', '08006', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE']);
const isReadOnly = (text) => /^\s*(select|with)\b/i.test(text);

/** Single statement on the pool. Read-only statements are retried once if the connection was dropped. */
export async function query(text, params) {
  try {
    return await getPool().query(text, params);
  } catch (e) {
    if (isReadOnly(text) && TRANSIENT.has(e.code)) return getPool().query(text, params);
    throw e;
  }
}

/**
 * Run fn(client) in a transaction (READ COMMITTED). `client.lock(name)` takes a
 * transaction-scoped advisory lock, released automatically at COMMIT/ROLLBACK
 * (so it also works through Neon's pooled connection string).
 */
export async function tx(fn) {
  const conn = await getPool().connect();
  const client = {
    query: (text, params) => conn.query(text, params),
    lock: async (name) => { await conn.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`qac:${name}`]); },
  };
  let broken = false;
  try {
    await conn.query('BEGIN');
    const out = await fn(client);
    await conn.query('COMMIT');
    return out;
  } catch (e) {
    try { await conn.query('ROLLBACK'); } catch { broken = true; }
    throw e;
  } finally {
    conn.release(broken);
  }
}

export async function closePool() {
  if (pool) { await pool.end(); pool = undefined; }
}

/** Database clock in epoch ms (single source of truth for timing). */
export async function dbNow(client = { query }) {
  const { rows } = await client.query('SELECT clock_timestamp() AS t');
  return rows[0].t.getTime();
}

/** True for a unique-key violation; `key` is matched against the constraint/index name. */
export const isDuplicate = (e, key) => e && e.code === '23505' && (!key || String(e.constraint || '').includes(key));
/** True for CHECK-constraint failures and for errors raised by the optional triggers. */
export const isCheckViolation = (e) => e && (e.code === '23514' || e.code === 'P0001');
