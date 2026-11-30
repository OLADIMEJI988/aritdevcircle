import { Router } from 'express';
import { wrap, rateLimit } from '../lib/http.js';
import { requireAuth } from '../auth/middleware.js';
import * as users from '../services/users.js';

const r = Router();
// Admin entry points: stricter, keyed by IP only (an attacker can vary the email, so it must not be part of the key).
const adminRegisterLimiter = rateLimit({ windowMs: 15 * 60_000, max: 5, key: (req) => `admin-reg:${req.ip}` });
const adminLoginLimiter = rateLimit({ windowMs: 15 * 60_000, max: 10, key: (req) => `admin-login:${req.ip}` });
const limiter = rateLimit({ windowMs: 60_000, max: 12, key: (req) => `${req.ip}:${String(req.body?.email || '').toLowerCase()}` });

r.post('/register', limiter, wrap(async (req, res) => res.status(201).json(await users.register(req.body || {}))));
r.post('/login', limiter, wrap(async (req, res) => res.json(await users.login(req.body || {}))));
r.post('/admin/register', adminRegisterLimiter, wrap(async (req, res) => res.status(201).json(await users.registerAdmin(req.body || {}))));
r.post('/admin/login', adminLoginLimiter, wrap(async (req, res) => res.json(await users.loginAdmin(req.body || {}))));
r.get('/me', requireAuth, (req, res) => res.json({ user: users.publicUser(req.user) }));
r.patch('/me', requireAuth, wrap(async (req, res) => res.json({ user: await users.updateProfile(req.user.id, req.body || {}) })));

export default r;
