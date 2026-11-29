// Display helpers only. No competition rules live in the browser.

export function formatDayLabel(key, opts = {}) {
  if (!key) return '';
  const [y, m, d] = String(key).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-GB', {
    weekday: opts.long ? 'long' : 'short', day: 'numeric', month: opts.long ? 'long' : 'short', timeZone: 'UTC',
  });
}

export function formatDateTime(ms) {
  return new Date(ms).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** 45300 -> "0:45.3" */
export function formatDuration(ms) {
  if (ms == null || Number.isNaN(ms)) return '—';
  const tenths = Math.floor(ms / 100);
  const s = Math.floor(tenths / 10);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}.${tenths % 10}`;
}

/** Live timer face: "00:45.3" */
export function formatClock(ms) {
  const v = Math.max(0, ms);
  const tenths = Math.floor(v / 100);
  const s = Math.floor(tenths / 10);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}.${tenths % 10}`;
}

/** 4_380_000 -> "1h 13m";  95_000 -> "1m 35s" */
export function formatRemaining(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

export function formatMinutes(seconds) {
  const m = seconds / 60;
  return Number.isInteger(m) ? `${m} min` : `${seconds}s`;
}

/** ms epoch -> value for <input type="datetime-local"> in the viewer's timezone */
export function toLocalInput(ms) {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
}
export const fromLocalInput = (v) => new Date(v).toISOString();
export const toDateInput = (ms) => toLocalInput(ms).slice(0, 10);
