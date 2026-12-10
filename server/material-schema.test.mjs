import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { ensureMaterialPreviewColumn } from './material-import.js';
import { createChapterSummarySource } from './chapter-summary-source.js';

test('schema.sql 包含 course_materials.preview_name，启动迁移可自动补齐旧库缺失列', async () => {
  const schemaPath = path.resolve(import.meta.dirname, '..', 'database', 'schema.sql');
  const sql = await fs.readFile(schemaPath, 'utf8');
  const tableMatch = sql.match(/CREATE TABLE IF NOT EXISTS course_materials\s*\(([\s\S]*?)\);/);
  assert.ok(tableMatch, 'schema.sql should define course_materials');
  assert.match(tableMatch[1], /\bpreview_name\s+VARCHAR\(255\)\s+NULL/i);

  const executed = [];
  await ensureMaterialPreviewColumn({
    query: async (q) => {
      executed.push(q);
      return [[]];
    },
  });
  assert.equal(executed.length, 2);
  assert.match(
    executed[1],
    /^ALTER TABLE course_materials ADD COLUMN preview_name VARCHAR\(255\) NULL/i,
  );

  const skipped = [];
  await ensureMaterialPreviewColumn({
    query: async (q) => {
      skipped.push(q);
      return [[{ Field: 'preview_name' }]];
    },
  });
  assert.equal(skipped.length, 1);
});

test('手动关联非 PDF 资料（如 Word/PPT）时章节摘要来源可直接使用提取正文', async () => {
  const read = createChapterSummarySource({ uploadRoot: process.cwd() });
  const sections = await read(
    {
      id: 9,
      title: '手动章节',
      source_regions_json: [{ materialId: 5, startPage: 1, endPage: 1 }],
    },
    [
      {
        id: 5,
        original_name: '导数讲义.docx',
        stored_name: 'lecture.docx',
        extracted_text: '导数定义与几何意义的核心讲解内容。',
      },
    ],
  );
  assert.equal(sections.length, 1);
  assert.equal(sections[0].materialId, 5);
  assert.equal(sections[0].name, '导数讲义.docx');
  assert.match(sections[0].content, /导数定义/);
});
