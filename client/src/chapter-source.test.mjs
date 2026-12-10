import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatChapterSourceSummary,
  isPdfMaterial,
  parseSourceRegions,
  validateChapterSources,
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

test('validateChapterSources 按实际总页数拦截 PDF 越界页码并放行有效页码', () => {
  const materials = [
    { id: 1, original_name: '三页讲义.pdf', mime_type: 'application/pdf' },
    {
      id: 2,
      original_name: '讲义.docx',
      mime_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    },
  ];
  assert.equal(
    validateChapterSources(materials, { 1: { checked: true, startPage: 2, endPage: 2 } }, { 1: 3 }),
    '',
  );
  assert.match(
    validateChapterSources(materials, { 1: { checked: true, startPage: 4, endPage: 4 } }, { 1: 3 }),
    /共 3 页.*1 至 3 页/,
  );
  assert.match(
    validateChapterSources(materials, { 1: { checked: true, startPage: 3, endPage: 2 } }, { 1: 3 }),
    /结束页不小于起始页/,
  );
  assert.equal(
    validateChapterSources(materials, { 2: { checked: true, startPage: 1, endPage: 1 } }, { 1: 3 }),
    '',
  );
});

test('长 PDF 保留第 301 页持久化解析与校验，拒绝第 302 页及单章超 300 页', () => {
  const materials = [{ id: 1, original_name: '长教材.pdf', mime_type: 'application/pdf' }];
  assert.deepEqual(
    parseSourceRegions(JSON.stringify([{ materialId: 1, startPage: 301, endPage: 301 }])),
    [{ materialId: 1, startPage: 301, endPage: 301 }],
  );
  assert.equal(
    formatChapterSourceSummary(
      { source_regions_json: [{ materialId: 1, startPage: 301, endPage: 301 }] },
      materials,
    ),
    '已指定：长教材.pdf（第 301 页）',
  );
  assert.equal(
    validateChapterSources(
      materials,
      { 1: { checked: true, startPage: 301, endPage: 301 } },
      { 1: 301 },
    ),
    '',
  );
  assert.match(
    validateChapterSources(
      materials,
      { 1: { checked: true, startPage: 302, endPage: 302 } },
      { 1: 301 },
    ),
    /共 301 页.*1 至 301 页/,
  );
  assert.match(
    validateChapterSources(
      materials,
      { 1: { checked: true, startPage: 1, endPage: 301 } },
      { 1: 301 },
    ),
    /最多选择 300 页/,
  );
});
