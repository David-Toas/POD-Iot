import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32),
  PORT: z.coerce.number().int().default(3000),
  STALE_AFTER_SECONDS: z.coerce.number().int().positive().default(300),
  OFFLINE_AFTER_SECONDS: z.coerce.number().int().positive().default(900),
}).refine((c) => c.OFFLINE_AFTER_SECONDS > c.STALE_AFTER_SECONDS, 'OFFLINE must exceed STALE');

export const config = schema.parse(process.env);
