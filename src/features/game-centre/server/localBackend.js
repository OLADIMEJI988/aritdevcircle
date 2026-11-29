// LOCAL BACKEND (preview mode).
//
// This app has no server, so this module plays the role of one. It owns every
// rule that decides the competition: which challenge is live, when an attempt
// starts and ends, how answers are graded, who may play, and how the board is
// ranked. The UI only ever talks to it through ../api.js and never sees correct
// answers or computes a time/score itself.
//
// It persists to `storage` (localStorage in the browser). That means data is
// per-browser and a determined user can edit it with devtools; see README.md
// for exactly what is and is not protected, and how to swap this file for a
// real API without touching the UI.

import { QAC } from '../config';
import {
  addDays, dayKeyFor, dayNumber, dayWindow, isValidDayKey,
} from '../lib/time';
import { buildLeaderboard, computeStreaks, isQualified } from '../lib/ranking';
import { QUESTION_BANK } from './questionBank';
import { sampleEntriesFor } from './sampleParticipants';
import { hash, permutation, uid } from './random';

const STORE_KEY = 'qac.game-centre.v1';
const SEAL_SALT = 'qac|seal|v1';

export class QacError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'QacError';
    this.code = code;
  }
}

export function createMemoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
  };
}

export function createBackend({ storage, now = () => Date.now(), adminCode = QAC.ADMIN_CODE } = {}) {
  const store = storage || createMemoryStorage();

  /* ------------------------------ persistence ----------------------------- */
  const empty = () => ({ v: 1, players: {}, challenges: {}, attempts: {}, index: {} });
  function load() {
    try {
      const raw = store.getItem(STORE_KEY);
      if (raw) {
        const s = JSON.parse(raw);
        if (s && s.v === 1) return s;
      }
    } catch { /* corrupted or unavailable: start clean */ }
    return empty();
  }
  function save(state) {
    try { store.setItem(STORE_KEY, JSON.stringify(state)); } catch { /* quota / private mode */ }
  }

  /* ------------------------------- challenges ----------------------------- */
  function rotationFor(dateKey) {
    const item = QUESTION_BANK[((dayNumber(dateKey) % QUESTION_BANK.length) + QUESTION_BANK.length) % QUESTION_BANK.length];
    const id = `auto-${dateKey}`;
    return {
      id, dateKey, source: 'rotation',
      title: item.title, topic: item.topic, description: item.description,
      ...dayWindow(dateKey),
      questions: item.questions.map((x, i) => ({
        id: `${id}-q${i + 1}`, text: x.text, options: x.options, correctIndex: x.answer, explanation: x.explanation,
      })),
    };
  }

  function challengeFor(state, dateKey) {
    const custom = Object.values(state.challenges).find((c) => c.dateKey === dateKey);
    return custom ? { ...custom, ...dayWindow(dateKey), source: 'admin' } : rotationFor(dateKey);
  }

  const publicChallenge = (c) => ({
    id: c.id, dateKey: c.dateKey, title: c.title, topic: c.topic, description: c.description,
    questionCount: c.questions.length, startsAt: c.startsAt, endsAt: c.endsAt, source: c.source,
  });

  /* -------------------------------- attempts ------------------------------ */
  function seal(a) {
    const ans = a.answers.map((x) => `${x.questionId}:${x.originalIndex}:${x.answeredAt}`).join('|');
    return hash([a.id, a.playerId, a.challengeId, a.startedAt, a.finishedAt, a.durationMs, a.score, a.status, ans, SEAL_SALT].join('~')).toString(36);
  }
  const intact = (a) => a.status === 'in_progress' || a.seal === seal(a);

  function grade(challenge, attempt) {
    return challenge.questions.reduce(
      (n, q, i) => n + (attempt.answers[i] && attempt.answers[i].originalIndex === q.correctIndex ? 1 : 0), 0);
  }

  function finalize(state, attempt, challenge, t, { timedOut = false } = {}) {
    attempt.score = grade(challenge, attempt);
    attempt.total = challenge.questions.length;
    if (timedOut) {
      attempt.status = 'expired';
      attempt.finishedAt = attempt.startedAt + QAC.MAX_ATTEMPT_MS;
      attempt.durationMs = null;
    } else {
      attempt.finishedAt = t;
      attempt.durationMs = t - attempt.startedAt; // measured here, never supplied by the client
      attempt.status = attempt.durationMs < QAC.MIN_PLAUSIBLE_MS ? 'invalid' : 'completed';
    }
    attempt.qualified = isQualified(attempt);
    attempt.seal = seal(attempt);
    return attempt;
  }

  /** Lazily closes an open attempt that has run past the allowed time. */
  function settle(state, attempt) {
    if (attempt && attempt.status === 'in_progress' && now() - attempt.startedAt > QAC.MAX_ATTEMPT_MS) {
      const challenge = challengeFor(state, attempt.dateKey);
      finalize(state, attempt, challenge, now(), { timedOut: true });
      save(state);
    }
    return attempt;
  }

  const attemptOf = (state, playerId, dateKey) => {
    const id = state.index[`${playerId}:${dateKey}`];
    return id ? settle(state, state.attempts[id]) : null;
  };

  function serveQuestion(challenge, attempt, idx) {
    const q = challenge.questions[idx];
    const perm = permutation(`${attempt.seed}|${q.id}`, q.options.length);
    return { id: q.id, index: idx, total: challenge.questions.length, text: q.text, options: perm.map((o) => q.options[o]) };
  }

  function publicAttempt(a) {
    if (!a) return null;
    const done = a.status !== 'in_progress';
    return {
      id: a.id, status: a.status, startedAt: a.startedAt, answeredCount: a.answers.length,
      total: a.total || QAC.QUESTIONS_PER_CHALLENGE,
      ...(done ? { finishedAt: a.finishedAt, durationMs: a.durationMs, score: a.score, qualified: intact(a) && a.qualified } : {}),
    };
  }

  /* ------------------------------ leaderboard ----------------------------- */
  function entriesFor(state, dateKey) {
    const challenge = challengeFor(state, dateKey);
    const real = Object.values(state.attempts)
      .filter((a) => a.dateKey === dateKey && a.challengeId === challenge.id)
      .map((a) => settle(state, a))
      .filter((a) => a.status !== 'in_progress')
      .map((a) => {
        const p = state.players[a.playerId] || {};
        const ok = intact(a);
        return {
          playerId: a.playerId, name: p.name || 'Member', avatarUrl: p.avatarUrl || null, sample: false,
          score: a.score, total: a.total,
          status: ok ? a.status : 'invalid', // tampered records are never ranked
          durationMs: a.durationMs, finishedAt: a.finishedAt,
        };
      });
    return [...real, ...sampleEntriesFor(dateKey, now())];
  }

  function leaderboardFor(state, dateKey, viewerId) {
    const challenge = challengeFor(state, dateKey);
    const { ranked, unranked } = buildLeaderboard(entriesFor(state, dateKey));
    const strip = (e) => ({
      rank: e.rank, playerId: e.playerId, name: e.name, avatarUrl: e.avatarUrl, sample: e.sample,
      score: e.score, total: e.total, status: e.status, durationMs: e.durationMs, finishedAt: e.finishedAt,
      isYou: e.playerId === viewerId,
    });
    const r = ranked.map(strip);
    const u = unranked.map(strip);
    const you = [...r, ...u].find((e) => e.isYou) || null;
    return {
      serverNow: now(), dateKey, challenge: publicChallenge(challenge),
      ranked: r, unranked: u,
      participantCount: r.length + u.length, qualifiedCount: r.length,
      you, hasSamples: [...r, ...u].some((e) => e.sample),
    };
  }

  /* --------------------------------- stats -------------------------------- */
  function statsFor(state, playerId, today) {
    const mine = Object.values(state.attempts)
      .filter((a) => a.playerId === playerId)
      .map((a) => settle(state, a))
      .filter((a) => a.status !== 'in_progress' && intact(a));
    const perfect = mine.filter((a) => a.qualified);
    const days = mine.map((a) => a.dateKey);
    const { current, best } = computeStreaks(days, today, addDays);
    const bestTimeMs = perfect.length ? Math.min(...perfect.map((a) => a.durationMs)) : null;
    let bestRank = null;
    for (const a of mine.filter((x) => x.qualified)) {
      const lb = leaderboardFor(state, a.dateKey, playerId);
      if (lb.you && lb.you.rank && (bestRank == null || lb.you.rank < bestRank)) bestRank = lb.you.rank;
    }
    return {
      played: mine.length, perfect: perfect.length, bestTimeMs, bestRank,
      streak: current, bestStreak: best,
      averageScore: mine.length ? Math.round((mine.reduce((s, a) => s + a.score, 0) / mine.length) * 10) / 10 : null,
    };
  }

  function dayRow(state, dateKey, playerId) {
    const joinedAt = state.players[playerId]?.createdAt || null;
    const challenge = challengeFor(state, dateKey);
    const lb = leaderboardFor(state, dateKey, playerId);
    const a = attemptOf(state, playerId, dateKey);
    const mineDone = a && a.status !== 'in_progress';
    const top = lb.ranked[0] || null;
    return {
      dateKey, challenge: publicChallenge(challenge),
      mine: mineDone ? {
        status: intact(a) ? a.status : 'invalid', score: a.score, total: a.total, durationMs: a.durationMs,
        rank: lb.you ? lb.you.rank : null, qualified: intact(a) && !!a.qualified,
      } : (a ? { status: 'in_progress' } : (joinedAt && challenge.endsAt <= joinedAt ? { status: 'before_join' } : null)),
      winner: top ? { name: top.name, avatarUrl: top.avatarUrl, durationMs: top.durationMs } : null,
      participantCount: lb.participantCount,
    };
  }

  /* ================================ PUBLIC API =========================== */
  const api = {
    /* ---- players ---- */
    getPlayer(playerId) {
      const p = load().players[playerId];
      return p ? { ...p } : null;
    },

    saveProfile({ playerId, name, avatarUrl }) {
      const clean = String(name || '').replace(/\s+/g, ' ').trim();
      if (clean.length < 2 || clean.length > 24) throw new QacError('BAD_NAME', 'Display name must be 2–24 characters.');
      if (avatarUrl && (typeof avatarUrl !== 'string' || !/^data:image\/(png|jpe?g|webp);base64,/.test(avatarUrl) || avatarUrl.length > 60000)) {
        throw new QacError('BAD_AVATAR', 'That image could not be used.');
      }
      const state = load();
      const taken = Object.values(state.players).some((p) => p.id !== playerId && p.name.toLowerCase() === clean.toLowerCase());
      if (taken) throw new QacError('NAME_TAKEN', 'That display name is already taken.');
      const id = playerId && state.players[playerId] ? playerId : uid('p_');
      const prev = state.players[id];
      state.players[id] = { id, name: clean, avatarUrl: avatarUrl === undefined ? (prev?.avatarUrl || null) : (avatarUrl || null), createdAt: prev?.createdAt || now() };
      save(state);
      return { ...state.players[id] };
    },

    /* ---- today ---- */
    getToday(playerId) {
      const state = load();
      const t = now();
      const dateKey = dayKeyFor(t);
      const challenge = challengeFor(state, dateKey);
      const attempt = playerId ? attemptOf(state, playerId, dateKey) : null;
      let status = 'available';
      if (attempt) status = attempt.status === 'in_progress' ? 'in_progress' : 'completed';
      return { serverNow: t, dateKey, challenge: publicChallenge(challenge), status, attempt: publicAttempt(attempt) };
    },

    getOverview(playerId) {
      const state = load();
      const t = now();
      const today = dayKeyFor(t);
      const todayInfo = api.getToday(playerId);
      const lb = leaderboardFor(state, today, playerId);
      const preview = lb.ranked.slice(0, QAC.PREVIEW_ROWS);
      const youRanked = lb.you && lb.you.rank ? lb.you : null;
      const history = [];
      for (let i = 1; i <= QAC.HISTORY_DAYS; i++) history.push(dayRow(state, addDays(today, -i), playerId));
      const form = [];
      for (let i = QAC.FORM_DAYS - 1; i >= 0; i--) {
        const k = addDays(today, -i);
        const a = attemptOf(state, playerId, k);
        form.push({ dateKey: k, state: !a || a.status === 'in_progress' ? (k === today ? 'today' : 'missed') : a.qualified && intact(a) ? 'perfect' : 'played', score: a && a.status !== 'in_progress' ? a.score : null });
      }
      return {
        serverNow: t, today: todayInfo,
        leaderboard: { preview, you: youRanked, participantCount: lb.participantCount, qualifiedCount: lb.qualifiedCount, hasSamples: lb.hasSamples,
          youUnranked: lb.you && !lb.you.rank ? lb.you : null },
        stats: statsFor(state, playerId, today), form, history,
      };
    },

    /* ---- playing ---- */
    startAttempt(playerId) {
      const state = load();
      if (!state.players[playerId]) throw new QacError('NO_PLAYER', 'Create your player profile first.');
      const t = now();
      const dateKey = dayKeyFor(t);
      const challenge = challengeFor(state, dateKey);
      if (t < challenge.startsAt || t >= challenge.endsAt) throw new QacError('CLOSED', 'Today\'s challenge is not open.');
      const existing = attemptOf(state, playerId, dateKey);
      if (existing) {
        if (existing.status === 'in_progress') return api.getActiveAttempt(playerId); // resume; timer keeps running
        throw new QacError('ALREADY_PLAYED', 'You have already played today\'s challenge.');
      }
      const attempt = {
        id: uid('a_'), seed: uid(), challengeId: challenge.id, dateKey, playerId,
        startedAt: t, status: 'in_progress', answers: [], total: challenge.questions.length,
      };
      state.attempts[attempt.id] = attempt;
      state.index[`${playerId}:${dateKey}`] = attempt.id; // one slot per member per day
      save(state);
      return { serverNow: t, attempt: publicAttempt(attempt), question: serveQuestion(challenge, attempt, 0) };
    },

    getActiveAttempt(playerId) {
      const state = load();
      const t = now();
      const dateKey = dayKeyFor(t);
      const a = attemptOf(state, playerId, dateKey);
      if (!a || a.status !== 'in_progress') return null;
      const challenge = challengeFor(state, dateKey);
      return { serverNow: t, attempt: publicAttempt(a), question: serveQuestion(challenge, a, a.answers.length) };
    },

    submitAnswer({ playerId, attemptId, questionId, optionIndex }) {
      const state = load();
      const a = state.attempts[attemptId];
      if (!a || a.playerId !== playerId) throw new QacError('NOT_FOUND', 'Attempt not found.');
      settle(state, a);
      if (a.status !== 'in_progress') {
        if (a.status === 'expired') throw new QacError('TIMED_OUT', 'Time ran out for this attempt.');
        throw new QacError('FINISHED', 'This attempt is already finished.');
      }
      const challenge = challengeFor(state, a.dateKey);
      const expected = challenge.questions[a.answers.length];
      if (!expected || expected.id !== questionId) throw new QacError('OUT_OF_ORDER', 'That question was already answered.');
      if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= expected.options.length) throw new QacError('BAD_OPTION', 'Invalid answer.');
      const perm = permutation(`${a.seed}|${expected.id}`, expected.options.length);
      const t = now();
      a.answers.push({ questionId, originalIndex: perm[optionIndex], answeredAt: t });
      if (a.answers.length < challenge.questions.length) {
        save(state);
        return { serverNow: t, done: false, attempt: publicAttempt(a), question: serveQuestion(challenge, a, a.answers.length) };
      }
      finalize(state, a, challenge, t);
      save(state);
      return { serverNow: t, done: true, attempt: publicAttempt(a) };
    },

    /* ---- results ---- */
    getResult(playerId, dateKey) {
      if (!isValidDayKey(dateKey)) throw new QacError('BAD_DATE', 'Invalid date.');
      const state = load();
      const t = now();
      const a = attemptOf(state, playerId, dateKey);
      if (!a) return null;
      if (a.status === 'in_progress') throw new QacError('NOT_FINISHED', 'Finish the challenge to see results.');
      const challenge = challengeFor(state, dateKey);
      const closed = t >= challenge.endsAt;
      const lb = leaderboardFor(state, dateKey, playerId);
      const breakdown = challenge.questions.map((q, i) => {
        const ans = a.answers[i];
        const perm = permutation(`${a.seed}|${q.id}`, q.options.length);
        const correct = !!ans && ans.originalIndex === q.correctIndex;
        // To keep the board fair, the right answer to a question you missed is
        // withheld until the day closes (so it cannot be shared mid-competition).
        const reveal = correct || closed;
        return {
          id: q.id, text: q.text,
          options: perm.map((o) => q.options[o]),
          yourIndex: ans ? perm.indexOf(ans.originalIndex) : null,
          answered: !!ans,
          correct,
          correctIndex: reveal ? perm.indexOf(q.correctIndex) : null,
          explanation: reveal ? q.explanation : null,
          timeMs: ans ? ans.answeredAt - (i === 0 ? a.startedAt : a.answers[i - 1].answeredAt) : null,
        };
      });
      return {
        serverNow: t, dateKey, challenge: publicChallenge(challenge), closed,
        attempt: publicAttempt(a), breakdown,
        rank: lb.you ? lb.you.rank : null, qualified: intact(a) && !!a.qualified && lb.you?.rank != null,
        qualifiedCount: lb.qualifiedCount, participantCount: lb.participantCount,
        tampered: !intact(a),
        reason: a.status === 'expired' ? 'timed_out' : a.status === 'invalid' || !intact(a) ? 'invalid'
          : a.score < a.total ? 'not_perfect' : null,
        nextOpensAt: challenge.endsAt,
      };
    },

    getLeaderboard(playerId, dateKey) {
      const state = load();
      const today = dayKeyFor(now());
      const key = dateKey || today;
      if (!isValidDayKey(key) || key > today) throw new QacError('BAD_DATE', 'No leaderboard for that day.');
      return leaderboardFor(state, key, playerId);
    },

    getDaysList() {
      const today = dayKeyFor(now());
      return Array.from({ length: 14 }, (_, i) => addDays(today, -i));
    },

    /* ---- admin (preview-mode gate; see README) ---- */
    adminLogin(code) {
      if (!adminCode) throw new QacError('ADMIN_DISABLED', 'Admin access is not configured.');
      if (code !== adminCode) throw new QacError('FORBIDDEN', 'Incorrect admin code.');
      return hash(`${adminCode}|admin|${SEAL_SALT}`).toString(36);
    },
    _assertAdmin(token) {
      if (!adminCode || token !== hash(`${adminCode}|admin|${SEAL_SALT}`).toString(36)) throw new QacError('FORBIDDEN', 'Admin access required.');
    },

    adminSchedule(token, days = 14) {
      api._assertAdmin(token);
      const state = load();
      const today = dayKeyFor(now());
      const attemptsByDay = {};
      Object.values(state.attempts).forEach((a) => { attemptsByDay[a.dateKey] = (attemptsByDay[a.dateKey] || 0) + 1; });
      return Array.from({ length: days }, (_, i) => {
        const dateKey = addDays(today, i);
        const c = challengeFor(state, dateKey);
        return { dateKey, ...publicChallenge(c), isToday: i === 0, attempts: attemptsByDay[dateKey] || 0, locked: (attemptsByDay[dateKey] || 0) > 0 };
      });
    },

    adminGetChallenge(token, dateKey) {
      api._assertAdmin(token);
      if (!isValidDayKey(dateKey)) throw new QacError('BAD_DATE', 'Invalid date.');
      const state = load();
      const c = challengeFor(state, dateKey);
      const locked = Object.values(state.attempts).some((a) => a.dateKey === dateKey);
      return {
        dateKey, source: c.source, locked, title: c.title, topic: c.topic, description: c.description,
        questions: c.questions.map((q) => ({ id: q.id, text: q.text, options: [...q.options], correctIndex: q.correctIndex, explanation: q.explanation || '' })),
      };
    },

    adminSaveChallenge(token, input) {
      api._assertAdmin(token);
      const { dateKey } = input;
      if (!isValidDayKey(dateKey)) throw new QacError('BAD_DATE', 'Pick a valid date.');
      const state = load();
      const today = dayKeyFor(now());
      if (dateKey < today) throw new QacError('PAST', 'Challenges for past days cannot be created or changed.');
      if (Object.values(state.attempts).some((a) => a.dateKey === dateKey)) {
        throw new QacError('LOCKED', 'Players have already started this challenge, so it can no longer be edited.');
      }
      const title = String(input.title || '').trim();
      if (title.length < 3 || title.length > 60) throw new QacError('BAD_TITLE', 'Title must be 3–60 characters.');
      const questions = Array.isArray(input.questions) ? input.questions : [];
      if (questions.length !== QAC.QUESTIONS_PER_CHALLENGE) throw new QacError('BAD_QUESTIONS', `A challenge needs exactly ${QAC.QUESTIONS_PER_CHALLENGE} questions.`);
      const existing = Object.values(state.challenges).find((c) => c.dateKey === dateKey);
      const id = existing ? existing.id : uid('c_');
      const cleanQs = questions.map((qq, i) => {
        const text = String(qq.text || '').trim();
        const options = (Array.isArray(qq.options) ? qq.options : []).map((o) => String(o || '').trim());
        if (text.length < 8 || text.length > 300) throw new QacError('BAD_QUESTION', `Question ${i + 1}: text must be 8–300 characters.`);
        if (options.length < 2 || options.length > 5 || options.some((o) => !o || o.length > 120)) throw new QacError('BAD_QUESTION', `Question ${i + 1}: provide 2–5 non-empty options (max 120 characters).`);
        if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) throw new QacError('BAD_QUESTION', `Question ${i + 1}: options must be different.`);
        if (!Number.isInteger(qq.correctIndex) || qq.correctIndex < 0 || qq.correctIndex >= options.length) throw new QacError('BAD_QUESTION', `Question ${i + 1}: choose the correct answer.`);
        return { id: `${id}-q${i + 1}`, text, options, correctIndex: qq.correctIndex, explanation: String(qq.explanation || '').trim().slice(0, 240) };
      });
      state.challenges[id] = {
        id, dateKey, title, topic: String(input.topic || 'Tech').trim().slice(0, 24) || 'Tech',
        description: String(input.description || '').trim().slice(0, 200), questions: cleanQs, createdAt: existing?.createdAt || now(), updatedAt: now(),
      };
      save(state);
      return { ok: true, dateKey };
    },

    adminDeleteChallenge(token, dateKey) {
      api._assertAdmin(token);
      const state = load();
      const c = Object.values(state.challenges).find((x) => x.dateKey === dateKey);
      if (!c) return { ok: true };
      if (Object.values(state.attempts).some((a) => a.dateKey === dateKey)) throw new QacError('LOCKED', 'Players have already started this challenge.');
      delete state.challenges[c.id];
      save(state);
      return { ok: true }; // the day falls back to the built-in rotation
    },

    adminResults(token, dateKey) {
      api._assertAdmin(token);
      if (!isValidDayKey(dateKey)) throw new QacError('BAD_DATE', 'Invalid date.');
      const state = load();
      const challenge = challengeFor(state, dateKey);
      const lb = leaderboardFor(state, dateKey, null);
      const real = Object.values(state.attempts).filter((a) => a.dateKey === dateKey).map((a) => settle(state, a));
      const perQuestion = challenge.questions.map((q, i) => {
        const answered = real.filter((a) => a.answers[i]);
        const right = answered.filter((a) => a.answers[i].originalIndex === q.correctIndex).length;
        return { id: q.id, text: q.text, answered: answered.length, correct: right };
      });
      return {
        dateKey, challenge: publicChallenge(challenge),
        totals: { participants: lb.participantCount, qualified: lb.qualifiedCount, realAttempts: real.length, inProgress: real.filter((a) => a.status === 'in_progress').length },
        rows: [...lb.ranked, ...lb.unranked].map((e) => ({ ...e })),
        perQuestion, hasSamples: lb.hasSamples,
      };
    },
  };

  return api;
}
