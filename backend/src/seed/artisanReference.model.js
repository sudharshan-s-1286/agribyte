/**
 * Backwards-compatible re-export. The full artisan roster model lives in
 * `modules/artisans/artisan.model.js` (same collection `artisans`), so existing
 * M1 seed imports keep working without duplicating the schema.
 */
export { Artisan as ArtisanReference, Artisan, default } from '../modules/artisans/artisan.model.js';
