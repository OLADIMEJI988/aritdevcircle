import { verifyToken } from './token.js';
import { query } from '../db.js';
import { forbidden, unauthorized } from '../lib/http.js';

async function loadUser(req) {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Bearer ')) return null;
  const payload = verifyToken(h.slice(7));
  if (!payload) return null;
  const { rows } = await query('SELECT id, email, display_name, avatar_url, role FROM gc_users WHERE id = $1', [payload.sub]);
  return rows[0] || null;
}

/** Attaches req.user when a valid token is present; never rejects. */
export async function optionalAuth(req, res, next) {
  try { req.user = await loadUser(req); next(); } catch (e) { next(e); }
}

export async function requireAuth(req, res, next) {
  try {
    req.user = await loadUser(req);
    if (!req.user) throw unauthorized();
    next();
  } catch (e) { next(e); }
}

export async function requireAdmin(req, res, next) {
  try {
    req.user = await loadUser(req);
    if (!req.user) throw unauthorized();
    if (req.user.role !== 'admin') throw forbidden('Administrator access required.');
    next();
  } catch (e) { next(e); }
}
