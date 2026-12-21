import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCreateThreadBody,
  buildThreadsQuery,
  resolveInitialAssistantMode,
} from './assistant-mode.mjs';

test('resolveInitialAssistantMode 在无课程时默认进入通用模式，带章节跳转时优先课程模式', () => {
  assert.equal(resolveInitialAssistantMode({ courses: [], savedMode: null }), 'general');
  assert.equal(resolveInitialAssistantMode({ courses: [], savedMode: 'course' }), 'general');
  assert.equal(
    resolveInitialAssistantMode({ courses: [{ id: 1 }], savedMode: 'general' }),
    'general',
  );
  assert.equal(
    resolveInitialAssistantMode({
      courses: [{ id: 1 }],
      savedMode: 'general',
      savedCourseId: '1',
      hasTargetChapter: true,
    }),
    'course',
  );
});

test('通用模式与课程模式生成明确的线程查询与创建参数', () => {
  assert.equal(buildThreadsQuery({ mode: 'general', page: 2 }), 'threads?mode=general&page=2');
  assert.equal(
    buildThreadsQuery({ mode: 'course', courseId: '5', page: 1 }),
    'threads?courseId=5&page=1',
  );
  assert.deepEqual(
    buildCreateThreadBody({ id: 't1', mode: 'general', courseId: '5', chapterId: '9' }),
    { id: 't1', mode: 'general', courseId: null, chapterId: null },
  );
  assert.deepEqual(
    buildCreateThreadBody({ id: 't2', mode: 'course', courseId: '5', chapterId: '9' }),
    { id: 't2', courseId: 5, chapterId: 9 },
  );
});
