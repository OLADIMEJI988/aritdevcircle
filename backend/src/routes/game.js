import { Router } from 'express';
import { wrap, requireUuid } from '../lib/http.js';
import { optionalAuth, requireAuth } from '../auth/middleware.js';
import * as overview from '../services/overview.js';
import * as attempts from '../services/attempts.js';
import { leaderboardFor } from '../services/leaderboard.js';

const r = Router();
r.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

r.get('/overview', optionalAuth, wrap(async (req, res) => res.json(await overview.overview(req.user?.id))));
r.get('/today', optionalAuth, wrap(async (req, res) => res.json(await overview.today(req.user?.id))));
r.get('/challenges', wrap(async (req, res) => res.json({ challenges: await overview.playedChallenges() })));
r.get('/history', optionalAuth, wrap(async (req, res) => res.json({ history: await overview.history(req.user?.id, 50) })));

r.get('/challenges/:id/leaderboard', optionalAuth, wrap(async (req, res) =>
  res.json(await leaderboardFor(requireUuid(req.params.id), req.user?.id))));

r.post('/challenges/:id/attempts', requireAuth, wrap(async (req, res) =>
  res.status(201).json(await attempts.start(req.user.id, requireUuid(req.params.id)))));
r.get('/challenges/:id/attempts/active', requireAuth, wrap(async (req, res) =>
  res.json({ active: await attempts.active(req.user.id, requireUuid(req.params.id)) })));
r.post('/attempts/:id/answers', requireAuth, wrap(async (req, res) => {
  const { questionId, optionId } = req.body || {};
  res.json(await attempts.answer(req.user.id, requireUuid(req.params.id), { questionId: requireUuid(questionId, 'questionId'), optionId: requireUuid(optionId, 'optionId') }));
}));
r.get('/challenges/:id/result', requireAuth, wrap(async (req, res) =>
  res.json({ result: await attempts.result(req.user.id, requireUuid(req.params.id)) })));

export default r;
