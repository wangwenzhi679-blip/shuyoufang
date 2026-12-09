// 按当前所在页面与课程动态生成浏览器标签页标题
export const DEFAULT_TITLE = '数有方 · 研习空间';

const STUDENT_VIEW_TITLES = {
  home: '学习首页',
  courses: '我的课程',
  assistant: 'AI 学习助手',
  'wrong-review': '错题复习',
  plans: '学习计划',
  search: '搜索学习内容',
};

export function formatStudentTitle({ activeView, courseTitle } = {}) {
  const trimmedCourse = typeof courseTitle === 'string' ? courseTitle.trim() : '';
  if (trimmedCourse) return `${trimmedCourse} · 数有方`;
  const viewLabel = STUDENT_VIEW_TITLES[activeView];
  return viewLabel ? `${viewLabel} · 数有方` : DEFAULT_TITLE;
}

export function formatAdminTitle(pageLabel = '') {
  const label = typeof pageLabel === 'string' ? pageLabel.trim() : '';
  return label ? `${label} · 数有方管理中心` : '管理端登录 · 数有方';
}
