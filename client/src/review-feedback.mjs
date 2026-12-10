export function formatPracticeReviewResult(questionCount, message, result) {
  const payload = result && typeof result === 'object' ? result : null;
  const hasCounts =
    payload &&
    Number.isFinite(Number(payload.created)) &&
    Number.isFinite(Number(payload.existing));
  if (hasCounts) {
    const created = Number(payload.created);
    const existing = Number(payload.existing);
    if (created > 0 && existing > 0) {
      return `已为本次 ${questionCount} 道错题安排复习：已新增 ${created} 条，已有 ${existing} 条。`;
    }
    if (created > 0) {
      return `已为本次 ${questionCount} 道错题安排复习：已新增 ${created} 条。`;
    }
    if (existing > 0) {
      return `本次 ${questionCount} 道错题在所选日期已有 ${existing} 条复习日程，未重复新增。`;
    }
  }
  if (typeof message === 'string' && message.trim()) return message.trim();
  return `已完成本次 ${questionCount} 道错题的复习安排。`;
}
