import test from 'node:test';
import assert from 'node:assert/strict';
import { formatPracticeReviewResult } from './review-feedback.mjs';

test('formatPracticeReviewResult 清晰区分首次新增、重复已有与部分重叠，并兼容旧字符串回调', () => {
  const first = formatPracticeReviewResult(2, '已安排 10 次复习，分 5 轮回看。', {
    created: 10,
    existing: 0,
  });
  assert.match(first, /已新增 10 条/);
  assert.doesNotMatch(first, /已有/);

  const repeated = formatPracticeReviewResult(
    2,
    '已安排 0 次复习，另有 10 次已有安排，分 5 轮回看。',
    {
      created: 0,
      existing: 10,
    },
  );
  assert.match(repeated, /已有 10 条/);
  assert.doesNotMatch(repeated, /已新增/);

  const mixed = formatPracticeReviewResult(2, '', { created: 6, existing: 4 });
  assert.match(mixed, /已新增 6 条/);
  assert.match(mixed, /已有 4 条/);

  assert.equal(formatPracticeReviewResult(2, '旧版回调文案'), '旧版回调文案');
});
