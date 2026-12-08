import test from 'node:test';
import assert from 'node:assert/strict';
import { pollWhileVisible, keepUnchanged } from './visible-poll.mjs';

test('慢请求不会重叠，隐藏窗口停止刷新，恢复可见时继续', async () => {
  const listeners = new Set(),
    queued = new Map();
  let id = 0,
    calls = 0,
    finish;
  const doc = {
    hidden: false,
    addEventListener: (_, fn) => listeners.add(fn),
    removeEventListener: (_, fn) => listeners.delete(fn),
  };
  const timers = {
    setTimeout: (fn) => {
      queued.set(++id, fn);
      return id;
    },
    clearTimeout: (id) => queued.delete(id),
  };
  const stop = pollWhileVisible(
    () => {
      calls++;
      return new Promise((resolve) => {
        finish = resolve;
      });
    },
    { doc, timers },
  );
  assert.equal(calls, 1);
  assert.equal(queued.size, 0);
  for (const fn of listeners) fn();
  assert.equal(calls, 1);
  finish();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(queued.size, 1);
  doc.hidden = true;
  for (const fn of listeners) fn();
  assert.equal(queued.size, 0);
  doc.hidden = false;
  for (const fn of listeners) fn();
  assert.equal(calls, 2);
  stop();
  finish();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(queued.size, 0);
  assert.equal(listeners.size, 0);
});
test('相同任务数据保留原引用，进度变化仍能更新', () => {
  const current = [{ id: 1, status: 'running', progress: 25 }];
  assert.equal(keepUnchanged(current, [{ id: 1, status: 'running', progress: 25 }]), current);
  const next = [{ id: 1, status: 'done', progress: 100 }];
  assert.equal(keepUnchanged(current, next), next);
});
