/**
 * Stability (run-to-run consistency) measurement. Pure; no I/O.
 *
 * Stability is measured on the NORMALISED PARSED OUTPUT of each run, not on pass/fail outcomes:
 * two replies that both score 3/5 but disagree on minutes are different outputs and count as unstable.
 * Stability is independent of correctness: a model can be consistently wrong.
 *
 * Reported per case and in aggregate, at two levels:
 *   exact  - the whole normalised task (all fields together) must match across runs
 *   fields - each task field (title, minutes, importance, demand, deadline) compared separately
 * and with two statistics:
 *   identical - share of cases where ALL runs agree (strict)
 *   agreement - mean share of runs that match the case's most common value (graded, 1/n..1)
 * An invalid reply is its own value (INVALID), so valid-vs-invalid flips count as instability.
 * API errors never reach this module (they are excluded upstream), so an outage is not "instability".
 */

export const MIN_RUNS = 5;          // fewest runs per case for a meaningful first look
export const TASK_FIELDS = ['title', 'minutes', 'importance', 'demand', 'deadline'];
export const INVALID = '<invalid>';

/** Canonical title: Unicode-normalised, case-folded, punctuation stripped, whitespace collapsed. */
export const normaliseTitle = (s) =>
  String(s ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Normalised per-field values of one parsed reply (`parsed` = parseTaskReply result). */
export function normaliseOutput(parsed) {
  if (!parsed?.ok) return Object.fromEntries(TASK_FIELDS.map((f) => [f, INVALID]));
  const t = parsed.task;
  return { title: normaliseTitle(t.title), minutes: t.minutes, importance: t.importance, demand: t.demand, deadline: t.deadline };
}

/** Stable string key for a whole normalised output. */
export const outputKey = (o) => JSON.stringify(TASK_FIELDS.map((f) => o[f]));

/** Counts of each distinct value, most common first (ties: first seen). */
function tally(values) {
  const m = new Map();
  for (const v of values) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count);
}
const agreementOf = (values) => tally(values)[0].count / values.length;

/**
 * Stability of one case from its normalised outputs (one per successful run).
 * Returns null when fewer than 2 runs succeeded (nothing to compare).
 */
export function caseStability(id, outputs) {
  const n = outputs.length;
  if (n < 2) return null;
  const exact = tally(outputs.map(outputKey));
  const fields = {};
  for (const f of TASK_FIELDS) {
    const t = tally(outputs.map((o) => o[f]));
    fields[f] = { identical: t.length === 1, agreement: t[0].count / n, distinct: t.length, values: t.map((x) => ({ value: x.value, count: x.count })) };
  }
  const byKey = new Map(outputs.map((o) => [outputKey(o), o]));
  return {
    id, runs: n,
    identical: exact.length === 1, agreement: exact[0].count / n, distinct: exact.length,
    variants: exact.map((x) => ({ output: byKey.get(x.value), count: x.count })),
    fields,
  };
}

const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/**
 * Aggregate case results. `runs` = requested runs per case. `cases` = caseStability results (nulls allowed).
 * `byCase` carries `category` if supplied via `categories` {id: cat}.
 */
export function summariseStability(cases, { runs, totalCases, categories = {} } = {}) {
  const used = cases.filter(Boolean);
  const minRuns = used.length ? Math.min(...used.map((c) => c.runs)) : 0;
  const field = (f) => ({
    identical: avg(used.map((c) => +c.fields[f].identical)),
    agreement: avg(used.map((c) => c.fields[f].agreement)),
  });
  const byCat = {};
  for (const c of used) (byCat[categories[c.id] ?? 'all'] ??= []).push(c);
  return {
    runsRequested: runs,
    minRunsRecommended: MIN_RUNS,
    casesMeasured: used.length,
    casesSkipped: (totalCases ?? used.length) - used.length,   // <2 successful runs (errors or runs=1)
    minRunsObserved: minRuns,
    meaningful: used.length > 0 && minRuns >= MIN_RUNS,
    exact: used.length ? { identical: avg(used.map((c) => +c.identical)), agreement: avg(used.map((c) => c.agreement)) } : null,
    fields: used.length ? Object.fromEntries(TASK_FIELDS.map((f) => [f, field(f)])) : null,
    byCategory: Object.fromEntries(Object.entries(byCat).map(([k, v]) => [k, { identical: avg(v.map((c) => +c.identical)), agreement: avg(v.map((c) => c.agreement)) }])),
    cases: used,
  };
}
