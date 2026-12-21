import test from 'node:test';
import assert from 'node:assert/strict';
import { AssistantSessions } from './assistant-sessions.js';

test('旧表只迁移一次，新表允许空课程并保留级联外键', async () => {
  let nullable = 'NO';
  let alters = 0;
  const db = {
    async query(sql) {
      if (sql.startsWith('CREATE TABLE IF NOT EXISTS assistant_threads')) {
        assert.match(sql, /course_id BIGINT UNSIGNED NULL/);
        assert.match(sql, /FOREIGN KEY\(course_id\) REFERENCES courses\(id\) ON DELETE CASCADE/);
      }
      if (sql.startsWith('SHOW COLUMNS')) return [[{ Null: nullable }]];
      if (sql.startsWith('ALTER')) {
        assert.equal(
          sql,
          'ALTER TABLE assistant_threads MODIFY COLUMN course_id BIGINT UNSIGNED NULL',
        );
        nullable = 'YES';
        alters++;
      }
    },
  };
  const sessions = new AssistantSessions(db, {});
  await sessions.init({ recover: false });
  assert.equal(nullable, 'YES');
  await sessions.init({ recover: false });
  assert.equal(alters, 1);
});

test('通用列表按用户分页，跳过课程和章节查询', async () => {
  const sessions = new AssistantSessions(
    {
      async query(sql, args) {
        assert.match(
          sql,
          /t.user_id=\? AND t.course_id IS NULL ORDER BY t.updated_at DESC,t.id DESC LIMIT 21 OFFSET \?/,
        );
        assert.doesNotMatch(sql, /course_chapters/);
        assert.deepEqual(args, [7, 20]);
        return [Array.from({ length: 21 }, (_, id) => ({ id, course_id: null, chapter_id: null }))];
      },
    },
    {},
  );
  const page = await sessions.list(7, { mode: 'general', page: '2' });
  assert.equal(page.items.length, 20);
  assert.equal(page.hasMore, true);
  assert.equal(page.items[0].scope_available, true);
});
