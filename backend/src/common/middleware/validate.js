/**
 * Zod validation middleware. Schemas are `{ body?, query?, params?, headers? }`
 * with `.strict()` inner objects. Validated data replaces req fields (unknown
 * keys rejected, transforms applied). All untrusted input is validated.
 */
import { AppError } from '../errors/AppError.js';

/**
 * @param {import('zod').ZodTypeAny | {body?: import('zod').ZodTypeAny, query?: import('zod').ZodTypeAny, params?: import('zod').ZodTypeAny, headers?: import('zod').ZodTypeAny}} schema
 * @returns {import('express').RequestHandler}
 */
export function validate(schema) {
  return (req, _res, next) => {
    try {
      // Convenience: `validate(zodSchema)` validates the body.
      if (typeof schema.safeParse === 'function') {
        const result = schema.safeParse(req.body ?? {});
        if (!result.success) throw toValidationError(result.error);
        req.body = result.data;
        return next();
      }

      if (schema.body) {
        const result = schema.body.safeParse(req.body ?? {});
        if (!result.success) throw toValidationError(result.error, 'body');
        req.body = result.data;
      }
      if (schema.query) {
        const result = schema.query.safeParse(req.query ?? {});
        if (!result.success) throw toValidationError(result.error, 'query');
        try {
          Object.defineProperty(req, 'query', { value: result.data, writable: true, configurable: true });
        } catch {
          req.query = result.data;
        }
      }
      if (schema.params) {
        const result = schema.params.safeParse(req.params ?? {});
        if (!result.success) throw toValidationError(result.error, 'params');
        req.params = result.data;
      }
      if (schema.headers) {
        const result = schema.headers.safeParse(req.headers ?? {});
        if (!result.success) throw toValidationError(result.error, 'headers');
      }
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

/**
 * @param {import('zod').ZodError} error
 * @param {string} [where]
 * @returns {AppError}
 */
function toValidationError(error, where = 'body') {
  const details = error.issues.map((issue) => ({
    field: [where, ...issue.path.map(String)].join('.'),
    message: issue.message,
    code: issue.code,
  }));
  return new AppError('VALIDATION_ERROR', 422, 'Request validation failed', details);
}

export default validate;
