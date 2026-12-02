export class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
export const badRequest = (msg, details, code = 'bad_request') => new AppError(400, code, msg, details);
export const unauthorized = (msg = 'Authentication required', code = 'unauthorized') => new AppError(401, code, msg);
export const forbidden = (msg = 'Not permitted', code = 'forbidden') => new AppError(403, code, msg);
export const notFound = (msg = 'Not found', code = 'not_found') => new AppError(404, code, msg);
export const conflict = (msg, code = 'conflict', details) => new AppError(409, code, msg, details);
export const gone = (msg, code = 'gone') => new AppError(410, code, msg);
export const tooMany = (msg = 'Rate limit exceeded', retryAfterSec = 1) => new AppError(429, 'rate_limited', msg, { retryAfterSec });

export function assert(cond, errFactory) {
  if (!cond) throw typeof errFactory === 'function' ? errFactory() : errFactory;
}
