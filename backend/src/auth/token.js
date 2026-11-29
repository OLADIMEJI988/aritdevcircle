// Minimal HS256 JWT (no dependency). Tokens carry only the user id; role is
// always re-read from the database so revoking admin takes effect immediately.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';

const b64 = (b) => Buffer.from(b).toString('base64url');
const sign = (data) => createHmac('sha256', config.jwtSecret).update(data).digest();

export function signToken(userId) {
  const head = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const body = b64(JSON.stringify({ sub: userId, iat: now, exp: now + config.tokenTtlSeconds }));
  return `${head}.${body}.${sign(`${head}.${body}`).toString('base64url')}`;
}

export function verifyToken(token) {
  try {
    const [h, b, s] = String(token).split('.');
    if (!h || !b || !s) return null;
    const expected = sign(`${h}.${b}`);
    const given = Buffer.from(s, 'base64url');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    if (JSON.parse(Buffer.from(h, 'base64url').toString()).alg !== 'HS256') return null;
    const payload = JSON.parse(Buffer.from(b, 'base64url').toString());
    if (!payload.sub || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}
