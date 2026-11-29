import mysql from 'mysql2/promise';
import { createHash, randomUUID } from 'node:crypto';
import { config } from './config.js';

export const uuid = () => randomUUID();

/**
 * All SQL in the services is written with numbered placeholders ($1, $2 ...), which may
 * repeat. MySQL/MariaDB wants positional "?", so expand them (duplicating values) here.
 */
function compile(text, params = []) {
  const values = [];
  const sql = text.replace(/\$(\d+)/g, (_, n) => {
    values.push(params[Number(n) - 1]);
    return '?';
  });
  return [sql, values];
}

// DATE columns -> 'YYYY-MM-DD' strings (no timezone shifting), TINYINT(1) -> boolean.
// DATETIME columns are stored in UTC and parsed as UTC (timezone: 'Z').
const typeCast = (field, next) => {
  if (field.type === 'DATE') return field.string();
  if (field.type === 'TINY' && field.length === 1) { const v = field.string(); return v === null ? null : v === '1'; }
  return next();
};

let pool;
export function getPool() {
  if (!pool) {
    pool = mysql.createPool({
      uri: config.databaseUrl,
      ssl: config.dbSsl ? { rejectUnauthorized: false } : undefined,
      connectionLimit: 10,
      timezone: 'Z',
      charset: 'utf8mb4',
      typeCast,
      multipleStatements: false,
    });
    pool.pool.on('connection', (conn) => conn.query("SET time_zone = '+00:00'"));
  }
  return pool;
}

/** Wraps a mysql2 connection/pool so callers get pg-style `{ rows }` results. */
function wrap(target) {
  return {
    async query(text, params) {
      const [sql, values] = compile(text, params);
      const [res] = await target.query(sql, values);
      if (Array.isArray(res)) return { rows: res, affectedRows: res.length };
      return { rows: [], affectedRows: res.affectedRows, insertId: res.insertId };
    },
  };
}

export const query = (text, params) => wrap(getPool()).query(text, params);

/**
 * Run fn(client) in a transaction (READ COMMITTED). `client.lock(name)` takes a
 * named database lock that is released when the transaction ends.
 */
export async function tx(fn) {
  const conn = await getPool().getConnection();
  const held = [];
  const client = wrap(conn);
  client.lock = async (name) => {
    const key = `qac:${createHash('sha1').update(String(name)).digest('hex')}`.slice(0, 60);
    const [rows] = await conn.query('SELECT GET_LOCK(?, 15) AS got', [key]);
    if (rows[0].got !== 1) throw new Error('Could not obtain a database lock; please retry.');
    held.push(key);
  };
  try {
    await conn.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
    await conn.beginTransaction();
    const out = await fn(client);
    await conn.commit();
    return out;
  } catch (e) {
    try { await conn.rollback(); } catch { /* ignore */ }
    throw e;
  } finally {
    for (const k of held) { try { await conn.query('SELECT RELEASE_LOCK(?)', [k]); } catch { /* ignore */ } }
    conn.release();
  }
}

export async function closePool() {
  if (pool) { await pool.end(); pool = undefined; }
}

/** Database clock in epoch ms (single source of truth for timing). */
export async function dbNow(client = { query }) {
  const { rows } = await client.query('SELECT UTC_TIMESTAMP(3) AS t');
  return rows[0].t.getTime();
}

/** True for a unique-key violation; `key` is matched against the index name in the message. */
export const isDuplicate = (e, key) => e && e.code === 'ER_DUP_ENTRY' && (!key || String(e.sqlMessage).includes(key));
/** True for CHECK-constraint failures and for errors raised by the optional triggers. */
export const isCheckViolation = (e) => e && (e.code === 'ER_CONSTRAINT_FAILED' || e.code === 'ER_CHECK_CONSTRAINT_VIOLATED' || e.code === 'ER_SIGNAL_EXCEPTION');
