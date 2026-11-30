// Game Centre frontend configuration. There is NO game data here: everything
// (challenges, questions, leaderboards, history) comes from the backend API.

// Base URL of the Game Centre backend (see /backend). Set VITE_QAC_API_URL in your
// frontend host's environment. In development it defaults to the local backend.
export const API_URL = (import.meta.env?.VITE_QAC_API_URL ?? (import.meta.env?.DEV ? 'http://localhost:4000' : '')).replace(/\/$/, '');

// Hidden admin entry point. This is obscurity only (the slug ships in the JS bundle); real protection is the
// server-side admin check plus the invitation code required to register. Override per deployment with
// VITE_QAC_ADMIN_PATH (letters, digits, hyphens; 8+ chars). The old /game-centre/admin no longer exists.
const DEFAULT_ADMIN_SLUG = 'qac-ops-k7m2x9vq4d';
const RESERVED = new Set(['game-centre', 'hackathon', 'rules', 'challenges', 'resume', 'positioning', 'design', 'pathways', 'admin', 'api', 'login']);
const requested = String(import.meta.env?.VITE_QAC_ADMIN_PATH ?? '').trim().replace(/^\/+|\/+$/g, '');
const ADMIN_SLUG = /^[A-Za-z0-9-]{8,64}$/.test(requested) && !RESERVED.has(requested.toLowerCase()) ? requested : DEFAULT_ADMIN_SLUG;
export const ADMIN_ENTRY_PATH = `/${ADMIN_SLUG}`;

export const ROUTES = {
  home: '/game-centre',
  play: '/game-centre/play',
  results: (challengeId) => `/game-centre/results${challengeId ? `/${challengeId}` : ''}`,
  leaderboard: (challengeId) => `/game-centre/leaderboard${challengeId ? `/${challengeId}` : ''}`,
  admin: ADMIN_ENTRY_PATH,
};
