import test from 'node:test';
import assert from 'node:assert/strict';
import { daysLeft, sanitizeTask, scoreTask, recommend } from '../src/engine.js';

const NOW = new Date(2026, 10, 26); // 26 Nov 2026 (local)
const mk = (o) => ({ title: 't', minutes: 30, importance: 2, demand: 'low', deadline: '2026-12-20', ...o });
const ctx = (o) => ({ minutes: 60, energy: 'medium', ...o });

test('daysLeft handles today, future and overdue', () => {
  assert.equal(daysLeft('2026-11-26', NOW), 0);
  assert.equal(daysLeft('2026-11-29', NOW), 3);
  assert.equal(daysLeft('2026-11-24', NOW), -2);
});

test('sanitizeTask accepts valid input and trims', () => {
  const r = sanitizeTask({ title: '  Lab report ', minutes: '45', importance: '3', demand: 'high', deadline: '2026-12-01' });
  assert.equal(r.ok, true);
  assert.equal(r.task.title, 'Lab report');
});

test('sanitizeTask rejects bad input', () => {
  const base = { title: 'x', minutes: 30, importance: 2, demand: 'low', deadline: '2026-12-01' };
  for (const bad of [{ title: ' ' }, { minutes: 2 }, { minutes: 30.5 }, { importance: 9 }, { demand: 'x' }, { deadline: 'nope' }])
    assert.equal(sanitizeTask({ ...base, ...bad }).ok, false);
  assert.equal(sanitizeTask(null).ok, false);
});

test('overdue outranks distant deadline', () => {
  const { top } = recommend([mk({ title: 'far' }), mk({ title: 'late', deadline: '2026-11-20' })], ctx(), NOW);
  assert.equal(top.title, 'late');
});

test('low energy penalises demanding tasks', () => {
  const hard = scoreTask(mk({ demand: 'high' }), ctx({ energy: 'low' }), NOW);
  const easy = scoreTask(mk({ demand: 'low' }), ctx({ energy: 'low' }), NOW);
  assert.ok(easy.score > hard.score);
});

test('task longer than available time is deferred unless due within a day', () => {
  const r = recommend([mk({ minutes: 120 }), mk({ title: 'urgent', minutes: 120, deadline: '2026-11-27' })], ctx(), NOW);
  assert.equal(r.later.length, 1);
  assert.equal(r.top.title, 'urgent');
  assert.match(r.top.reasons.join(' '), /chunk/);
});

test('empty list gives no recommendation', () => {
  assert.deepEqual(recommend([], ctx(), NOW), { top: null, ranked: [], later: [] });
});

test('ties break deterministically by title', () => {
  const r = recommend([mk({ title: 'b' }), mk({ title: 'a' })], ctx(), NOW);
  assert.equal(r.top.title, 'a');
});
