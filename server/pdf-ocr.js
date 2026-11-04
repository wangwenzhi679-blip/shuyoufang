import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { hasDamagedFormula } from './material-quality.js';
import { extractPdfText } from './pdf-text-worker.mjs';
import { recognizePdfImages } from './pdf-ocr-worker.mjs';
import { createPdfPageImages } from './pdf-page-images.js';

// One OCR job at a time limits memory on small servers. Waiting/cancelling one job cannot cancel another.
let occupied = false;
const queue = [];
async function acquire(signal) {
  signal?.throwIfAborted();
  if (occupied)
    await new Promise((resolve, reject) => {
      const item = {
        resolve: () => {
          signal?.removeEventListener('abort', abort);
          resolve();
        },
      };
      const abort = () => {
        const index = queue.indexOf(item);
        if (index >= 0) queue.splice(index, 1);
        reject(signal.reason);
      };
      signal?.addEventListener('abort', abort, { once: true });
      queue.push(item);
    });
  occupied = true;
  return () => {
    const next = queue.shift();
    if (next) next.resolve();
    else occupied = false;
  };
}

export const needsOcr = (text) =>
  hasDamagedFormula(text) || (String(text || '').match(/[\p{L}\p{N}]/gu) || []).length < 24;

const validOcr = (result) =>
  typeof result?.text === 'string' &&
  result.text.trim() &&
  !hasDamagedFormula(result.text) &&
  Number.isFinite(result.confidence) &&
  result.confidence >= 30;

