import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createPdfCoverReader, parsePdfCoverDecision } from './pdf-cover.js';
import { CourseCovers } from './course-covers.js';
import { MaterialImportJobs } from './material-import-jobs.js';
import { saveMaterials } from './material-import.js';
import { PDFDocument, StandardFonts } from 'pdf-lib';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9RYVFHYAAAAASUVORK5CYII=',
  'base64',
);
const course = { id: 4, user_id: 2, title: '语文' };
const titleHash = crypto
  .createHash('sha256')
  .update(JSON.stringify([course.title]))
  .digest('hex');
const draft = {
  id: 8,
  course_id: 4,
  import_material_id: 10,
  content_hash: titleHash,
  base_revision: '',
  base_version: 0,
  instructions: '',
};

test('首页判断接受有效布尔结果，拒绝无效结果；低置信度不冒认原封面', () => {
  assert.deepEqual(parsePdfCoverDecision('{"isCover":true,"confidence":0.95}'), { suitable: true });
  assert.equal(
    parsePdfCoverDecision('```json\n{"isCover":true,"confidence":0.2}\n```').suitable,
    false,
  );
  assert.equal(parsePdfCoverDecision('{"isCover":false,"confidence":1}').suitable, false);
  for (const answer of [
    '',
    '{}',
    '{"isCover":"false","confidence":1}',
    '{"isCover":true,"confidence":2}',
  ])
    assert.throws(() => parsePdfCoverDecision(answer), /判断结果无效/);
});

test('仅发送物理首页并按用户设置选模型，接受素色原封面且不改原图', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cover-first-page-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const filename = path.join(root, 'page.png');
  await fs.writeFile(filename, png);
  let called = 0;
  const read = createPdfCoverReader({
    db: {
      execute: async (_sql, args) => {
        assert.deepEqual(args, [10, 4]);
        return [[{ id: 10, stored_name: 'book.pdf', original_name: '课本.pdf' }]];
      },
    },
    renderPage: async (material, page) => {
      assert.equal(page, 1);
      assert.equal(material.id, 10);
      return filename;
    },
    ask: async (messages, model, _signal, options) => {
      called++;
      assert.equal(model, undefined);
      assert.equal(options.userId, 2);
      assert.match(messages[0].content, /鲜艳色彩不是必要条件/);
      assert.equal(messages[1].content.filter((part) => part.type === 'image_url').length, 1);
      return '{"isCover":true,"confidence":0.95}';
    },
  });
  const image = await read({ course, materialId: 10 });
  assert(image.buffer.equals(png));
  assert.equal(image.extension, 'png');
  assert.equal(called, 1);
});

test('目录/正文判断可触发回退；错误和不支持图片的模型不会被当作“不是封面”', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cover-decision-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const filename = path.join(root, 'page.png');
  await fs.writeFile(filename, png);
  const options = {
    db: { execute: async () => [[{ id: 10, stored_name: 'b.pdf', original_name: 'b.pdf' }]] },
    renderPage: async () => filename,
  };
  const read = createPdfCoverReader({
    ...options,
    ask: async () => '{"isCover":false,"confidence":0.99}',
  });
  assert.equal(await read({ course, materialId: 10 }), null);
  const unavailable = createPdfCoverReader({
    ...options,
    ask: async () => {
      throw Error('不支持图片输入');
    },
  });
  await assert.rejects(unavailable({ course, materialId: 10 }), /不支持图片输入/);
  const cancelled = new AbortController();
  cancelled.abort();
  await assert.rejects(read({ course, materialId: 10, signal: cancelled.signal }), {
    name: 'AbortError',
  });
});

