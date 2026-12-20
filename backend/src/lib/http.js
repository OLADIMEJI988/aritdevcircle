export class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
export const badRequest = (m, code = 'BAD_REQUEST', d) => new HttpError(400, code, m, d);
export const unauthorized = (m = 'Please sign in.') => new HttpError(401, 'UNAUTHENTICATED', m);
export const forbidden = (m = 'You do not have access to this.') => new HttpError(403, 'FORBIDDEN', m);
export const notFound = (m = 'Not found.') => new HttpError(404, 'NOT_FOUND', m);
export const conflict = (m, code = 'CONFLICT') => new HttpError(409, code, m);

export const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v) => typeof v === 'string' && UUID.test(v);
export function requireUuid(v, what = 'id') {
  if (!isUuid(v)) throw badRequest(`Invalid ${what}.`, 'BAD_ID');
  return v;
}

// tiny in-memory rate limiter (per process). Use a shared store if you scale horizontally.
export function rateLimit({ windowMs, max, key }) {
  const hits = new Map();
  return (req, res, next) => {
    const k = key(req);
    const now = Date.now();
    const arr = (hits.get(k) || []).filter((t) => now - t < windowMs);
    if (arr.length >= (typeof max === 'function' ? max() : max)) { // max may be a function so limits can be tuned without a restart
      res.set('Retry-After', String(Math.ceil(windowMs / 1000)));
      return next(new HttpError(429, 'RATE_LIMITED', 'Too many attempts. Please wait a moment and try again.'));
    }
    arr.push(now);
    hits.set(k, arr);
    if (hits.size > 5000) for (const [kk, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(kk);
    return next();
  };
}