export function createPdfOcrReader({
  cacheRoot,
  readPdfText = extractPdfText,
  recognize = recognizePdfImages,
  renderPage,
}) {
  return async (filename, { signal, pageNumbers, onProgress, recoverPages, returnPages } = {}) => {
    const originalStat = await fs.stat(filename);
    const checkSource = async () => {
      const stat = await fs.stat(filename);
      if (stat.mtimeMs !== originalStat.mtimeMs || stat.size !== originalStat.size)
        throw Object.assign(new Error('原 PDF 已变化，请重新生成'), {
          status: 409,
        });
    };
    const native = await readPdfText(filename, {
      signal,
      pageNumbers,
      returnPages: true,
    });
    if (typeof native === 'string') return native;
    const results = new Map(native.map(({ page, text }) => [page, text]));
    const unresolved = new Set(
      native
        .filter(({ text, hasBodyText }) => hasBodyText === false || needsOcr(text))
        .map(({ page }) => page),
    );
    if (unresolved.size) {
      await onProgress?.('正在识别扫描页文字');
      const release = await acquire(signal);
      let snapshotDirectory;
      try {
        signal?.throwIfAborted();
        const bytes = await fs.readFile(filename);
        await checkSource();
        const hash = createHash('sha256').update(bytes).digest('hex');
        const root = path.join(cacheRoot, 'ocr-v5-' + hash);
        await fs.mkdir(root, { recursive: true });
        const save = async (result) => {
          // Tesseract inserts spaces between Chinese words; keep line breaks and other scripts.
          result = {
            ...result,
            text: result.text.replace(/(?<=\p{Script=Han})[ \t]+(?=\p{Script=Han})/gu, ''),
          };
          const temporary = path.join(root, result.page + '-' + randomUUID() + '.tmp');
          try {
            await fs.writeFile(temporary, JSON.stringify(result));
            signal?.throwIfAborted();
            await fs.rename(temporary, path.join(root, result.page + '.json'));
          } finally {
            await fs.rm(temporary, { force: true });
          }
          results.set(result.page, result.text);
          unresolved.delete(result.page);
        };
        for (const page of unresolved) {
          signal?.throwIfAborted();
          try {
            const cached = JSON.parse(await fs.readFile(path.join(root, page + '.json'), 'utf8'));
            if (cached.page === page && validOcr(cached)) {
              results.set(page, cached.text);
              unresolved.delete(page);
            }
          } catch (error) {
            if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
          }
        }
        if (unresolved.size && !renderPage) {
          snapshotDirectory = await fs.mkdtemp(path.join(root, 'snapshot-'));
          await fs.writeFile(path.join(snapshotDirectory, 'source.pdf'), bytes);
        }
        const material = {
          id: 1,
          stored_name: renderPage ? path.basename(filename) : 'source.pdf',
        };
        const makeRenderer = (dpi) =>
          renderPage ||
          createPdfPageImages({
            uploadRoot: snapshotDirectory,
            previewRoot: path.join(root, 'images-' + dpi),
            dpi,
          });
        const run = async (pages, render, enhanced) => {
          const images = [];
          for (const page of pages) {
            signal?.throwIfAborted();
            images.push({ page, filename: await render(material, page) });
          }
          const seen = new Set();
          await recognize(images, {
            signal,
            enhanced,
            timeoutMs: enhanced ? 25000 : 45000,
            onPage: async (result) => {
              signal?.throwIfAborted();
              if (!pages.includes(result.page) || seen.has(result.page))
                throw new Error('OCR 返回了意外页面，请重试');
              seen.add(result.page);
              if (validOcr(result)) await save(result);
            },
          });
          if (seen.size !== pages.length)
            throw Object.assign(new Error('OCR 识别遗漏页面，请重试'), {
              status: 502,
              code: 'OCR_WORKER_FAILURE',
            });
        };
        const primary = makeRenderer(240);
        const pages = [...unresolved];
        let localError;
        for (let offset = 0; offset < pages.length; offset += 4) {
          await onProgress?.('正在识别原页 ' + (offset + 1) + '/' + pages.length);
          try {
            await run(pages.slice(offset, offset + 4), primary, false);
          } catch (error) {
            signal?.throwIfAborted();
            if (!['OCR_WORKER_FAILURE', 'OCR_LANGUAGE_MISSING'].includes(error.code)) throw error;
            localError = error;
            if (error.code === 'OCR_LANGUAGE_MISSING') break;
          }
        }
        const enhanced = makeRenderer(300);
        if (localError?.code !== 'OCR_LANGUAGE_MISSING') {
          for (const page of unresolved) {
            signal?.throwIfAborted();
            await onProgress?.('正在以更高清晰度重新识别原 PDF 第 ' + page + ' 页');
            try {
              await run([page], enhanced, true);
            } catch (error) {
              signal?.throwIfAborted();
              if (error.code !== 'OCR_WORKER_FAILURE') throw error;
              localError = error;
            }
          }
        }
        if (unresolved.size && localError && !recoverPages) throw localError;
      } finally {
        try {
          if (
            snapshotDirectory &&
            path.dirname(snapshotDirectory).startsWith(path.resolve(cacheRoot) + path.sep)
          )
            await fs.rm(snapshotDirectory, { recursive: true, force: true });
        } finally {
          release();
        }
      }
    }
    if (unresolved.size && recoverPages) {
      signal?.throwIfAborted();
      await checkSource();
      for (const { page, readable, text } of await recoverPages([...unresolved], signal)) {
        if (
          !unresolved.has(page) ||
          !readable ||
          typeof text !== 'string' ||
          hasDamagedFormula(text)
        )
          continue;
        // Vision results are specific to the model used for this request.
        results.set(page, text);
        unresolved.delete(page);
      }
    }
    signal?.throwIfAborted();
    await checkSource();
    if (unresolved.size)
      throw Object.assign(
        new Error(
          '原 PDF 第 ' +
            [...unresolved].join('、') +
            ' 页 OCR 识别置信度过低或文字无效，请查看原页或补充本章文字',
        ),
        { status: 422, code: 'OCR_LOW_CONFIDENCE', pages: [...unresolved] },
      );
    const pages = native.map(({ page }) => ({
      page,
      text: results.get(page) || '',
    }));
    if (returnPages) return pages;
    return pages
      .filter(({ text }) => text.trim())
      .map(({ page, text }) => '【原 PDF 第 ' + page + ' 页】\n' + text)
      .join('\n\n');
  };
}
