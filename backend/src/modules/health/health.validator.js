/** Zod `.strict()` schemas for health. `?deep=1` pings the FastAPI service. */
import { z } from 'zod';

export const healthQuerySchema = z
  .object({
    /** `deep=1` additionally wakes + pings the optional AI service `/health`. */
    deep: z.literal('1').optional(),
  })
  .strict();

export const healthParamsSchema = z.object({}).strict();