function fixture({
  read = async () => ({ buffer: png, extension: 'png' }),
  current = { filename: null, version: 0 },
  material = true,
  status = 'running',
  enabled = false,
} = {}) {
  const writes = [];
  const connection = {
    beginTransaction: async () => writes.push('begin'),
    commit: async () => writes.push('commit'),
    rollback: async () => writes.push('rollback'),
    release: () => {},
    execute: async (sql, args) => {
      if (sql.startsWith('SELECT status')) return [[{ status }]];
      if (sql.startsWith('SELECT id FROM course_materials')) return [material ? [{ id: 10 }] : []];
      if (sql.startsWith('SELECT id FROM course_cover_drafts')) return [[]];
      writes.push({ sql, args });
      return [{ insertId: 8, affectedRows: 1 }];
    },
  };
  const manager = {
    config: { enabled, apiKey: enabled ? 'fixture' : '' },
    runtime: { snapshot: () => ({ generationEnabled: true }), run: async (callback) => callback() },
    reserve: async () => true,
    generationConfig: async () => ({ model: 'selected-image-model' }),
    generateImage: async (config) => {
      assert.equal(config.model, 'selected-image-model');
      writes.push('generate');
      return { buffer: png, extension: 'png' };
    },
  };
  const covers = new CourseCovers(
    { execute: connection.execute, getConnection: async () => connection },
    manager,
    { readPdfCover: read, assertCourse: async () => {} },
  );
  covers.course = async () => course;
  covers.current = async () => current;
  return { covers, connection, writes };
}

test('适用首页直接采用，不需要启用生图服务或占用生图额度', async () => {
  let published;
  const { covers } = fixture();
  covers.publishImported = async (_draft, image, source) => {
    published = { image, source };
  };
  await covers.run(draft);
  assert.equal(published.source, 'pdf');
  assert(published.image.buffer.equals(png));
});

test('首页不适用才调用设置中的生图模型并自动采用，判断出错不生图', async () => {
  const { covers, writes } = fixture({ read: async () => null, enabled: true });
  let published;
  covers.publishImported = async (_draft, _image, source) => {
    published = source;
  };
  await covers.run(draft);
  assert.equal(writes.filter((item) => item === 'generate').length, 1);
  assert.equal(published, 'ai');
  const failure = fixture({
    read: async () => {
      throw Error('network failure');
    },
    enabled: true,
  });
  await failure.covers.run(draft);
  assert(!failure.writes.includes('generate'));
  assert(failure.writes.some((item) => item.sql?.includes("status='failed'")));
});

test('用户改过封面、删除资料或取消任务后，自动封面不能覆盖或产生残留文件', async (t) => {
  for (const options of [
    { current: { filename: 'user.png', version: 1 } },
    { material: false },
    { status: 'discarded' },
  ]) {
    const { covers, writes } = fixture(options);
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cover-conflict-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    covers.root = root;
    await assert.rejects(covers.publishImported(draft, { buffer: png, extension: 'png' }, 'pdf'));
    assert(writes.includes('rollback'));
    assert.deepEqual(await fs.readdir(root), []);
    assert(!writes.some((item) => item.sql?.startsWith('INSERT INTO course_covers')));
  }
});

test('新导入只挑第一份PDF入持久队列，已有手选封面不自动改写', async () => {
  const f = fixture();
  await f.covers.enqueueImported(f.connection, 2, 4, [
    { id: 9, original_name: 'notes.docx' },
    { id: 10, original_name: '课本.PDF' },
    { id: 11, original_name: '附录.pdf' },
  ]);
  const insert = f.writes.find((item) => item.sql?.startsWith('INSERT INTO course_cover_drafts'));
  assert.equal(insert.args.at(-1), 10);
  const manual = fixture({ current: { filename: null, version: 1 } });
  await manual.covers.enqueueImported(manual.connection, 2, 4, [
    { id: 10, original_name: 'b.pdf' },
  ]);
  assert(!manual.writes.some((item) => item.sql?.startsWith('INSERT')));
});

