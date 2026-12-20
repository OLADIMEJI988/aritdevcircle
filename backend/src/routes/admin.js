import { Router } from 'express';
import { wrap, requireUuid } from '../lib/http.js';
import { requireAdmin } from '../auth/middleware.js';
import * as ch from '../services/challenges.js';
import importRoutes from './adminImports.js';

const r = Router();
r.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
r.use(requireAdmin); // every admin route requires a signed-in user whose role is "admin" in the database

r.use('/imports', importRoutes); // bulk question import (still behind requireAdmin above)

r.get('/challenges', wrap(async (req, res) => res.json({ challenges: await ch.adminList() })));
r.post('/challenges', wrap(async (req, res) => res.status(201).json(await ch.create(req.user.id, req.body))));
r.get('/challenges/:id', wrap(async (req, res) => res.json(await ch.adminGet(requireUuid(req.params.id)))));
r.put('/challenges/:id', wrap(async (req, res) => res.json(await ch.update(req.user.id, requireUuid(req.params.id), req.body))));
r.delete('/challenges/:id', wrap(async (req, res) => res.json(await ch.remove(req.user.id, requireUuid(req.params.id)))));
r.post('/challenges/:id/publish', wrap(async (req, res) => res.json(await ch.publish(req.user.id, requireUuid(req.params.id)))));
r.post('/challenges/:id/unpublish', wrap(async (req, res) => res.json(await ch.unpublish(req.user.id, requireUuid(req.params.id)))));
r.post('/challenges/:id/close', wrap(async (req, res) => res.json(await ch.closeNow(req.user.id, requireUuid(req.params.id)))));
r.get('/challenges/:id/results', wrap(async (req, res) => res.json(await ch.adminResults(requireUuid(req.params.id)))));
r.get('/audit', wrap(async (req, res) => res.json({ entries: await ch.recentAudit() })));

export default r;
