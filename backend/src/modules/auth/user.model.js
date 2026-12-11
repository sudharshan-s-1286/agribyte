/**
 * `users` Mongoose model (Section 12.2). Login accounts, one per person;
 * ARTISAN links to an artisan. Strict schema; `passwordHash` `select:false`
 * and stripped from JSON. Append… (audit is separate.) No hard deletes;
 * `status` ACTIVE / INACTIVE.
 */
import mongoose from 'mongoose';
import {
  LANGUAGES,
  PASSWORD_MIN_LENGTH, // referenced in docs; length checked at service/validator
  PHONE_REGEX,
  ROLES,
  USER_STATUS,
  USER_STATUSES,
  NAME_MAX_LENGTH,
  EMAIL_MAX_LENGTH,
} from '../../config/constants.js';

void PASSWORD_MIN_LENGTH; // min length enforced in Zod + service; never store plaintext

const { Schema } = mongoose;

function isEmail(value) {
  // Pragmatic RFC-lite check; strict validation happens in Zod at the edge.
  return typeof value === 'string' && value.length <= EMAIL_MAX_LENGTH && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: NAME_MAX_LENGTH },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: EMAIL_MAX_LENGTH,
      validate: { validator: (v) => v == null || v === '' || isEmail(v), message: 'Invalid email format' },
    },
    phone: {
      type: String,
      trim: true,
      validate: { validator: (v) => v == null || v === '' || PHONE_REGEX.test(v), message: 'Invalid phone number' },
    },
    /** bcryptjs hash; cost 10. Never plaintext. Never returned. */
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, required: true, enum: ROLES },
    requestedRole: { type: String, enum: ROLES, default: null },
    /** Required when role === 'ARTISAN' and status !== 'PENDING'. References `artisans`. */
    artisanId: { type: Schema.Types.ObjectId, ref: 'Artisan', default: null },
    status: { type: String, enum: USER_STATUSES, default: USER_STATUS.ACTIVE },
    language: { type: String, enum: LANGUAGES, default: 'en' },
    mustChangePassword: { type: Boolean, default: false },
    lastLoginAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    strict: 'throw',
    // Guard against any accidental secret leakage on serialization.
    toJSON: {
      transform: (_doc, ret) => {
        delete ret.passwordHash;
        delete ret.__v;
        return ret;
      },
    },
  },
);

// Unique partial indexes: only index documents where the field is a string.
userSchema.index(
  { email: 1 },
  { unique: true, partialFilterExpression: { email: { $type: 'string' } }, name: 'email_unique_partial' },
);
userSchema.index(
  { phone: 1 },
  { unique: true, partialFilterExpression: { phone: { $type: 'string' } }, name: 'phone_unique_partial' },
);
userSchema.index({ role: 1, status: 1 }, { name: 'role_status' });

userSchema.pre('validate', function (next) {
  // Email or phone is required.
  const hasEmail = typeof this.email === 'string' && this.email.trim() !== '';
  const hasPhone = typeof this.phone === 'string' && this.phone.trim() !== '';
  if (!hasEmail && !hasPhone) {
    this.invalidate('email', 'Email or phone is required');
    this.invalidate('phone', 'Email or phone is required');
  }
  if (this.role === 'ARTISAN' && this.status !== USER_STATUS.PENDING && !this.artisanId) {
    this.invalidate('artisanId', 'ARTISAN accounts must have an artisanId');
  }
  // Avoid persisting empty-string placeholders (would collide under uniqueness).
  if (this.email === '') this.email = undefined;
  if (this.phone === '') this.phone = undefined;
  next();
});

export const User = mongoose.models.User ?? mongoose.model('User', userSchema);
export const USER_ROLES = ROLES;
export const USER_STATUSES_LIST = USER_STATUSES;
export default User;
