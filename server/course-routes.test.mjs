import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { registerCourseRoutes } from './course-routes.js';

function setup(overrides = {}) {
  const routes = new Map();
  const auth = () => {};
  const dependencies = {
    auth,
    asyncRoute: (handler) => handler,
    parseId: (_res, value) => Number(value),
    validationError: (res) => res.status(400).json({ message: 'invalid' }),
    getOwnedCourse: async () => ({ id: 1 }),
    db: {
      execute: async () => {
        throw new Error('Unexpected database write');
      },
    },
    ...overrides,
  };
  const app = Object.fromEntries(
    ['put', 'post', 'delete'].map((method) => [
      method,
      (path, ...handlers) => routes.set(`${method} ${path}`, handlers),
    ]),
  );
  registerCourseRoutes(app, dependencies);
  return {
    routes,
    auth,
    call: (key, body = {}) => {
      const response = {
        code: 200,
        body: null,
        status(code) {
          this.code = code;
          return this;
        },
        json(value) {
          this.body = value;
          return this;
        },
        end() {
          return this;
        },
      };
      const handler = routes.get(key).at(-1);
      return handler(
        { params: { courseId: '1', chapterId: '2' }, user: { sub: 3 }, body },
        response,
      ).then(() => response);
    },
  };
}

test('七个课程写入接口全部保留鉴权中间件', () => {
  const { routes, auth } = setup();
  assert.equal(routes.size, 7);
  for (const handlers of routes.values()) assert.equal(handlers[0], auth);
});

test('课程更新拒绝无效输入及无归属课程，不写入数据库', async () => {
  const context = setup({ getOwnedCourse: async () => null });
  assert.equal((await context.call('put /api/courses/:courseId', { title: '' })).code, 400);
  assert.equal((await context.call('put /api/courses/:courseId', { title: '数学' })).code, 404);
});

test('成功删除课程才取消对应导入和 AI，删除无权访问课程不能干扰任务', async () => {
  for (const affectedRows of [0, 1]) {
    const cancelled = [];
    const context = setup({
      db: { execute: async () => [[]] },
      courseCovers: { removeCourse: async () => ({ affectedRows }) },
      importJobs: {
        courseFiles: async () => [],
        cancelCourse: (id) => cancelled.push(['import', id]),
      },
      cancelCourseGeneration: (id) => cancelled.push(['ai', id]),
      removeMaterialFiles: () => false,
    });
    const response = await context.call('delete /api/courses/:courseId');
    assert.equal(response.code, affectedRows ? 200 : 404);
    assert.deepEqual(
      cancelled,
      affectedRows
        ? [
            ['import', 1],
            ['ai', 1],
          ]
        : [],
    );
  }
});

test('章节排序不接受重复或缺失的章节编号', async () => {
  const context = setup({ db: { execute: async () => [[{ id: 1 }, { id: 2 }]] } });
  for (const chapterIds of [[1, 1], [1]]) {
    const response = await context.call('put /api/courses/:courseId/chapters/order', {
      chapterIds,
    });
    assert.equal(response.code, 400);
  }
});

test('章节排序成功提交，写入失败回滚，两种情况均释放连接', async () => {
  for (const fail of [false, true]) {
    const events = [];
    const connection = {
      beginTransaction: async () => events.push('begin'),
      execute: async (_sql, values) => {
        events.push(values);
        if (fail) throw new Error('write failed');
      },
      commit: async () => events.push('commit'),
      rollback: async () => events.push('rollback'),
      release: () => events.push('release'),
    };
    const context = setup({
      db: {
        execute: async () => [[{ id: 1 }, { id: 2 }]],
        getConnection: async () => connection,
      },
    });
    const action = context.call('put /api/courses/:courseId/chapters/order', {
      chapterIds: [2, 1],
    });
    if (fail) await assert.rejects(action, /write failed/);
    else assert.equal((await action).code, 204);
    assert.equal(events.at(-2), fail ? 'rollback' : 'commit');
    assert.equal(events.at(-1), 'release');
    assert.deepEqual(events[1], [1, 2, 1]);
  }
});

test('章节来源设置校验页码与课程归属，并支持指定与清空恢复自动匹配', async () => {
  let savedJson = 'unset';
  const context = setup({
    db: {
      execute: async (sql, params) => {
        if (sql.startsWith('SELECT id FROM course_chapters')) return [[{ id: 2 }]];
        if (sql.startsWith('SELECT id,original_name,stored_name FROM course_materials'))
          return [
            [
              { id: 10, original_name: 'lecture.pdf', stored_name: 'lecture.pdf' },
              { id: 11, original_name: 'notes.docx', stored_name: 'notes.docx' },
            ],
          ];
        if (sql.startsWith('UPDATE course_chapters SET source_regions_json=?')) {
          savedJson = params[0];
          return [{ affectedRows: 1 }];
        }
        if (sql.startsWith('SELECT id,course_id,title'))
          return [[{ id: 2, course_id: 1, title: '第一章', source_regions_json: savedJson }]];
        throw new Error('Unexpected SQL: ' + sql);
      },
    },
  });

  const reversed = await context.call('put /api/courses/:courseId/chapters/:chapterId/sources', {
    sources: [{ materialId: 10, startPage: 5, endPage: 2 }],
  });
  assert.equal(reversed.code, 400);

  const foreign = await context.call('put /api/courses/:courseId/chapters/:chapterId/sources', {
    sources: [{ materialId: 999, startPage: 1, endPage: 2 }],
  });
  assert.equal(foreign.code, 400);

  const saved = await context.call('put /api/courses/:courseId/chapters/:chapterId/sources', {
    sources: [
      { materialId: 10, startPage: 2, endPage: 4 },
      { materialId: 11, startPage: 3, endPage: 6 },
    ],
  });
  assert.equal(saved.code, 200);
  assert.deepEqual(saved.body.sources, [
    { materialId: 10, startPage: 2, endPage: 4 },
    { materialId: 11, startPage: 1, endPage: 1 },
  ]);
  assert.equal(
    savedJson,
    JSON.stringify([
      { materialId: 10, startPage: 2, endPage: 4 },
      { materialId: 11, startPage: 1, endPage: 1 },
    ]),
  );

  const cleared = await context.call('put /api/courses/:courseId/chapters/:chapterId/sources', {
    sources: null,
  });
  assert.equal(cleared.code, 200);
  assert.equal(savedJson, null);
  assert.deepEqual(cleared.body.sources, []);
});

