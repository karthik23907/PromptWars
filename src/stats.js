/** Pure productivity analytics over a {YYYY-MM-DD: count} history. */
import { localDate } from './engine.js';
const shift = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return localDate(new Date(y, m - 1, d + n)); };

export function sanitizeHistory(raw) {
  const out = {};
  if (raw && typeof raw === 'object' && !Array.isArray(raw))
    for (const [k, v] of Object.entries(raw))
      if (/^\d{4}-\d{2}-\d{2}$/.test(k) && Number.isInteger(v) && v > 0 && v < 1000) out[k] = v;
  return out;
}
export const record = (h, date) => ({ ...h, [date]: (h[date] ?? 0) + 1 });
export const last7 = (h, today) =>
  Array.from({ length: 7 }, (_, i) => { const date = shift(today, i - 6); return { date, count: h[date] ?? 0 }; });
export function streak(h, today) {
  let day = h[today] ? today : shift(today, -1), n = 0;
  while (h[day]) { n++; day = shift(day, -1); }
  return n;
}
export const weekTotal = (h, today) => last7(h, today).reduce((s, d) => s + d.count, 0);