test('封面入队和资料保存使用同一事务，后台任务在提交后才开始AI处理', async () => {
  const events = [];
  const connection = {
    beginTransaction: async () => {},
    commit: async () => events.push('commit'),
    rollback: async () => events.push('rollback'),
    release: () => {},
    execute: async (sql) => (sql.startsWith('SELECT') ? [[{ id: 8 }]] : [{ insertId: 10 }]),
  };
  const covers = {
    enqueueImported: async (conn) => {
      assert.equal(conn, connection);
      events.push('enqueue');
    },
    pump: async () => events.push('pump'),
  };
  const jobs = new MaterialImportJobs({
    db: { getConnection: async () => connection, execute: async () => [{}] },
    uploadRoot: os.tmpdir(),
    getOwnedCourse: async () => course,
    normalizeUploadedName: (name) => name,
    processMaterial: async () => ({ extractedText: '', previewName: null }),
    courseCovers: covers,
  });
  await jobs.processJob({
    id: 8,
    user_id: 2,
    course_id: 4,
    files_json: [{ filename: 'b.pdf', originalname: 'b.pdf' }],
  });
  assert.deepEqual(events, ['enqueue', 'commit', 'pump']);
  events.length = 0;
  await saveMaterials({ getConnection: async () => connection }, 4, [], async (conn) => {
    assert.equal(conn, connection);
    events.push('enqueue');
  });
  assert.deepEqual(events, ['enqueue', 'commit']);
});

test('自动采用成功时保存真实图片和来源，同一事务更新任务状态', async (t) => {
  const f = fixture();
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cover-publish-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  f.covers.root = root;
  await f.covers.publishImported(draft, { buffer: png, extension: 'png' }, 'pdf');
  const cover = f.writes.find((item) => item.sql?.startsWith('INSERT INTO course_covers'));
  assert.equal(cover.args[1], 'pdf');
  assert((await fs.readFile(path.join(root, cover.args[2]))).equals(png));
  assert(f.writes.some((item) => item.sql?.includes("status='adopted'")));
  assert.equal(f.writes.at(-1), 'commit');
});

test('数据库迁移可重复执行；自动任务重启后恢复，手动任务保持原来的中断提示', async () => {
  const statements = [];
  const f = fixture();
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cover-init-'));
  try {
    f.covers.root = root;
    f.covers.db = {
      query: async (sql) => {
        statements.push(sql);
        return [[{ Field: 'import_material_id' }]];
      },
      execute: async (sql) => {
        statements.push(sql);
        return [{}];
      },
    };
    f.covers.pump = async () => {};
    await f.covers.init();
    assert(!statements.some((sql) => sql.startsWith('ALTER')));
    assert(
      statements.some(
        (sql) => sql.includes("status='queued'") && sql.includes('import_material_id IS NOT NULL'),
      ),
    );
    assert(
      statements.some(
        (sql) => sql.includes("status='failed'") && sql.includes('import_material_id IS NULL'),
      ),
    );
  } finally {
    clearInterval(f.covers.timer);
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('真实两页PDF只渲染首页，首图可解码且可直接保存为封面', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'pdf-cover-render-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  pdf.addPage([320, 480]).drawText('TEXTBOOK COVER', { x: 32, y: 360, size: 22, font });
  pdf.addPage([320, 480]).drawText('CONTENTS PAGE', { x: 32, y: 360, size: 22, font });
  await fs.writeFile(path.join(root, 'book.pdf'), await pdf.save());
  const read = createPdfCoverReader({
    db: { execute: async () => [[{ id: 10, stored_name: 'book.pdf', original_name: 'book.pdf' }]] },
    uploadRoot: root,
    previewRoot: root,
    ask: async () => '{"isCover":true,"confidence":0.99}',
  });
  const image = await read({ course, materialId: 10 });
  assert(image.buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])));
  const files = await fs.readdir(root);
  assert(files.includes('original-10-1.png'));
  assert(!files.includes('original-10-2.png'));
  const f = fixture();
  f.covers.root = root;
  await f.covers.publishImported(draft, image, 'pdf');
});
