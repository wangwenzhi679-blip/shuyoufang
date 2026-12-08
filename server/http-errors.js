import multer from 'multer';
import { withAdminHelp } from './error-help.mjs';

// Only application errors with a deliberately public message may expose 5xx details.
export class PublicServiceError extends Error {
  constructor(message, status, options) {
    super(message, options);
    this.status = status;
  }
}

function errorStatus(error) {
  const status = error?.status ?? error?.statusCode;
  return Number.isInteger(status) && status >= 400 && status <= 599 ? status : 500;
}

export function publicErrorMessage(error, fallback) {
  const status = errorStatus(error);
  if (status >= 500) console.error(error);
  if (error instanceof PublicServiceError || status < 500) return error.message || fallback;
  return fallback;
}

export function apiErrorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE')
    return res
      .status(400)
      .json({ message: `单个文件不能超过 ${req.uploadLimits?.uploadMB || 200}MB` });
  if (
    error instanceof multer.MulterError &&
    ['LIMIT_FILE_COUNT', 'LIMIT_UNEXPECTED_FILE'].includes(error.code)
  )
    return res
      .status(400)
      .json({ message: `单次最多上传 ${req.uploadLimits?.uploadCount || 5} 个资料文件` });

  const status = errorStatus(error);
  if (status >= 500) res.set('Cache-Control', 'no-store');
  const fallback = /^\/api\/admin(?:\/|$)/i.test(req.path)
    ? '管理服务暂不可用，请稍后重试'
    : '服务暂不可用，请稍后重试';
  const message =
    error?.type === 'entity.parse.failed'
      ? '请求内容不是有效的 JSON'
      : publicErrorMessage(error, fallback);
  return res.status(status).json({ message: status === 401 ? message : withAdminHelp(message) });
}
