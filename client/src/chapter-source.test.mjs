import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatChapterSourceSummary,
  isPdfMaterial,
  parseSourceRegions,
} from './chapter-source.mjs';

test('parseSourceRegions 兼容数组与 JSON 字符串并修正非法页码', () => {
  assert.deepEqual(parseSourceRegions(null), []);
  assert.deepEqual(parseSourceRegions('not-json'), []);
  assert.deepEqual(
    parseSourceRegions(JSON.stringify([{ materialId: '3', startPage: 5, endPage: 2 }])),
    [{ materialId: 3, startPage: 5, endPage: 5 }],
  );
});

test('formatChapterSourceSummary 清晰区分自动匹配、PDF 页码范围与非 PDF 全文', () => {
  const materials = [
    { id: 1, original_name: '高等数学.pdf', mime_type: 'application/pdf' },
    {
      id: 2,
      original_name: '课堂讲义.docx',
      mime_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    },
  ];
  assert.equal(isPdfMaterial(materials[0]), true);
  assert.equal(isPdfMaterial(materials[1]), false);
  assert.equal(
    formatChapterSourceSummary({ source_regions_json: null }, materials),
    '自动按章节标题匹配',
  );
  assert.equal(
    formatChapterSourceSummary(
      {
        source_regions_json: [
          { materialId: 1, startPage: 2, endPage: 5 },
          { materialId: 2, startPage: 1, endPage: 1 },
        ],
      },
      materials,
    ),
    '已指定：高等数学.pdf（第 2–5 页）、课堂讲义.docx（全文）',
  );
  assert.equal(
    formatChapterSourceSummary(
      { source_regions_json: [{ materialId: 1, startPage: 4, endPage: 4 }] },
      materials,
    ),
    '已指定：高等数学.pdf（第 4 页）',
  );
});
