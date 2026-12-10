/**
 * The only error type services should throw for expected failures.
 * `code` is a stable machine code; `httpStatus`; `message` is safe to return;
 * `details` must never contain secrets.
 */
export class AppError extends Error {
  /**
   * @param {string} code stable error code, e.g. VALIDATION_ERROR
   * @param {number} httpStatus HTTP status code
   * @param {string} message safe human-readable message
   * @param {unknown} [details] safe structured details
   */
  constructor(code, httpStatus, message, details) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.details = details;
    /** @type {boolean} marks errors we intentionally throw */
    this.isOperational = true;
  }

  /** @returns {AppError} */
  static badRequest(message, details, code = 'VALIDATION_ERROR') {
    return new AppError(code, 400, message, details);
  }

  /** @returns {AppError} */
  static unauthenticated(message = 'Authentication required', code = 'UNAUTHENTICATED') {
    return new AppError(code, 401, message);
  }

  /** @returns {AppError} */
  static forbidden(message = 'You do not have permission to do this', code = 'FORBIDDEN') {
    return new AppError(code, 403, message);
  }

  /** @returns {AppError} */
  static notFound(message = 'Resource not found', code = 'NOT_FOUND') {
    return new AppError(code, 404, message);
  }
}

export default AppError;
