// Game Centre frontend configuration. There is NO game data here: everything
// (challenges, questions, leaderboards, history) comes from the backend API.

// Base URL of the Game Centre backend (see /backend). Set VITE_QAC_API_URL in your
// frontend host's environment. In development it defaults to the local backend.
export const API_URL = (import.meta.env?.VITE_QAC_API_URL ?? (import.meta.env?.DEV ? 'http://localhost:4000' : '')).replace(/\/$/, '');

export const ROUTES = {
  home: '/game-centre',
  play: '/game-centre/play',
  results: (challengeId) => `/game-centre/results${challengeId ? `/${challengeId}` : ''}`,
  leaderboard: (challengeId) => `/game-centre/leaderboard${challengeId ? `/${challengeId}` : ''}`,
  admin: '/game-centre/admin',
};