test('PDF 章节选页按真实总页数拦截越界写入并保留既有有效来源', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'shuyoufang-pdf-pages-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const doc = await PDFDocument.create();
  doc.addPage();
  doc.addPage();
  doc.addPage();
  await fs.writeFile(path.join(dir, 'three-pages.pdf'), await doc.save());

  let savedJson = null;
  let updates = 0;
  const context = setup({
    uploadRoot: dir,
    db: {
      execute: async (sql, params) => {
        if (sql.startsWith('SELECT id FROM course_chapters')) return [[{ id: 2 }]];
        if (sql.startsWith('SELECT id,original_name,stored_name FROM course_materials'))
          return [[{ id: 10, original_name: '三页讲义.pdf', stored_name: 'three-pages.pdf' }]];
        if (sql.startsWith('UPDATE course_chapters SET source_regions_json=?')) {
          updates++;
          savedJson = params[0];
          return [{ affectedRows: 1 }];
        }
        if (sql.startsWith('SELECT id,course_id,title'))
          return [[{ id: 2, course_id: 1, title: '第一章', source_regions_json: savedJson }]];
        throw new Error('Unexpected SQL: ' + sql);
      },
    },
  });

  const valid = await context.call('put /api/courses/:courseId/chapters/:chapterId/sources', {
    sources: [{ materialId: 10, startPage: 2, endPage: 2 }],
  });
  assert.equal(valid.code, 200);
  assert.equal(updates, 1);
  assert.equal(savedJson, JSON.stringify([{ materialId: 10, startPage: 2, endPage: 2 }]));

  const overflow = await context.call('put /api/courses/:courseId/chapters/:chapterId/sources', {
    sources: [{ materialId: 10, startPage: 4, endPage: 4 }],
  });
  assert.equal(overflow.code, 422);
  assert.equal(overflow.body.totalPages, 3);
  assert.match(overflow.body.message, /共 3 页/);
  assert.match(overflow.body.message, /1 至 3 页/);
  assert.equal(updates, 1);
  assert.equal(savedJson, JSON.stringify([{ materialId: 10, startPage: 2, endPage: 2 }]));
});

test('长 PDF 允许保存第 301 页，拒绝第 302 页并保留单章 300 页上限', async () => {
  let savedJson = null;
  let updates = 0;
  const context = setup({
    getMaterialPageCount: async () => 301,
    db: {
      execute: async (sql, params) => {
        if (sql.startsWith('SELECT id FROM course_chapters')) return [[{ id: 2 }]];
        if (sql.startsWith('SELECT id,original_name,stored_name FROM course_materials'))
          return [[{ id: 10, original_name: '长教材.pdf', stored_name: 'long.pdf' }]];
        if (sql.startsWith('UPDATE course_chapters SET source_regions_json=?')) {
          updates++;
          savedJson = params[0];
          return [{ affectedRows: 1 }];
        }
        if (sql.startsWith('SELECT id,course_id,title'))
          return [[{ id: 2, course_id: 1, title: '附录', source_regions_json: savedJson }]];
        throw new Error('Unexpected SQL: ' + sql);
      },
    },
  });

  const ok301 = await context.call('put /api/courses/:courseId/chapters/:chapterId/sources', {
    sources: [{ materialId: 10, startPage: 301, endPage: 301 }],
  });
  assert.equal(ok301.code, 200);
  assert.deepEqual(ok301.body.sources, [{ materialId: 10, startPage: 301, endPage: 301 }]);
  assert.equal(updates, 1);

  const reject302 = await context.call('put /api/courses/:courseId/chapters/:chapterId/sources', {
    sources: [{ materialId: 10, startPage: 302, endPage: 302 }],
  });
  assert.equal(reject302.code, 422);
  assert.equal(reject302.body.totalPages, 301);
  assert.match(reject302.body.message, /共 301 页.*1 至 301 页/);
  assert.equal(updates, 1);

  const rejectBatch = await context.call('put /api/courses/:courseId/chapters/:chapterId/sources', {
    sources: [{ materialId: 10, startPage: 1, endPage: 301 }],
  });
  assert.equal(rejectBatch.code, 422);
  assert.match(rejectBatch.body.message, /最多选择 300 页/);
  assert.equal(updates, 1);
  assert.equal(savedJson, JSON.stringify([{ materialId: 10, startPage: 301, endPage: 301 }]));
});
