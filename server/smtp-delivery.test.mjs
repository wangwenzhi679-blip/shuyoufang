import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccountService } from './account-service.js';

test('SMTP failure logs only diagnostic fields and invalidates the failed code', async (t) => {
  const log = t.mock.method(console, 'error', () => {});
  const deleted = [];
  let closed = 0;
  const db = {
    async execute(sql, args) {
      if (sql.startsWith('SELECT')) return [[]];
      if (sql.startsWith('INSERT')) return [{ insertId: 7 }];
      if (sql.startsWith('DELETE')) deleted.push(args);
      else assert.fail(sql);
    },
  };
  const serviceSettings = {
    snapshot: () => ({ version: 2, port: 465, secure: true }),
    configured: () => true,
    mailTransport: () => ({
      async sendMail() {
        throw Object.assign(new Error('private provider details'), {
          code: 'EAUTH',
          responseCode: 535,
        });
      },
      close() {
        closed++;
      },
    }),
  };
  const service = createAccountService({ db, serviceSettings });
  for (const purpose of ['login', 'verify_email', 'reset_password']) {
    await assert.rejects(
      service.sendCode({ id: 1, email: 'test@example.invalid' }, purpose),
      (e) => e.status === 502 && !e.cause && !e.message.includes('private'),
    );
    assert.deepEqual(log.mock.calls.at(-1).arguments, [
      'smtp_delivery_failed',
      {
        purpose,
        code: 'EAUTH',
        responseCode: 535,
        port: 465,
        secure: true,
        source: 'database',
      },
    ]);
  }
  assert.deepEqual(deleted, [[7], [7], [7]]);
  assert.equal(closed, 3);
});
