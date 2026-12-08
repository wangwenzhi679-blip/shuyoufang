import assert from 'node:assert/strict';
import test from 'node:test';
import { getAlmanacDisplay } from './almanac.mjs';

test('按现实公历月份与北京时间二十四节气返回时节签内容', () => {
  const samples = [
    ['2026-01-20T06:00:00+08:00', '大寒', '一月'],
    ['2026-02-04T12:00:00+08:00', '立春', '二月'],
    ['2026-03-20T12:00:00+08:00', '春分', '三月'],
    ['2026-06-21T12:00:00+08:00', '夏至', '六月'],
    ['2026-10-08T12:00:00+08:00', '寒露', '十月'],
    ['2026-11-07T12:00:00+08:00', '立冬', '十一月'],
    ['2026-12-08T12:00:00+08:00', '大雪', '十二月'],
    ['2026-12-22T12:00:00+08:00', '冬至', '十二月'],
  ];
  for (const [iso, expectedTerm, expectedMonth] of samples) {
    const result = getAlmanacDisplay(new Date(iso));
    assert.equal(result.term, expectedTerm, `${iso} term`);
    assert.deepEqual(result.termChars, [...expectedTerm]);
    assert.equal(result.monthLabel, expectedMonth, `${iso} month`);
    assert.equal(result.ariaLabel, `时节签：${expectedTerm} ${expectedMonth}宜读书`);
  }
});

test('跨 UTC 日期边界仍按北京时间切换月份', () => {
  // 2026-12-01 00:30 北京时间 = 2026-11-30 16:30 UTC
  const result = getAlmanacDisplay(new Date('2026-11-30T16:30:00Z'));
  assert.equal(result.monthLabel, '十二月');
  assert.equal(result.term, '小雪');
});
