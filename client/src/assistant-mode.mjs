export const GENERAL_SCOPE_KEY = 'general';

export function resolveInitialAssistantMode({
  courses = [],
  savedMode,
  savedCourseId,
  hasTargetChapter,
}) {
  if (
    hasTargetChapter &&
    savedCourseId &&
    courses.some((c) => String(c.id) === String(savedCourseId))
  ) {
    return 'course';
  }
  if (savedMode === 'general') return 'general';
  if (savedMode === 'course' && courses.length > 0) return 'course';
  return courses.length > 0 ? 'course' : 'general';
}

export function buildThreadsQuery({ mode, courseId, page = 1 }) {
  if (mode === 'general') {
    return `threads?mode=general&page=${page}`;
  }
  return `threads?courseId=${courseId}&page=${page}`;
}

export function buildCreateThreadBody({ id, mode, courseId, chapterId }) {
  if (mode === 'general') {
    return {
      id,
      mode: 'general',
      courseId: null,
      chapterId: null,
    };
  }
  return {
    id,
    courseId: Number(courseId),
    chapterId: chapterId ? Number(chapterId) : null,
  };
}
