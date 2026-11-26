/** Pure decision engine: no DOM, no I/O, fully unit-testable. */

export const ENERGY = ['low', 'medium', 'high'];
export const DEMAND = ['low', 'high'];
const MS_PER_DAY = 86_400_000;

/** Whole days from `now` to `deadline` (negative = overdue). */
export function daysLeft(deadline, now = new Date()) {
  const d = Date.parse(`${deadline}T00:00:00Z`);
  const n = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((d - n) / MS_PER_DAY);
}

/** Validate and normalise untrusted input. Returns {ok, task|error}. */
export function sanitizeTask(raw) {
  const title = String(raw?.title ?? '').trim().slice(0, 80);
  const minutes = Number(raw?.minutes);
  const importance = Number(raw?.importance);
  if (!title) return { ok: false, error: 'Enter a task name.' };
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > 600)
    return { ok: false, error: 'Time needed must be 5 to 600 minutes.' };
  if (![1, 2, 3].includes(importance))
    return { ok: false, error: 'Choose an importance level.' };
  if (!DEMAND.includes(raw?.demand))
    return { ok: false, error: 'Choose how demanding the task is.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw?.deadline ?? '') || Number.isNaN(Date.parse(raw.deadline)))
    return { ok: false, error: 'Enter a valid deadline.' };
  return { ok: true, task: { title, minutes, importance, demand: raw.demand, deadline: raw.deadline } };
}

function urgencyPoints(days) {
  if (days < 0) return [50, 'overdue'];
  if (days <= 1) return [40, days === 0 ? 'due today' : 'due tomorrow'];
  if (days <= 3) return [30, `due in ${days} days`];
  if (days <= 7) return [15, `due in ${days} days`];
  return [5, `due in ${days} days`];
}

/** Score one task against the user's current context. */
export function scoreTask(task, ctx, now = new Date()) {
  const reasons = [];
  const days = daysLeft(task.deadline, now);
  const [urgency, urgencyText] = urgencyPoints(days);
  let score = urgency + task.importance * 10;
  reasons.push(urgencyText.charAt(0).toUpperCase() + urgencyText.slice(1));
  if (task.importance === 3) reasons.push('High importance');

  const fits = task.minutes <= ctx.minutes;
  if (fits) { score += 10; reasons.push(`Fits your ${ctx.minutes} minutes`); }
  else if (days <= 1) { reasons.push(`Needs ${task.minutes} min: start a ${ctx.minutes}-minute chunk`); }

  if (task.demand === 'high' && ctx.energy === 'low') { score -= 25; reasons.push('Demanding, and your energy is low'); }
  else if (task.demand === 'high' && ctx.energy === 'high') { score += 10; reasons.push('Good use of high energy'); }
  else if (task.demand === 'low' && ctx.energy === 'low') { score += 10; reasons.push('Light task for low energy'); }

  const canDo = fits || days <= 1;
  return { ...task, score, reasons, canDo, days };
}

/** Rank tasks. Tasks that cannot fit (and are not urgent) go to `later`. */
export function recommend(tasks, ctx, now = new Date()) {
  const scored = tasks.map((t) => scoreTask(t, ctx, now));
  const byScore = (a, b) => b.score - a.score || a.days - b.days || a.title.localeCompare(b.title);
  const ranked = scored.filter((t) => t.canDo).sort(byScore);
  const later = scored.filter((t) => !t.canDo).sort(byScore);
  return { top: ranked[0] ?? null, ranked: ranked.slice(1), later };
}

/** Fill the free time with ranked tasks. Oversized urgent tasks become partial blocks. */
export function planSession(tasks, ctx, now = new Date()) {
  const { top, ranked } = recommend(tasks, ctx, now);
  let left = ctx.minutes;
  const blocks = [];
  for (const t of [top, ...ranked].filter(Boolean)) {
    if (left < 5) break;
    const minutes = Math.min(t.minutes, left);
    blocks.push({ title: t.title, minutes, partial: minutes < t.minutes });
    left -= minutes;
  }
  return { blocks, unused: left };
}

/** Local calendar date as YYYY-MM-DD (never UTC). */
export const localDate = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
