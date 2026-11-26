import { recommend, planSession, sanitizeTask, localDate } from './engine.js';
import { explain, parseTask, breakdown } from './ai.js';
import { sanitizeHistory, record, last7, streak, weekTotal } from './stats.js';

const $ = (id) => document.getElementById(id);
const KEY = 'nextup.tasks.v1', HIST = 'nextup.history.v1';
const today = localDate; // local calendar day, not UTC
let tasks = load();
let history = loadHistory();

function load() {
  try {
    const data = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(data) ? data.map(sanitizeTask).filter((r) => r.ok).map((r) => r.task) : [];
  } catch { return []; }
}
function loadHistory() {
  try { return sanitizeHistory(JSON.parse(localStorage.getItem(HIST) ?? '{}')); } catch { return {}; }
}
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(tasks));
    localStorage.setItem(HIST, JSON.stringify(history));
  } catch { /* storage unavailable */ }
}

function el(tag, text, cls) {
  const n = document.createElement(tag);
  if (text !== undefined) n.textContent = text; // textContent only: no HTML injection
  if (cls) n.className = cls;
  return n;
}
function context() {
  const minutes = Math.min(600, Math.max(5, parseInt($('minutes').value, 10) || 60));
  return { minutes, energy: $('energy').value };
}
function card(t, primary) {
  const box = el('article', undefined, primary ? 'pick' : 'alt');
  box.append(el(primary ? 'h3' : 'h4', t.title));
  const ul = el('ul', undefined, 'why');
  t.reasons.forEach((r) => ul.append(el('li', r)));
  box.append(ul);
  return box;
}
function finish(i) { tasks.splice(i, 1); history = record(history, today()); save(); render(); }
function remove(i) { tasks.splice(i, 1); save(); render(); }
function action(label, fn, aria, cls = 'ghost') {
  const b = el('button', label, cls);
  b.type = 'button'; b.setAttribute('aria-label', aria); b.addEventListener('click', fn);
  return b;
}

const key = () => $('apikey').value.trim();
async function split(i) {
  const msg = $('quick-msg'); msg.textContent = 'Splitting...';
  const r = await breakdown({ apiKey: key(), task: tasks[i] });
  if (!r.ok) { msg.textContent = r.error; return; }
  tasks.splice(i, 1, ...r.tasks); save(); render(); msg.textContent = `Split into ${r.tasks.length} steps.`;
}

function render() {
  const ctx = context();
  const result = $('result');
  result.replaceChildren();
  const r = recommend(tasks, ctx);
  if (!tasks.length) result.append(el('p', 'Add a task and your recommendation appears here.'));
  else {
    result.append(r.top ? card(r.top, true) : el('p', 'Nothing fits your free time. Add more minutes or split a task.'));
    if (r.ranked.length) { result.append(el('h3', 'Then')); r.ranked.forEach((t) => result.append(card(t, false))); }
    if (r.later.length) { result.append(el('h3', 'Needs more time')); r.later.forEach((t) => result.append(card(t, false))); }
  }
  const plan = $('plan');
  plan.replaceChildren();
  const p = planSession(tasks, ctx);
  p.blocks.forEach((b) => plan.append(el('li', `${b.title}: ${b.minutes} min${b.partial ? ' (start here, finish later)' : ''}`)));
  if (!p.blocks.length) plan.append(el('li', 'No plan yet.'));
  else if (p.unused >= 5) plan.append(el('li', `${p.unused} min left: take a break or add a task.`));
  const t = today(), n = history[t] ?? 0;
  $('progress').textContent = `Completed today: ${n}`;
  $('streak').textContent = `${streak(history, t)}-day streak · ${weekTotal(history, t)} done this week`;
  const bars = $('bars'), days = last7(history, t), max = Math.max(1, ...days.map((d) => d.count));
  bars.replaceChildren();
  days.forEach((d) => {
    const col = el('div', undefined, 'bar');
    col.title = `${d.date}: ${d.count}`;
    const fill = el('span'); fill.style.height = `${(d.count / max) * 100}%`;
    col.append(fill, el('small', new Date(+d.date.slice(0, 4), +d.date.slice(5, 7) - 1, +d.date.slice(8)).toLocaleDateString(undefined, { weekday: 'narrow' })));
    bars.append(col);
  });
  $('explain').disabled = !r.top;
  const list = $('list');
  list.replaceChildren();
  tasks.forEach((t, i) => {
    const li = el('li');
    li.append(el('span', `${t.title}: ${t.minutes} min, due ${t.deadline}`));
    const box = el('span', undefined, 'acts');
    box.append(action('Split', () => split(i), `Split ${t.title} into steps`), action('Done', () => finish(i), `Mark ${t.title} done`, 'ok'), action('Remove', () => remove(i), `Remove ${t.title}`));
    li.append(box);
    list.append(li);
  });
  if (!tasks.length) list.append(el('li', 'No tasks yet.'));
}

$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  const res = sanitizeTask({
    title: $('title').value, minutes: $('tmin').value, deadline: $('deadline').value,
    importance: $('importance').value, demand: $('demand').value,
  });
  $('error').textContent = res.ok ? '' : res.error;
  if (!res.ok) return;
  tasks.push(res.task); save();
  $('title').value = ''; $('title').focus();
  render();
});
$('quick').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('quick-text').value.trim(), msg = $('quick-msg');
  if (!text) { msg.textContent = 'Type a task first.'; return; }
  msg.textContent = 'Reading...';
  const r = await parseTask({ apiKey: key(), text, today: today() });
  if (!r.ok) { msg.textContent = r.error; return; }
  tasks.push(r.task); save(); render();
  $('quick-text').value = ''; msg.textContent = `Added: ${r.task.title}, ${r.task.minutes} min, due ${r.task.deadline}.`;
});
$('explain').addEventListener('click', async () => {
  const ctx = context(), { top } = recommend(tasks, ctx);
  if (!top) return;
  const out = $('ai-out'), btn = $('explain');
  out.textContent = 'Thinking...'; btn.disabled = true;
  const r = await explain({ apiKey: key(), top, ctx, plan: planSession(tasks, ctx) });
  out.textContent = r.text ?? r.error; // textContent: AI output is never parsed as HTML
  btn.disabled = false;
});
['minutes', 'energy'].forEach((id) => $(id).addEventListener('input', render));
$('deadline').value = localDate(new Date(Date.now() + 2 * 86_400_000));
render();
