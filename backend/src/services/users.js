import { query, uuid, isDuplicate } from '../db.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import { signToken } from '../auth/token.js';
import { badRequest, conflict, forbidden, notFound, HttpError } from '../lib/http.js';
import { config } from '../config.js';
import { createHash, timingSafeEqual } from 'node:crypto';
import { audit } from './audit.js';

export const publicUser = (u) => ({
  id: u.id, email: u.email, displayName: u.display_name, avatarUrl: u.avatar_url || null, role: u.role,
});

export function cleanEmail(email) {
  const e = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) || e.length > 254) throw badRequest('Enter a valid email address.', 'BAD_EMAIL');
  return e;
}
export function cleanName(name) {
  const n = String(name || '').replace(/\s+/g, ' ').trim();
  if (n.length < 2 || n.length > 24) throw badRequest('Display name must be 2–24 characters.', 'BAD_NAME');
  return n;
}
export function cleanPassword(p) {
  if (typeof p !== 'string' || p.length < 8 || p.length > 128) throw badRequest('Password must be 8–128 characters.', 'BAD_PASSWORD');
  return p;
}
function cleanAvatar(a) {
  if (a === null || a === '') return null;
  if (typeof a !== 'string' || a.length > 60000 || !/^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/.test(a)) {
    throw badRequest('That image could not be used.', 'BAD_AVATAR');
  }
  return a;
}

function mapUniqueError(e) {
  if (isDuplicate(e, 'email')) return conflict('An account with that email already exists.', 'EMAIL_TAKEN');
  if (isDuplicate(e, 'display_name')) return conflict('That display name is already taken.', 'NAME_TAKEN');
  return e;
}

export async function createUser({ email, displayName, password, role = 'member' }) {
  const hash = await hashPassword(cleanPassword(password));
  try {
    const id = uuid();
    await query(
      `INSERT INTO gc_users (id, email, display_name, password_hash, role) VALUES ($1,$2,$3,$4,$5)`,
      [id, cleanEmail(email), cleanName(displayName), hash, role]);
    const { rows } = await query('SELECT id, email, display_name, avatar_url, role FROM gc_users WHERE id = $1', [id]);
    return rows[0];
  } catch (e) { throw mapUniqueError(e); }
}

export async function register(input) {
  if (!config.allowRegistration) throw new HttpError(403, 'REGISTRATION_CLOSED', 'New accounts are not being accepted right now.');
  const user = await createUser({ ...input, role: 'member' });
  return { user: publicUser(user), token: signToken(user.id) };
}

/** Verifies email + password and returns the full user row. Same error whether the email or the password is wrong. */
async function authenticate({ email, password }) {
  const { rows } = await query('SELECT * FROM gc_users WHERE email = $1', [String(email || '').trim().toLowerCase()]);
  const u = rows[0];
  // verify even when the user is missing to keep timing uniform
  const ok = await verifyPassword(String(password || ''), u ? u.password_hash : 'scrypt$16384$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAA');
  if (!u || !ok) throw new HttpError(401, 'BAD_CREDENTIALS', 'Incorrect email or password.');
  return u;
}

export async function login(input) {
  const u = await authenticate(input);
  await query('UPDATE gc_users SET last_login_at = clock_timestamp() WHERE id = $1', [u.id]);
  return { user: publicUser(u), token: signToken(u.id) };
}

/** Constant-time comparison of the supplied invitation code with ADMIN_REGISTRATION_TOKEN (hashed so lengths match). */
function inviteCodeMatches(code) {
  const sha = (v) => createHash('sha256').update(String(v)).digest();
  return timingSafeEqual(sha(code ?? ''), sha(config.adminRegistrationToken));
}

/**
 * Admin sign-up. Only works when ADMIN_REGISTRATION_TOKEN is configured on the server AND the caller supplies it.
 * The role is fixed to 'admin' here and is never read from the request body. The code is checked before any
 * password hashing or database work, and an existing (member) account can never be upgraded through this path.
 */
export async function registerAdmin({ inviteCode, ...input }) {
  if (!config.adminRegistrationToken) throw notFound('Not found.'); // closed: behave as if the endpoint does not exist
  if (typeof inviteCode !== 'string' || !inviteCodeMatches(inviteCode.trim())) {
    throw forbidden('That access code is not valid.');
  }
  const user = await createUser({ email: input.email, displayName: input.displayName, password: input.password, role: 'admin' });
  try { await audit({ query }, user.id, 'admin.register', 'user', user.id, { email: user.email }); }
  catch (e) { console.error('Could not write audit entry for admin registration:', e.message); }
  return { user: publicUser(user), token: signToken(user.id) };
}

/** Admin sign-in: a correct password for a non-admin account is rejected exactly like a wrong password and no token is issued. */
export async function loginAdmin(input) {
  const u = await authenticate(input);
  if (u.role !== 'admin') throw new HttpError(401, 'BAD_CREDENTIALS', 'Incorrect email or password.');
  await query('UPDATE gc_users SET last_login_at = clock_timestamp() WHERE id = $1', [u.id]);
  return { user: publicUser(u), token: signToken(u.id) };
}

export async function updateProfile(userId, { displayName, avatarUrl }) {
  const sets = [], vals = [];
  if (displayName !== undefined) { vals.push(cleanName(displayName)); sets.push(`display_name = $${vals.length}`); }
  if (avatarUrl !== undefined) { vals.push(cleanAvatar(avatarUrl)); sets.push(`avatar_url = $${vals.length}`); }
  if (!sets.length) throw badRequest('Nothing to update.');
  vals.push(userId);
  try {
    await query(`UPDATE gc_users SET ${sets.join(', ')} WHERE id = $${vals.length}`, vals);
    const { rows } = await query('SELECT id, email, display_name, avatar_url, role FROM gc_users WHERE id = $1', [userId]);
    return publicUser(rows[0]);
  } catch (e) { throw mapUniqueError(e); }
}
