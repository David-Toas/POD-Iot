import { Injectable } from '@nestjs/common';
import { Db, Queryable } from '../common/db';
import { Reading } from './validation';

@Injectable()
export class TelemetryRepo {
  constructor(private readonly db: Db) {}

  /** The row lock serialises concurrent batches from one device. */
  async touchDevice(c: Queryable, deviceId: string) {
    await c.query('UPDATE devices SET last_seen_at = now() WHERE id = $1', [deviceId]);
  }

  /** Returns only the rows actually inserted. */
  async insert(c: Queryable, deviceId: string, readings: Reading[]) {
    const res = await c.query(
      `INSERT INTO readings (device_id, parameter, value, unit, recorded_at)
       SELECT $1, * FROM unnest($2::text[], $3::float8[], $4::text[], $5::timestamptz[])
       ON CONFLICT (device_id, parameter, recorded_at) DO NOTHING
       RETURNING parameter, recorded_at`,
      [deviceId, readings.map((r) => r.parameter), readings.map((r) => r.value),
        readings.map((r) => r.unit), readings.map((r) => r.recordedAt)],
    );
    return res.rows as { parameter: string; recorded_at: Date }[];
  }

  async storedValue(c: Queryable, deviceId: string, r: Reading): Promise<number | undefined> {
    const res = await c.query(
      'SELECT value FROM readings WHERE device_id=$1 AND parameter=$2 AND recorded_at=$3',
      [deviceId, r.parameter, r.recordedAt]);
    return res.rows[0]?.value;
  }

  async latest(c: Queryable, deviceId: string, parameter: string) {
    const res = await c.query(
      `SELECT value, recorded_at FROM readings WHERE device_id=$1 AND parameter=$2
       ORDER BY recorded_at DESC LIMIT 1`, [deviceId, parameter]);
    return res.rows[0] as { value: number; recorded_at: Date } | undefined;
  }

  async quarantine(c: Queryable, deviceId: string, payload: unknown, reason: string) {
    await c.query(
      `INSERT INTO quarantined_readings (device_id, payload, reason) VALUES ($1,$2::jsonb,$3)
       ON CONFLICT DO NOTHING`, // Postgres jsonb cannot store NUL characters.
      [deviceId, JSON.stringify(payload ?? null, (_k, v) => (typeof v === 'string' ? v.replaceAll('\0', '') : v)), reason]);
  }

  async query(deviceId: string, f: {
    parameter?: string; from?: Date; to?: Date; order: 'asc' | 'desc'; limit: number; cursor?: [string, string];
  }) {
    const cmp = f.order === 'asc' ? '>' : '<';
    return this.db.query(
      `SELECT id, parameter, value, unit, recorded_at, received_at FROM readings
       WHERE device_id = $1
         AND ($2::text IS NULL OR parameter = $2)
         AND ($3::timestamptz IS NULL OR recorded_at >= $3)
         AND ($4::timestamptz IS NULL OR recorded_at <= $4)
         AND ($5::timestamptz IS NULL OR (recorded_at, id) ${cmp} ($5::timestamptz, $6::bigint))
       ORDER BY recorded_at ${f.order}, id ${f.order} LIMIT $7`,
      [deviceId, f.parameter ?? null, f.from ?? null, f.to ?? null,
        f.cursor?.[0] ?? null, f.cursor?.[1] ?? null, f.limit + 1],
    );
  }
}
