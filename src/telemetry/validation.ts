import { z } from 'zod';

export const PARAMETERS = {
  ph: { unit: 'pH', aliases: ['ph'], min: 0, max: 14 },
  temperature: { unit: '°C', aliases: ['°c', 'c', 'celsius'], min: -40, max: 125 },
  dissolved_oxygen: { unit: 'mg/L', aliases: ['mg/l'], min: 0, max: 50 },
  turbidity: { unit: 'NTU', aliases: ['ntu'], min: 0, max: 4000 },
} as const;
export type Parameter = keyof typeof PARAMETERS;

export const MAX_FUTURE_MS = 5 * 60_000;
export const MAX_AGE_MS = 7 * 24 * 3600_000;

const Item = z.object({
  parameter: z.string().trim().toLowerCase(),
  value: z.number().finite(),
  unit: z.string().trim(),
  recordedAt: z.string().datetime({ offset: true }),
});

/** Accepts { readings: [...] } or a single reading at the top level. */
export const Envelope = z.preprocess(
  (b: any) => (b && typeof b === 'object' && !('readings' in b) && 'parameter' in b
    ? { deviceId: b.deviceId, readings: [b] } : b),
  z.object({ deviceId: z.string().optional(), readings: z.array(z.unknown()).min(1).max(500) }),
);

export interface Reading { parameter: Parameter; value: number; unit: string; recordedAt: Date }

export function checkReading(raw: unknown, now: Date): { ok: Reading } | { reason: string } {
  const parsed = Item.safeParse(raw);
  if (!parsed.success) {
    return { reason: parsed.error.issues.map((i) => `${i.path.join('.') || 'reading'}: ${i.message}`).join('; ') };
  }
  const { parameter, value, unit } = parsed.data;
  if (!Object.hasOwn(PARAMETERS, parameter)) return { reason: 'unsupported parameter' };
  const spec = PARAMETERS[parameter as Parameter];
  if (!(spec.aliases as readonly string[]).includes(unit.toLowerCase())) return { reason: `unit must be ${spec.unit}` };
  if (value < spec.min || value > spec.max) return { reason: 'value outside physical range' };
  const recordedAt = new Date(parsed.data.recordedAt);
  if (recordedAt.getTime() - now.getTime() > MAX_FUTURE_MS) return { reason: 'timestamp too far in the future' };
  if (now.getTime() - recordedAt.getTime() > MAX_AGE_MS) return { reason: 'timestamp older than 7 days' };
  return { ok: { parameter: parameter as Parameter, value, unit: spec.unit, recordedAt } };
}
