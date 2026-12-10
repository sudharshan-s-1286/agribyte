/** Shared strict ObjectId validation (24 hex + Mongoose `isValid`). */
import mongoose from 'mongoose';
import { AppError } from '../errors/AppError.js';
import { OBJECT_ID_REGEX } from '../../config/constants.js';

/**
 * @param {unknown} value
 * @param {string} [field='id']
 * @returns {string}
 */
export function assertObjectId(value, field = 'id') {
  if (typeof value !== 'string' || !OBJECT_ID_REGEX.test(value) || !mongoose.Types.ObjectId.isValid(value)) {
    throw new AppError('VALIDATION_ERROR', 422, `Invalid ${field}`);
  }
  return value;
}

/** Zod + service shared regex. */
export const objectIdRegex = OBJECT_ID_REGEX;

/** Convert a validated id to ObjectId. */
export function toObjectId(value, field = 'id') {
  return new mongoose.Types.ObjectId(assertObjectId(String(value), field));
}
