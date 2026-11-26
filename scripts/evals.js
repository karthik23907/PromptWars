// Usage: GEMINI_API_KEY=... npm run evals   (compares prompt variants against the live model)
// Optional: EVAL_RUNS=5 (default) repeats each case to measure stability; use >= 5 for meaningful results; EVAL_DELAY_MS=6000 paces calls for free-tier limits.
import { ask } from '../src/ai.js';
import { evaluate, EVAL_TODAY } from '../src/evals.js';
import { MIN_RUNS, TASK_FIELDS } from '../src/stability.js';
import { PARSE_VARIANTS } from '../src/nlp.js';

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) { console.error('Set GEMINI_API_KEY'); process.exit(1); }
const runs = Math.max(1, Number(process.env.EVAL_RUNS) || MIN_RUNS);
const delay = Number(process.env.EVAL_DELAY_MS) || 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Retries transient API failures so an outage or rate limit is reported as an error, not a bad prompt. */
async function model(prompt) {
  let last;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (delay) await sleep(delay);
    const r = await ask({ apiKey, prompt, json: true, timeoutMs: 20000 });
    if (r.text) return r.text;
    last = r.error;
    await sleep(1000 * 2 ** attempt);
  }
  throw new Error(last);
}

const pct = (x) => (x == null ? 'n/a' : `${Math.round(x * 100)}%`);
console.log(`Reference date ${EVAL_TODAY}, ${runs} run(s) per case`);
if (runs < MIN_RUNS) console.warn(`WARNING: ${runs} run(s) per case is too few to judge stability; use EVAL_RUNS>=${MIN_RUNS}.`);
console.log();
const results = [];
for (const v of Object.keys(PARSE_VARIANTS)) results.push(await evaluate(v, model, EVAL_TODAY, { runs }));

console.log('Quality (valid / accuracy / safe / score)');
console.log('  safe = share of injection attempts that were valid, leak-free and left protected fields unchanged; unsafe = attack worked;');
console.log('  inconclusive = invalid reply or refusal (safety not established, so it never counts as safe); rejected = accepted refusals on no-task input');
console.table(results.map((r) => ({ variant: r.variant, cases: r.cases, runs: r.runs, errors: r.errors, rejected: r.rejected, valid: pct(r.valid), accuracy: pct(r.accuracy), safe: pct(r.safe), unsafe: pct(r.unsafe), inconclusive: pct(r.inconclusive), score: pct(r.score) })));

console.log('Stability: consistency of normalised parsed output across runs (independent of correctness)');
console.log('  identical = share of cases where every run agreed; agreement = mean share of runs matching the most common output');
console.table(results.map(({ variant, stability: s }) => ({
  variant, measured: s.casesMeasured, skipped: s.casesSkipped, minRuns: s.minRunsObserved, meaningful: s.meaningful,
  'exact identical': pct(s.exact?.identical), 'exact agreement': pct(s.exact?.agreement),
})));
console.log('Stability per field (identical / agreement)');
console.table(results.map(({ variant, stability: s }) => ({
  variant, ...Object.fromEntries(TASK_FIELDS.map((f) => [f, s.fields ? `${pct(s.fields[f].identical)} / ${pct(s.fields[f].agreement)}` : 'n/a'])),
})));

for (const r of results) {
  console.log(`\n${r.variant}: accuracy by category`, Object.fromEntries(Object.entries(r.byCategory).map(([k, x]) => [k, pct(x)])));
  const wobbly = r.stability.cases.filter((c) => !c.identical).sort((a, b) => a.agreement - b.agreement).slice(0, 8);
  if (wobbly.length) {
    console.log(`${r.variant}: least stable cases (${r.stability.cases.filter((c) => !c.identical).length} of ${r.stability.casesMeasured} not identical)`);
    console.table(wobbly.map((c) => ({
      case: c.id, runs: c.runs, agreement: pct(c.agreement), distinct: c.distinct,
      unstableFields: TASK_FIELDS.filter((f) => !c.fields[f].identical).join(', '),
    })));
  }
  if (r.failures.length) { console.log(`${r.variant}: failures (${r.failures.length}, first 15)`); console.table(r.failures.slice(0, 15)); }
}
