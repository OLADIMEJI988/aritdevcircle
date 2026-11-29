// Deterministic sample players for PREVIEW MODE ONLY (see QAC.SAMPLE_PLAYERS).
// They are generated on read, never stored, and always flagged `sample: true`.
// Once a live backend holds real members, turn this off.

import { QAC } from '../config';
import { dayStartMs } from '../lib/time';
import { hash, mulberry32 } from './random';

const NAMES = [
  'Adaeze O.', 'Tunde A.', 'Ifeoma N.', 'Chidi E.', 'Amara K.', 'Seyi B.', 'Efe M.',
  'Zainab L.', 'Kelechi U.', 'Ngozi P.', 'Bola S.', 'Emeka D.', 'Imaobong T.', 'Funmi R.',
];

export function sampleEntriesFor(dateKey, now) {
  if (!QAC.SAMPLE_PLAYERS) return [];
  const start = dayStartMs(dateKey);
  const total = QAC.QUESTIONS_PER_CHALLENGE;
  const out = [];
  NAMES.forEach((name, i) => {
    const rnd = mulberry32(hash(`${dateKey}|${name}`));
    if (rnd() < 0.18) return; // not everyone plays every day
    const perfect = rnd() < 0.65;
    const score = perfect ? total : 2 + Math.floor(rnd() * (total - 2)); // 2..4
    // skewed towards faster times: 24s .. 105s
    const durationMs = Math.round((24 + Math.pow(rnd(), 1.6) * 81) * 1000 + rnd() * 900);
    // submitted somewhere between 00:10 and 18:00 into the challenge day
    const finishedAt = start + Math.round((10 + rnd() * 1070) * 60 * 1000);
    if (finishedAt > now) return; // today's board fills up as the day goes on
    out.push({
      playerId: `sample-${i}`,
      name,
      avatarUrl: null,
      sample: true,
      score,
      total,
      status: 'completed',
      durationMs,
      finishedAt,
    });
  });
  return out;
}
