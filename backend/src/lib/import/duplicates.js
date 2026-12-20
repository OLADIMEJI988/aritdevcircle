import { dupKey, flag } from './limits.js';

/**
 * Extra warnings for repeated questions. `cleaned` = array of { text }. `existing` = Map(dupKey -> "Challenge title (date)")
 * of questions already in the database. Returns an array (same length) of flag arrays.
 */
export function duplicateFlags(cleaned, existing = new Map()) {
  const first = new Map();
  return cleaned.map((q, i) => {
    const flags = [];
    const key = dupKey(q.text);
    if (!key) return flags;
    if (first.has(key)) flags.push(flag('warning', 'DUPLICATE_IN_FILE', `This is the same question as #${first.get(key) + 1} in this file. Remove one of them.`));
    else first.set(key, i);
    if (existing.has(key)) flags.push(flag('warning', 'DUPLICATE_IN_DB', `A question with this wording already exists in ${existing.get(key)}.`));
    return flags;
  });
}
