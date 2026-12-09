import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_TITLE, formatAdminTitle, formatStudentTitle } from './page-title.mjs';

test('学生端标签页标题优先显示当前课程名，其次按视图名称显示', () => {
  assert.equal(formatStudentTitle({ activeView: 'home' }), '学习首页 · 数有方');
  assert.equal(formatStudentTitle({ activeView: 'wrong-review' }), '错题复习 · 数有方');
  assert.equal(
    formatStudentTitle({ activeView: 'courses', courseTitle: '  高等数学  ' }),
    '高等数学 · 数有方',
  );
  assert.equal(formatStudentTitle({ activeView: 'unknown' }), DEFAULT_TITLE);
  assert.equal(formatStudentTitle(), DEFAULT_TITLE);
});

test('管理端标签页标题区分登录页与后台子页面', () => {
  assert.equal(formatAdminTitle(), '管理端登录 · 数有方');
  assert.equal(formatAdminTitle('用户管理'), '用户管理 · 数有方管理中心');
});
