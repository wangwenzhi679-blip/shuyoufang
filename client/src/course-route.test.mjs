import assert from 'node:assert/strict';
import test from 'node:test';
import { courseEntryTarget, coursePath, readCourseRoute } from './course-route.mjs';

test('course paths round-trip for list, course, and chapter entries', () => {
  for (const [courseId, chapterId] of [
    [null, null],
    [42, null],
    [42, 7],
  ]) {
    const path = coursePath(courseId, chapterId);
    assert.deepEqual(readCourseRoute(path), { courseId, chapterId });
    assert.deepEqual(readCourseRoute(path + '/'), { courseId, chapterId });
  }
  for (const path of [
    '/',
    '/admin',
    '/courses/0',
    '/courses/2/chapters/3/notes',
    '/courses/9007199254740992',
  ])
    assert.equal(readCourseRoute(path), null);
});

test('an explicit chapter link takes precedence over unrelated history state', () => {
  const route = readCourseRoute('/courses/42/chapters/7');
  const navigationTarget = { chapterId: 7, tab: 'notes' };
  const state = { mathAuthView: 'course', courseId: 42, navigationTarget };
  assert.deepEqual(courseEntryTarget(route, state), navigationTarget);
  assert.deepEqual(courseEntryTarget(route, { ...state, courseId: 11 }), { chapterId: 7 });
  assert.deepEqual(
    courseEntryTarget(route, {
      ...state,
      navigationTarget: { chapterId: 9, practiceId: 3 },
    }),
    { chapterId: 7 },
  );
});
