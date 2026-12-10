import path from 'node:path';
import { z } from 'zod';
import { courseSchema, chapterSchema, idSchema } from './request-schemas.mjs';
import { readPdfPageCount } from './pdf-page-count.js';

const MAX_PDF_PAGE_NUMBER = 2000;
const MAX_CHAPTER_SELECTED_PAGES = 300;

// 在入口既有的鉴权及内容控制中间件之后注册，保持课程权限检查顺序。
export function registerCourseRoutes(
  app,
  {
    db,
    auth,
    asyncRoute,
    parseId,
    validationError,
    getOwnedCourse,
    courseCovers,
    removeMaterialFiles,
    importJobs,
    cancelCourseGeneration,
    uploadRoot,
    getMaterialPageCount,
  },
) {
  app.put(
    '/api/courses/:courseId',
    auth,
    asyncRoute(async (req, res) => {
      const courseId = parseId(res, req.params.courseId);
      if (!courseId) return;
      const parsed = courseSchema.safeParse(req.body);
      if (!parsed.success) return validationError(res, parsed);
      const course = await getOwnedCourse(req.user.sub, courseId);
      if (!course) return res.status(404).json({ message: '课程不存在或无权访问' });
      await db.execute('UPDATE courses SET title=?,description=? WHERE id=?', [
        parsed.data.title,
        parsed.data.description,
        courseId,
      ]);
      res.json({ course: await getOwnedCourse(req.user.sub, courseId) });
    }),
  );

  app.delete(
    '/api/courses/:courseId',
    auth,
    asyncRoute(async (req, res) => {
      const courseId = parseId(res, req.params.courseId);
      if (!courseId) return;
      const [materials] = await db.execute(
        'SELECT id,stored_name,preview_name FROM course_materials WHERE course_id=?',
        [courseId],
      );
      const importingFiles = (await importJobs?.courseFiles(courseId, req.user.sub)) || [];
      const result = await courseCovers.removeCourse(courseId, req.user.sub);
      if (!result.affectedRows) return res.status(404).json({ message: '课程不存在或无权访问' });
      importJobs?.cancelCourse(courseId);
      cancelCourseGeneration?.(courseId);
      const cleanupFailed =
        removeMaterialFiles([...materials, ...importingFiles]) || result.cleanupFailed;
      res.json({ deleted: true, cleanupFailed });
    }),
  );

  app.post(
    '/api/courses/:courseId/chapters',
    auth,
    asyncRoute(async (req, res) => {
      const courseId = parseId(res, req.params.courseId);
      if (!courseId) return;
      const parsed = chapterSchema.safeParse(req.body);
      if (!parsed.success) return validationError(res, parsed);
      const course = await getOwnedCourse(req.user.sub, courseId);
      if (!course) return res.status(404).json({ message: '课程不存在或无权访问' });
      const [positions] = await db.execute(
        'SELECT COALESCE(MAX(sort_order),0)+1 AS next_order FROM course_chapters WHERE course_id=?',
        [courseId],
      );
      const [result] = await db.execute(
        'INSERT INTO course_chapters(course_id,title,description,sort_order) VALUES(?,?,?,?)',
        [courseId, parsed.data.title, parsed.data.description, positions[0].next_order],
      );
      const [rows] = await db.execute(
        'SELECT id,course_id,title,description,source_regions_json,sort_order,created_at,updated_at,completed_at FROM course_chapters WHERE id=?',
        [result.insertId],
      );
      res.status(201).json({ chapter: rows[0] });
    }),
  );

  app.put(
    '/api/courses/:courseId/chapters/order',
    auth,
    asyncRoute(async (req, res) => {
      const courseId = parseId(res, req.params.courseId);
      if (!courseId) return;
      const parsed = z
        .object({ chapterIds: z.array(idSchema).min(1, '请提供章节顺序') })
        .safeParse(req.body);
      if (!parsed.success) return validationError(res, parsed);
      const course = await getOwnedCourse(req.user.sub, courseId);
      if (!course) return res.status(404).json({ message: '课程不存在或无权访问' });
      const [chapters] = await db.execute('SELECT id FROM course_chapters WHERE course_id=?', [
        courseId,
      ]);
      const currentIds = chapters.map((chapter) => Number(chapter.id)).sort((a, b) => a - b);
      const nextIds = [...parsed.data.chapterIds].sort((a, b) => a - b);
      if (
        currentIds.length !== nextIds.length ||
        currentIds.some((id, index) => id !== nextIds[index])
      )
        return res.status(400).json({ message: '章节顺序不完整' });
      const connection = await db.getConnection();
      try {
        await connection.beginTransaction();
        for (const [index, chapterId] of parsed.data.chapterIds.entries())
          await connection.execute(
            'UPDATE course_chapters SET sort_order=? WHERE id=? AND course_id=?',
            [index + 1, chapterId, courseId],
          );
        await connection.commit();
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
      res.status(204).end();
    }),
  );

  app.put(
    '/api/courses/:courseId/chapters/:chapterId',
    auth,
    asyncRoute(async (req, res) => {
      const courseId = parseId(res, req.params.courseId);
      const chapterId = parseId(res, req.params.chapterId);
      if (!courseId || !chapterId) return;
      const parsed = chapterSchema.safeParse(req.body);
      if (!parsed.success) return validationError(res, parsed);
      const course = await getOwnedCourse(req.user.sub, courseId);
      if (!course) return res.status(404).json({ message: '课程不存在或无权访问' });
      const [result] = await db.execute(
        'UPDATE course_chapters SET title=?,description=? WHERE id=? AND course_id=?',
        [parsed.data.title, parsed.data.description, chapterId, courseId],
      );
      if (!result.affectedRows) return res.status(404).json({ message: '章节不存在' });
      const [rows] = await db.execute(
        'SELECT id,course_id,title,description,source_regions_json,sort_order,created_at,updated_at,completed_at FROM course_chapters WHERE id=?',
        [chapterId],
      );
      res.json({ chapter: rows[0] });
    }),
  );

  app.put(
    '/api/courses/:courseId/chapters/:chapterId/sources',
    auth,
    asyncRoute(async (req, res) => {
      const courseId = parseId(res, req.params.courseId);
      const chapterId = parseId(res, req.params.chapterId);
      if (!courseId || !chapterId) return;
      const sourceItemSchema = z
        .object({
          materialId: idSchema,
          startPage: z.coerce.number().int().min(1).max(MAX_PDF_PAGE_NUMBER).default(1),
          endPage: z.coerce.number().int().min(1).max(MAX_PDF_PAGE_NUMBER).default(1),
        })
        .refine((item) => item.startPage <= item.endPage, {
          message: '结束页不能小于起始页',
        });
      const parsed = z
        .object({
          sources: z.array(sourceItemSchema).max(50).nullable(),
        })
        .safeParse(req.body);
      if (!parsed.success) return validationError(res, parsed);
      const course = await getOwnedCourse(req.user.sub, courseId);
      if (!course) return res.status(404).json({ message: '课程不存在或无权访问' });
      const [existing] = await db.execute(
        'SELECT id FROM course_chapters WHERE id=? AND course_id=? LIMIT 1',
        [chapterId, courseId],
      );
      if (!existing.length) return res.status(404).json({ message: '章节不存在' });
      const sources = parsed.data.sources?.length ? parsed.data.sources : null;
      let normalized = null;
      if (sources) {
        const [materials] = await db.execute(
          'SELECT id,original_name,stored_name FROM course_materials WHERE course_id=?',
          [courseId],
        );
        const byId = new Map(materials.map((item) => [Number(item.id), item]));
        const pageCountCache = new Map();
        const resolvePageCount = async (material) => {
          const key = Number(material.id);
          if (pageCountCache.has(key)) return pageCountCache.get(key);
          let count = null;
          if (getMaterialPageCount) {
            count = await getMaterialPageCount(material);
          } else if (
            uploadRoot &&
            material.stored_name &&
            path.basename(material.stored_name) === material.stored_name
          ) {
            count = await readPdfPageCount(path.join(uploadRoot, material.stored_name));
          }
          pageCountCache.set(key, count);
          return count;
        };
        normalized = [];
        const selectedPdfPages = new Map();
        for (const item of sources) {
          const material = byId.get(Number(item.materialId));
          if (!material) return res.status(400).json({ message: '所选资料不属于当前课程' });
          const isPdf = /\.pdf$/i.test(material.stored_name || '');
          if (isPdf && (getMaterialPageCount || uploadRoot)) {
            const totalPages = await resolvePageCount(material);
            if (!Number.isInteger(totalPages) || totalPages < 1) {
              return res.status(422).json({
                message: `无法读取“${material.original_name || '所选 PDF'}”的页数，请检查原文件`,
                materialId: Number(item.materialId),
              });
            }
            if (item.startPage > totalPages || item.endPage > totalPages) {
              return res.status(422).json({
                message: `“${material.original_name || '所选 PDF'}”共 ${totalPages} 页，请选择 1 至 ${totalPages} 页`,
                materialId: Number(item.materialId),
                totalPages,
              });
            }
          }
          if (isPdf) {
            const span = item.endPage - item.startPage + 1;
            if (span > MAX_CHAPTER_SELECTED_PAGES) {
              return res.status(422).json({
                message: `单章最多选择 ${MAX_CHAPTER_SELECTED_PAGES} 页 PDF 原页，当前选择了 ${span} 页，请缩小页码范围`,
              });
            }
            const id = Number(item.materialId);
            const pages = selectedPdfPages.get(id) || new Set();
            for (let page = item.startPage; page <= item.endPage; page++) pages.add(page);
            selectedPdfPages.set(id, pages);
          }
          normalized.push({
            materialId: Number(item.materialId),
            startPage: isPdf ? item.startPage : 1,
            endPage: isPdf ? item.endPage : 1,
          });
        }
        let totalSelectedPages = 0;
        for (const pages of selectedPdfPages.values()) totalSelectedPages += pages.size;
        if (totalSelectedPages > MAX_CHAPTER_SELECTED_PAGES) {
          return res.status(422).json({
            message: `单章最多选择 ${MAX_CHAPTER_SELECTED_PAGES} 页 PDF 原页，当前共选择 ${totalSelectedPages} 页，请缩小页码范围`,
          });
        }
      }
      await db.execute(
        'UPDATE course_chapters SET source_regions_json=? WHERE id=? AND course_id=?',
        [normalized ? JSON.stringify(normalized) : null, chapterId, courseId],
      );
      const [rows] = await db.execute(
        'SELECT id,course_id,title,description,source_regions_json,sort_order,created_at,updated_at,completed_at FROM course_chapters WHERE id=?',
        [chapterId],
      );
      res.json({ chapter: rows[0], sources: normalized || [] });
    }),
  );

  app.delete(
    '/api/courses/:courseId/chapters/:chapterId',
    auth,
    asyncRoute(async (req, res) => {
      const courseId = parseId(res, req.params.courseId);
      const chapterId = parseId(res, req.params.chapterId);
      if (!courseId || !chapterId) return;
      const course = await getOwnedCourse(req.user.sub, courseId);
      if (!course) return res.status(404).json({ message: '课程不存在或无权访问' });
      const [result] = await db.execute('DELETE FROM course_chapters WHERE id=? AND course_id=?', [
        chapterId,
        courseId,
      ]);
      if (!result.affectedRows) return res.status(404).json({ message: '章节不存在' });
      res.status(204).end();
    }),
  );
}
