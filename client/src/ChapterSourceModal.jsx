import { useEffect, useMemo, useState } from 'react';
import { requestJson as request } from './api-client.mjs';
import PaperDialog from './PaperDialog.jsx';
import {
  MAX_PDF_PAGE_NUMBER,
  formatChapterSourceSummary,
  isPdfMaterial,
  parseSourceRegions,
  validateChapterSources,
} from './chapter-source.mjs';

function buildSelectionMap(chapter, materials) {
  const existing = parseSourceRegions(chapter?.source_regions_json);
  const map = {};
  for (const material of materials) {
    const matched = existing.find((item) => item.materialId === Number(material.id));
    map[material.id] = matched
      ? { checked: true, startPage: matched.startPage, endPage: matched.endPage }
      : { checked: false, startPage: 1, endPage: isPdfMaterial(material) ? 3 : 1 };
  }
  return map;
}

export default function ChapterSourceModal({
  token,
  courseId,
  chapter,
  materials = [],
  onClose,
  onSaved,
}) {
  const [selection, setSelection] = useState(() => buildSelectionMap(chapter, materials));
  const [pageCounts, setPageCounts] = useState({});
  const [preview, setPreview] = useState(null);
  const [loadingPreview, setLoadingPreview] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  useEffect(() => {
    setSelection(buildSelectionMap(chapter, materials));
  }, [chapter, materials]);

  useEffect(() => {
    let cancelled = false;
    const pdfMaterials = materials.filter((material) => isPdfMaterial(material));
    if (!courseId || !pdfMaterials.length) {
      setPageCounts({});
      return undefined;
    }
    Promise.all(
      pdfMaterials.map(async (material) => {
        try {
          const info = await request(`courses/${courseId}/materials/${material.id}/reading-info`, {
            token,
          });
          const pages = Number(info?.pages);
          return [material.id, Number.isInteger(pages) && pages > 0 ? pages : null];
        } catch {
          return [material.id, null];
        }
      }),
    ).then((entries) => {
      if (cancelled) return;
      const counts = {};
      for (const [id, pages] of entries) {
        if (pages) counts[id] = pages;
      }
      setPageCounts(counts);
      setSelection((current) => {
        let changed = false;
        const next = { ...current };
        for (const [id, pages] of Object.entries(counts)) {
          const item = next[id];
          if (item && !item.checked && Number(item.endPage) > pages) {
            next[id] = {
              ...item,
              startPage: Math.min(Number(item.startPage) || 1, pages),
              endPage: Math.min(3, pages),
            };
            changed = true;
          }
        }
        return changed ? next : current;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [courseId, materials, token]);

  const loadPreview = async () => {
    if (!courseId || !chapter?.id) return;
    setLoadingPreview(true);
    try {
      const data = await request(`courses/${courseId}/chapters/${chapter.id}/content`, {
        token,
        errorMessage: '读取本章当前来源预览失败',
      });
      setPreview(data);
    } catch (reason) {
      setError(reason.message);
    } finally {
      setLoadingPreview(false);
    }
  };

  useEffect(() => {
    loadPreview();
  }, [courseId, chapter?.id]);

  const selectedSources = useMemo(
    () =>
      materials
        .filter((material) => selection[material.id]?.checked)
        .map((material) => {
          const item = selection[material.id];
          const pdf = isPdfMaterial(material);
          const startPage = Number(item?.startPage);
          const endPage = Number(item?.endPage);
          return {
            materialId: Number(material.id),
            startPage: pdf ? startPage : 1,
            endPage: pdf ? endPage : 1,
          };
        }),
    [materials, selection],
  );

  const validationError = useMemo(
    () => validateChapterSources(materials, selection, pageCounts),
    [materials, selection, pageCounts],
  );

  const toggleMaterial = (materialId) => {
    setError('');
    setSelection((current) => {
      const totalPages = pageCounts[materialId];
      const defaultEnd = totalPages ? Math.min(3, totalPages) : 3;
      return {
        ...current,
        [materialId]: {
          ...(current[materialId] || { startPage: 1, endPage: defaultEnd }),
          checked: !current[materialId]?.checked,
        },
      };
    });
  };

  const updatePage = (materialId, field, rawValue) => {
    setError('');
    const parsed = rawValue === '' ? '' : Math.max(1, Number(rawValue) || 1);
    setSelection((current) => ({
      ...current,
      [materialId]: {
        ...(current[materialId] || { checked: true, startPage: 1, endPage: 1 }),
        checked: true,
        [field]: parsed,
      },
    }));
  };

  const submitSources = async (sourcesPayload) => {
    setSaving(true);
    setError('');
    setStatus('');
    try {
      if (sourcesPayload) {
        const message = validateChapterSources(materials, selection, pageCounts);
        if (message) throw new Error(message);
      }
      const data = await request(`courses/${courseId}/chapters/${chapter.id}/sources`, {
        token,
        method: 'PUT',
        body: { sources: sourcesPayload },
        errorMessage: '保存章节来源失败',
      });
      await onSaved?.(data.chapter);
      setStatus(sourcesPayload ? '已更新本章来源，预览已同步刷新。' : '已恢复按章节标题自动匹配。');
      await loadPreview();
    } catch (reason) {
      setError(reason.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <PaperDialog
        busy={saving}
        onDismiss={onClose}
        className="record-modal student-dialog-wide chapter-source-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="chapter-source-modal-title"
      >
        <header className="modal-header">
          <div>
            <p className="eyebrow">章节资料来源</p>
            <h2 id="chapter-source-modal-title">{chapter.title}</h2>
          </div>
          <button type="button" aria-label="关闭章节来源设置" disabled={saving} onClick={onClose}>
            ×
          </button>
        </header>

        <div className="chapter-source-body">
          <p className="chapter-source-current">
            当前生效：{formatChapterSourceSummary(preview?.chapter || chapter, materials)}
          </p>

          <section className="chapter-source-picker" aria-label="选择资料和页码">
            <h3>选择本章使用的资料与页码</h3>
            {!materials.length ? (
              <p className="chapter-source-empty">本课程暂未导入资料，请先在资料库上传学习资料。</p>
            ) : (
              <ul className="chapter-source-list">
                {materials.map((material) => {
                  const item = selection[material.id] || {
                    checked: false,
                    startPage: 1,
                    endPage: 3,
                  };
                  const pdf = isPdfMaterial(material);
                  return (
                    <li key={material.id} className={item.checked ? 'is-selected' : ''}>
                      <label className="chapter-source-check">
                        <input
                          type="checkbox"
                          checked={Boolean(item.checked)}
                          disabled={saving}
                          onChange={() => toggleMaterial(material.id)}
                        />
                        <span>{material.original_name}</span>
                      </label>
                      {pdf ? (
                        <div className="chapter-source-pages">
                          <label>
                            第
                            <input
                              type="number"
                              min={1}
                              max={
                                pageCounts[material.id]
                                  ? Math.min(pageCounts[material.id], MAX_PDF_PAGE_NUMBER)
                                  : MAX_PDF_PAGE_NUMBER
                              }
                              value={item.startPage}
                              disabled={saving}
                              aria-label={`${material.original_name} 起始页`}
                              onChange={(event) =>
                                updatePage(material.id, 'startPage', event.target.value)
                              }
                            />
                            页
                          </label>
                          <span>至</span>
                          <label>
                            第
                            <input
                              type="number"
                              min={1}
                              max={
                                pageCounts[material.id]
                                  ? Math.min(pageCounts[material.id], MAX_PDF_PAGE_NUMBER)
                                  : MAX_PDF_PAGE_NUMBER
                              }
                              value={item.endPage}
                              disabled={saving}
                              aria-label={`${material.original_name} 结束页`}
                              onChange={(event) =>
                                updatePage(material.id, 'endPage', event.target.value)
                              }
                            />
                            页
                          </label>
                          {pageCounts[material.id] ? (
                            <span className="chapter-source-badge">
                              共 {pageCounts[material.id]} 页
                            </span>
                          ) : null}
                        </div>
                      ) : (
                        <span className="chapter-source-badge">
                          全文关联
                          {material.text_length ? `（约 ${material.text_length} 字）` : ''}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="chapter-source-preview" aria-label="本章将使用的内容预览">
            <h3>本章将使用的内容预览</h3>
            {loadingPreview ? (
              <p className="chapter-source-empty">正在读取本章内容预览…</p>
            ) : preview?.found && preview.sections?.length ? (
              <ul className="chapter-source-preview-list">
                {preview.sections.map((section, index) => (
                  <li key={`${section.materialId}-${index}`}>
                    <strong>
                      {section.materialName}
                      {section.originalPages?.length
                        ? ` · 第 ${section.originalPages[0]}–${section.originalPages[section.originalPages.length - 1]} 页（PDF 原页）`
                        : section.corrected
                          ? ' · 已校正文本'
                          : ' · 提取文本'}
                    </strong>
                    {section.content ? (
                      <p>
                        {section.content.replace(/\s+/g, ' ').trim().slice(0, 220)}
                        {section.content.trim().length > 220 ? '…' : ''}
                      </p>
                    ) : section.originalPages?.length ? (
                      <p>
                        问答、摘要与阅读将直接使用上述 PDF 原页（共 {section.originalPages.length}{' '}
                        页）。
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="chapter-source-empty">
                当前未匹配到本章内容。请在上方勾选资料（PDF 可指定页码）后点击保存。
              </p>
            )}
          </section>

          {status && (
            <p className="practice-save-state" role="status">
              {status}
            </p>
          )}
          {(validationError || error) && (
            <p className="form-error" role="alert">
              {validationError || error}
            </p>
          )}
        </div>

        <footer className="rename-actions">
          <button type="button" disabled={saving} onClick={() => submitSources(null)}>
            恢复自动匹配
          </button>
          <button type="button" disabled={saving} onClick={onClose}>
            关闭
          </button>
          <button
            type="button"
            className="primary"
            disabled={saving || !selectedSources.length || Boolean(validationError)}
            onClick={() => submitSources(selectedSources)}
          >
            {saving ? '保存中…' : '保存来源设置'}
          </button>
        </footer>
      </PaperDialog>
    </div>
  );
}
