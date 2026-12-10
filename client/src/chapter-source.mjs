export const MAX_PDF_PAGE_NUMBER = 2000;
export const MAX_CHAPTER_SELECTED_PAGES = 300;

export function parseSourceRegions(raw) {
  if (!raw) return [];
  let value = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => ({
      materialId: Number(item?.materialId),
      startPage: Math.max(1, Math.min(MAX_PDF_PAGE_NUMBER, Number(item?.startPage) || 1)),
      endPage: Math.max(
        1,
        Math.min(MAX_PDF_PAGE_NUMBER, Number(item?.endPage) || Number(item?.startPage) || 1),
      ),
    }))
    .filter((item) => Number.isInteger(item.materialId) && item.materialId > 0)
    .map((item) => ({
      ...item,
      endPage: Math.max(item.startPage, item.endPage),
    }));
}

export function isPdfMaterial(material) {
  if (!material) return false;
  return (
    /\.pdf$/i.test(String(material.original_name || '')) ||
    String(material.mime_type || '').toLowerCase() === 'application/pdf'
  );
}

export function formatChapterSourceSummary(chapter, materials = []) {
  const regions = parseSourceRegions(chapter?.source_regions_json);
  if (!regions.length) return '自动按章节标题匹配';
  const byId = new Map(materials.map((item) => [Number(item.id), item]));
  const parts = regions.map((region) => {
    const material = byId.get(region.materialId);
    const name = material?.original_name || `资料 #${region.materialId}`;
    if (material && !isPdfMaterial(material)) return `${name}（全文）`;
    return region.startPage === region.endPage
      ? `${name}（第 ${region.startPage} 页）`
      : `${name}（第 ${region.startPage}–${region.endPage} 页）`;
  });
  return `已指定：${parts.join('、')}`;
}

export function validateChapterSources(materials = [], selection = {}, pageCounts = {}) {
  let totalSelectedPages = 0;
  for (const material of materials) {
    const item = selection[material.id];
    if (!item?.checked || !isPdfMaterial(material)) continue;
    const start = Number(item.startPage);
    const end = Number(item.endPage);
    const totalPages = Number(pageCounts[material.id]);
    const maxAllowed =
      Number.isInteger(totalPages) && totalPages > 0
        ? Math.min(totalPages, MAX_PDF_PAGE_NUMBER)
        : MAX_PDF_PAGE_NUMBER;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < 1) {
      return `“${material.original_name}”的页码需为大于 0 的整数`;
    }
    if (end < start) {
      return `“${material.original_name}”的页码范围无效，请确认结束页不小于起始页`;
    }
    if (start > maxAllowed || end > maxAllowed) {
      return Number.isInteger(totalPages) && totalPages > 0 && totalPages <= MAX_PDF_PAGE_NUMBER
        ? `“${material.original_name}”共 ${totalPages} 页，请选择 1 至 ${totalPages} 页`
        : `“${material.original_name}”的页码不能超过 ${maxAllowed} 页`;
    }
    totalSelectedPages += end - start + 1;
    if (totalSelectedPages > MAX_CHAPTER_SELECTED_PAGES) {
      return `单章最多选择 ${MAX_CHAPTER_SELECTED_PAGES} 页 PDF 原页，当前共选择 ${totalSelectedPages} 页，请缩小页码范围`;
    }
  }
  return '';
}
