// The ONLY module the Game Centre UI uses to talk to the backend (see /backend).
// It never fabricates data: a failed request throws an ApiError and the UI shows
// an error state, never an invented challenge or leaderboard.

import { API_URL } from './config';

export class ApiError extends Error {
  constructor(message, { code = 'ERROR', status = 0 } = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

const TOKEN_KEY = 'qac.token';
const store = {
  get: () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } },
  set: (t) => { try { localStorage.setItem(TOKEN_KEY, t); } catch { /* storage blocked */ } },
  clear: () => { try { localStorage.removeItem(TOKEN_KEY); } catch { /* storage blocked */ } },
};
let memoryToken = null; // fallback when storage is blocked
export const getToken = () => store.get() || memoryToken;

// Keep the on-screen timer aligned with the server (database) clock.
let clockOffset = 0;
const sync = (res) => {
  const t = res?.serverNow ?? res?.attempt?.serverNow;
  if (typeof t === 'number' && t > 0) clockOffset = t - Date.now();
  return res;
};
export const serverNow = () => Date.now() + clockOffset;

async function request(method, path, body) {
  if (!API_URL) throw new ApiError('The Game Centre backend is not configured. Set VITE_QAC_API_URL.', { code: 'NOT_CONFIGURED' });
  const token = getToken();
  let res;
  try {
    res = await fetch(`${API_URL}/api${path}`, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError("We can't reach the Game Centre server right now. Check your connection and try again.", { code: 'NETWORK' });
  }
  let json = null;
  try { json = await res.json(); } catch { /* non-JSON error page */ }
  if (!res.ok) {
    // a failed admin sign-in must not sign out an unrelated member session
    if (res.status === 401 && token && !path.startsWith('/auth/admin/')) { store.clear(); memoryToken = null; }
    // the server says this account is not (or no longer) allowed: let the UI re-check the account's role
    if (res.status === 403 && path.startsWith('/admin/') && typeof window !== 'undefined') window.dispatchEvent(new Event('qac:forbidden'));
    throw new ApiError(json?.error?.message || `Request failed (${res.status}).`, { code: json?.error?.code || 'HTTP_ERROR', status: res.status });
  }
  return sync(json);
}

/** Raw-file upload with progress (fetch cannot report upload progress). Same auth and error conventions as request(). */
function upload(path, file, onProgress) {
  return new Promise((resolve, reject) => {
    if (!API_URL) { reject(new ApiError('The Game Centre backend is not configured. Set VITE_QAC_API_URL.', { code: 'NOT_CONFIGURED' })); return; }
    const token = getToken();
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_URL}/api${path}`);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded / e.total); };
    xhr.upload.onload = () => onProgress?.(1);
    xhr.onerror = () => reject(new ApiError("We can't reach the Game Centre server right now. Check your connection and try again.", { code: 'NETWORK' }));
    xhr.onabort = () => reject(new ApiError('The upload was cancelled.', { code: 'ABORTED' }));
    xhr.onload = () => {
      let json = null;
      try { json = JSON.parse(xhr.responseText); } catch { /* non-JSON error page */ }
      if (xhr.status >= 200 && xhr.status < 300) { resolve(sync(json)); return; }
      if (xhr.status === 403 && typeof window !== 'undefined') window.dispatchEvent(new Event('qac:forbidden'));
      reject(new ApiError(json?.error?.message || (xhr.status === 413 ? 'That file is too large.' : `Request failed (${xhr.status}).`), { code: json?.error?.code || 'HTTP_ERROR', status: xhr.status }));
    };
    xhr.send(file);
  });
}

const get = (p) => request('GET', p);
const post = (p, b) => request('POST', p, b ?? {});

export const gameApi = {
  /* ----- auth ----- */
  async register(input) { const r = await post('/auth/register', input); store.set(r.token); memoryToken = r.token; return r.user; },
  async login(input) { const r = await post('/auth/login', input); store.set(r.token); memoryToken = r.token; return r.user; },
  async adminLogin(input) { const r = await post('/auth/admin/login', input); store.set(r.token); memoryToken = r.token; return r.user; },
  async adminRegister(input) { const r = await post('/auth/admin/register', input); store.set(r.token); memoryToken = r.token; return r.user; },
  logout() { store.clear(); memoryToken = null; },
  hasToken: () => !!getToken(),
  async me() { return (await get('/auth/me')).user; },
  async updateProfile(input) { return (await request('PATCH', '/auth/me', input)).user; },

  /* ----- member ----- */
  getOverview: () => get('/game/overview'),
  getToday: () => get('/game/today'),
  listChallenges: async () => (await get('/game/challenges')).challenges,
  getLeaderboard: (challengeId) => get(`/game/challenges/${challengeId}/leaderboard`),
  startAttempt: (challengeId) => post(`/game/challenges/${challengeId}/attempts`),
  getActive: async (challengeId) => (await get(`/game/challenges/${challengeId}/attempts/active`)).active,
  submitAnswer: ({ attemptId, questionId, optionId }) => post(`/game/attempts/${attemptId}/answers`, { questionId, optionId }),
  getResult: async (challengeId) => (await get(`/game/challenges/${challengeId}/result`)).result,

  /* ----- admin (server enforces the admin role on every call) ----- */
  adminList: async () => (await get('/admin/challenges')).challenges,
  adminGet: (id) => get(`/admin/challenges/${id}`),
  adminCreate: (input) => post('/admin/challenges', input),
  adminUpdate: (id, input) => request('PUT', `/admin/challenges/${id}`, input),
  adminDelete: (id) => request('DELETE', `/admin/challenges/${id}`),
  adminPublish: (id) => post(`/admin/challenges/${id}/publish`),
  adminUnpublish: (id) => post(`/admin/challenges/${id}/unpublish`),
  adminClose: (id) => post(`/admin/challenges/${id}/close`),
  adminResults: (id) => get(`/admin/challenges/${id}/results`),
  adminAudit: async () => (await get('/admin/audit')).entries,

  /* ----- admin: bulk question import ----- */
  importConfig: () => get('/admin/imports/config'),
  importParse: (file, onProgress) => upload(`/admin/imports/parse?name=${encodeURIComponent(file.name)}`, file, onProgress),
  importPlan: (input) => post('/admin/imports/plan', input),
  importCommit: (input) => post('/admin/imports/commit', input),
};

/** Downscale a chosen image to a small square JPEG data-URL for the avatar. */
export function fileToAvatar(file, size = 96) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\/(png|jpe?g|webp)$/.test(file.type)) return reject(new Error('Choose a PNG, JPG or WebP image.'));
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const side = Math.min(img.width, img.height);
      c.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That image could not be read.')); };
    img.src = url;
  });
}
