export function readCourseRoute(pathname) {
  if (/^\/courses\/?$/.test(pathname)) return { courseId: null, chapterId: null };
  const match = /^\/courses\/([1-9]\d*)(?:\/chapters\/([1-9]\d*))?\/?$/.exec(pathname);
  if (!match) return null;
  const courseId = Number(match[1]);
  const chapterId = match[2] ? Number(match[2]) : null;
  if (!Number.isSafeInteger(courseId) || (chapterId !== null && !Number.isSafeInteger(chapterId)))
    return null;
  return { courseId, chapterId };
}

export function coursePath(courseId, chapterId) {
  if (!courseId) return '/courses';
  const path = `/courses/${courseId}`;
  return chapterId ? `${path}/chapters/${chapterId}` : path;
}

export function courseEntryTarget(route, state) {
  const sameCourse = state?.mathAuthView === 'course' && Number(state.courseId) === route.courseId;
  const target = sameCourse ? state.navigationTarget : null;
  if (route.chapterId && Number(target?.chapterId) !== route.chapterId)
    return { chapterId: route.chapterId };
  return target || (sameCourse && state.chapterId ? { chapterId: state.chapterId } : null);
}
