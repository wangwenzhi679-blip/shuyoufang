import fs from 'node:fs/promises';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { runPdfTool } from './pdf-tools.mjs';

export async function readPdfPageCount(filePath, signal) {
  if (!filePath || path.extname(filePath).toLowerCase() !== '.pdf') return null;
  try {
    const { stdout } = await runPdfTool('pdfinfo', [filePath], {
      signal,
      timeout: 10000,
      env: { ...process.env, LC_ALL: 'C', LANG: 'C' },
    });
    const count = Number(stdout.match(/^Pages:\s+(\d+)/m)?.[1]);
    if (Number.isInteger(count) && count > 0) return count;
  } catch (error) {
    if (error?.name === 'AbortError' || signal?.aborted) throw error;
  }
  try {
    const bytes = await fs.readFile(filePath);
    const document = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const count = document.getPageCount();
    return Number.isInteger(count) && count > 0 ? count : null;
  } catch {
    return null;
  }
}
