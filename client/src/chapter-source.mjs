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
      startPage: Math.max(1, Math.min(300, Number(item?.startPage) || 1)),
      endPage: Math.max(1, Math.min(300, Number(item?.endPage) || Number(item?.startPage) || 1)),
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
