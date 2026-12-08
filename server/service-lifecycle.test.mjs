import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createServiceLifecycle } from './service-lifecycle.js';

test('停止接收请求后等待当前请求和后台写入，再关闭数据库', async (t) => {
  const lifecycle = createServiceLifecycle();
  const releaseRequest = Promise.withResolvers();
  const releaseJob = Promise.withResolvers();
  const accepted = Promise.withResolvers();
  const events = [];
  const server = createServer(async (req, res) => {
    accepted.resolve();
    await releaseRequest.promise;
    lifecycle.trackWork(releaseJob.promise.then(() => events.push('job saved')));
    res.end('completed');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    releaseRequest.resolve();
    releaseJob.resolve();
    server.closeAllConnections();
    server.close();
  });
  const request = fetch('http://127.0.0.1:' + server.address().port);
  await accepted.promise;
  lifecycle.onStop(() => events.push('queues stopped'));
  const options = {
    server,
    initialized: Promise.resolve(),
    closeDatabase: async () => events.push('database closed'),
  };
  const result = lifecycle.shutdown(options);
  assert.equal(lifecycle.shutdown(options), result);
  assert.equal(lifecycle.stopping, true);
  assert.equal(server.listening, false);
  assert.deepEqual(events, ['queues stopped']);

  releaseRequest.resolve();
  assert.equal(await (await request).text(), 'completed');
  assert.deepEqual(events, ['queues stopped']);

  releaseJob.resolve();
  await result;
  assert.deepEqual(events, ['queues stopped', 'job saved', 'database closed']);
});

test('启动期间收到停止信号时也等待初始化，并清理由初始化注册的计时器', async () => {
  const lifecycle = createServiceLifecycle();
  const initialized = Promise.withResolvers();
  const events = [];
  const stopped = lifecycle.shutdown({
    initialized: initialized.promise,
    closeDatabase: async () => events.push('database closed'),
  });
  lifecycle.onStop(() => events.push('timer stopped'));
  assert.deepEqual(events, ['timer stopped']);
  initialized.resolve();
  await stopped;
  assert.deepEqual(events, ['timer stopped', 'database closed']);
});

test('超过停止时限后关闭剩余 HTTP 连接', async () => {
  const lifecycle = createServiceLifecycle();
  let forced = false;
  const server = {
    listening: true,
    close() {},
    closeAllConnections() {
      forced = true;
    },
  };
  await assert.rejects(
    lifecycle.shutdown({
      server,
      initialized: Promise.resolve(),
      closeDatabase: async () => assert.fail('有请求仍在使用数据库'),
      timeoutMs: 10,
    }),
    /服务停止超时/,
  );
  assert.equal(forced, true);
});
