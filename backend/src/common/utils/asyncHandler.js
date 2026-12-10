/**
 * Wrap async route handlers so rejected promises reach `errorHandler`.
 * Works with Express 4 (which does not forward async rejections).
 * @template {import('express').Request} Req
 * @template {import('express').Response} Res
 * @param {(req: Req, res: Res, next: import('express').NextFunction) => Promise<unknown>} handler
 * @returns {(req: Req, res: Res, next: import('express').NextFunction) => void}
 */
export function asyncHandler(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

export default asyncHandler;
