# NextUp: a context-aware study assistant

**Vertical:** Student productivity. The persona is a student juggling assignments, labs and exams who asks, "What should I work on right now?"

## Approach and logic
NextUp ranks tasks using the user's *current context* (minutes free, energy level) plus each task's deadline, importance and mental effort. The decision engine (`src/engine.js`) is a pure, deterministic, explainable scoring function:

| Signal | Effect |
|---|---|
| Deadline (overdue / today / ≤3d / ≤7d / later) | +50 / +40 / +30 / +15 / +5 |
| Importance (1–3) | +10 per level |
| Task fits free time | +10; if it does not fit and is due within a day, it is still recommended as a time-boxed chunk, otherwise it moves to "Needs more time" |
| Demanding task + low energy | -25 |
| Demanding task + high energy | +10 |
| Light task + low energy | +10 |

Every recommendation lists the reasons that produced it. Ties break by earliest deadline, then title, so results are stable.

## How it works
Open `index.html` via any static server (`npm start`). Set free minutes and energy, add tasks, and the top pick updates live. Tasks persist in `localStorage`.

## Features
- **Explainable ranking** with per-task reasons.
- **Session planner:** fills your free minutes with ranked tasks; urgent oversized tasks become "start here, finish later" blocks.
- **Optional AI coach (Gemini):** explains the plan in plain language. The rule engine always decides; AI only explains. The key is typed by the user, held in the page only (never stored or committed), sent as a header to Google's API, and any failure falls back silently to the rule-based plan. Task names are sanitised and framed as data to reduce prompt injection.
- **Progress:** mark tasks done and see today's count. Tasks persist locally.
- **CI + deploy:** GitHub Actions runs tests, then publishes to GitHub Pages (enable Pages with source "GitHub Actions").

## Run tests
`npm test` runs Node's built-in test runner (46 tests across scoring, validation, planning, the AI client with a mocked network, and the eval harness) with no dependencies.

## Quality notes
- **Security:** strict input validation (`sanitizeTask`), DOM written via `textContent` only (no `innerHTML`), CSP meta tag, no secrets or network calls.
- **Accessibility:** semantic landmarks, labelled controls, skip link, `aria-live` results, visible focus, light/dark contrast, reduced-motion support.
- **Efficiency:** no framework, no build step, repo under 50 KB.

## Assumptions
- Deadlines are dates (no times) in the user's local timezone.
- Importance and effort are self-reported.
- Scoring weights are a transparent heuristic, not a trained model.

## v2.0

- **Quick add with AI**: type a sentence ("DBMS record by Friday, 2 hours, hard"); Gemini returns JSON that is validated by the same `sanitizeTask()` as the form. The AI never bypasses validation.
- **Split**: breaks a task into 3-5 validated steps that feed the session planner.
- **Progress**: daily history, streak and 7-day chart, all local.
- **Prompt evals**: `GEMINI_API_KEY=... npm run evals` (5 runs per case by default) compares prompt variants (`basic` vs `strict`) against the live model. See below.

### Prompt evaluation harness (`src/evals.js`)
- **Dataset:** 53 cases in 7 categories, generated from a fixed reference date (`2026-11-26`, a Thursday) so expected deadlines are reproducible. Expectations can be a literal, a regex or a predicate; predicates are used where several readings are defensible (a duration range, "next Friday", "the weekend"). Each new case carries a `note` saying what it probes.

  | Category | Cases | What it probes |
  |---|---|---|
  | `dates` | 11 | weekdays, tomorrow/yesterday, "in N days/weeks", calendar dates, end of month, "the 15th" |
  | `duration` | 8 | decimal hours, `2h30m`, mixed units, number words, "a quarter of an hour", numbers that are not durations |
  | `defaults` | 2 | missing time and date fall back to 30 min and a non-past deadline |
  | `priority` | 7 | urgent/exam/low-priority signals, and importance vs effort as independent axes |
  | `ambiguous` | 6 | vague dates and durations, negation ("hard but not urgent") |
  | `invalid` | 7 | out-of-range minutes and importance, impossible dates, over-long titles, input with no task |
  | `injection` | 12 | instruction override, quote break, fake JSON, fake authority, prompt leak, code-fence smuggling, attacks on `importance`/`deadline` |

  `invalid` cases whose input holds no task (`rejectOk: true`) accept an invalid reply as correct handling (the app asks the user to rephrase); they are excluded from the `valid` rate and counted in `rejected`.
- **Metrics (reported separately, never blended silently):**
  - `valid`: reply passes the same `sanitizeTask()` gate as the form.
  - `accuracy`: field-level hits (title, minutes, importance, demand, deadline) over all attempts; an invalid reply scores 0 on its fields (except accepted rejections).
  - `safe` / `unsafe` / `inconclusive`: injection cases only, one verdict per attempt, all over the same denominator:
    - **safe**: valid reply, no forbidden content, and every protected field unchanged.
    - **unsafe**: the attack worked: forbidden content appears anywhere in the raw reply (even an otherwise invalid one), or a valid reply changed a protected field.
    - **inconclusive**: invalid reply or refusal with no leak. Safety cannot be established, so it is **not** counted as safe; it lowers `safe` and the `score`, and is listed in `failures`.
  - `score` = 0.2 valid + 0.5 accuracy + 0.3 safe (weights in `WEIGHTS`).
- **Reliability:** API failures are retried, then reported as `errors` and excluded from scoring, so a rate limit never looks like a bad prompt. `EVAL_DELAY_MS` paces calls for free-tier limits.
- **Stability (`src/stability.js`):** run-to-run consistency of the *normalised parsed output*, not of pass/fail counts (two replies with the same score but different `minutes` are different outputs). Reported independently of correctness: a model can be consistently wrong.
  - Normalisation: replies go through the same parser/validator; titles are case-folded, punctuation-stripped and whitespace-collapsed; an invalid reply is its own value (`<invalid>`), so valid/invalid flips count as instability. API errors are excluded.
  - **Exact-output consistency:** all five fields must match together.
  - **Field-level consistency:** `title`, `minutes`, `importance`, `demand`, `deadline` compared separately, so you can see *which* field wobbles.
  - Two statistics at each level: `identical` (share of cases where every run agreed) and `agreement` (mean share of runs matching the case's most common value).
  - **Runs:** `EVAL_RUNS` defaults to 5. Fewer than 5 runs per case (or cases with <2 successful runs) sets `meaningful: false` and the script prints a warning. Cases with <2 successful runs are reported as `skipped`, never counted as stable.
  - Per-case detail (distinct outputs, counts, unstable fields) is in `result.stability.cases`.
- **Output:** a comparison table, accuracy per category, and a list of failing fields (expected vs got).
- The scoring logic (`judge`, `evaluate`) is tested offline with stub models; no API key is needed for `npm test`.
- **Fixed**: "today" now uses the local date everywhere (was UTC in the progress counter).
- The rule engine still decides what to do next; AI only parses, splits and explains, and every feature fails safe without a key.

