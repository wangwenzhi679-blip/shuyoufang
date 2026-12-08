import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import multer from 'multer';
import { PublicServiceError, apiErrorHandler } from './http-errors.js';

test('API 只公开预期错误，保留状态码并记录内部异常', async (t) => {
  const app = express();
  const errors = new Map([
    ['/api/student', new Error('PRIVATE_TEST_DB_SCHEMA')],
    ['/api/preview', Object.assign(new Error('PRIVATE_TEST_FILE_PATH'), { status: 502 })],
    ['/API/Admin/action', Object.assign(new Error('PRIVATE_TEST_ADMIN_DETAIL'), { status: 503 })],
    ['/api/invalid-status', Object.assign(new Error('PRIVATE_TEST_BAD_STATUS'), { status: 200 })],
    ['/api/auth/me', Object.assign(new Error('请先登录'), { status: 401 })],
    ['/api/upload', new multer.MulterError('LIMIT_FILE_SIZE')],
    ['/api/generation', new PublicServiceError('AI 生成已暂停，请稍后再试', 503)],
  ]);
  app.use(express.json());
  for (const [route, error] of errors) {
    app.get(route, (req, res, next) => {
      req.uploadLimits = { uploadMB: 80 };
      next(error);
    });
  }
  app.use(apiErrorHandler);
  const log = t.mock.method(console, 'error', () => {});
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;

  for (const [route, status, message] of [
    ['/api/student', 500, /^服务暂不可用/],
    ['/api/preview', 502, /^服务暂不可用/],
    ['/API/Admin/action', 503, /^管理服务暂不可用/],
    ['/api/invalid-status', 500, /^服务暂不可用/],
    ['/api/auth/me', 401, /^请先登录$/],
    ['/api/upload', 400, /80MB/],
    ['/api/generation', 503, /^AI 生成已暂停/],
  ]) {
    const response = await fetch(base + route);
    assert.equal(response.status, status, route);
    const body = await response.json();
    assert.match(body.message, message, route);
    assert.doesNotMatch(body.message, /PRIVATE_TEST_/);
    if (status >= 500) assert.equal(response.headers.get('cache-control'), 'no-store');
  }
  const invalid = await fetch(base + '/api/student', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: 'PRIVATE_TEST_JSON',
  });
  assert.equal(invalid.status, 400);
  assert.match((await invalid.json()).message, /^请求内容不是有效的 JSON/);
  assert.equal(log.mock.callCount(), 5);
  assert.equal(log.mock.calls[0].arguments[0], errors.get('/api/student'));
});
