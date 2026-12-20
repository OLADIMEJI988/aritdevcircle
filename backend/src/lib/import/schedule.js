// Automatic distribution of approved questions across consecutive game days, and day/time helpers.
import { LIMITS } from './limits.js';

export const chunk = (items, size = LIMITS.QUESTIONS_PER_DAY) => {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
};

const isoDate = /^(\d{4})-(\d{2})-(\d{2})$/;
export function isValidDate(s) {
  const m = isoDate.exec(String(s));
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
export const isValidTime = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s));

function offsetMinutes(utcMs, timeZone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return Math.round((asUtc - Math.floor(utcMs / 1000) * 1000) / 60000);
}
/** Wall-clock date + "HH:MM" in an IANA zone -> the UTC instant (Date). */
export function zonedToUtc(dateStr, hhmm, timeZone) {
  const [y, mo, d] = dateStr.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let utc = guess - offsetMinutes(guess, timeZone) * 60000;
  const again = offsetMinutes(utc, timeZone);
  utc = guess - again * 60000;
  return new Date(utc);
}

/**
 * Splits questions (in the order given) into days of at most QUESTIONS_PER_DAY.
 * Returns [{ dayNumber, challengeDate, title, startsAt, closesAt, questionIndexes, complete }]
 */
export function planDays(count, schedule, timeZone) {
  const groups = chunk(Array.from({ length: count }, (_, i) => i));
  return groups.map((indexes, n) => {
    const challengeDate = addDays(schedule.startDate, n);
    return {
      dayNumber: n + 1,
      challengeDate,
      title: `${schedule.titlePrefix} – Day ${n + 1}`,
      startsAt: zonedToUtc(challengeDate, schedule.opensAt, timeZone),
      closesAt: zonedToUtc(challengeDate, schedule.closesAt, timeZone),
      questionIndexes: indexes,
      complete: indexes.length === LIMITS.QUESTIONS_PER_DAY,
    };
  });
}
