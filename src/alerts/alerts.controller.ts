import { Body, Controller, Get, Param, Put, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AdminGuard, UserGuard } from '../auth/guards';
import { Db } from '../common/db';
import { parse } from '../common/errors';

const List = z.object({
  status: z.enum(['open', 'resolved']).optional(),
  severity: z.enum(['warning', 'critical']).optional(),
  deviceId: z.string().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});
const Parameter = z.enum(['ph', 'temperature', 'dissolved_oxygen', 'turbidity']);
const Threshold = z.object({
  min: z.number().finite().nullable().default(null),
  max: z.number().finite().nullable().default(null),
  severity: z.enum(['warning', 'critical']),
}).strict()
  .refine((t) => t.min !== null || t.max !== null, 'Provide min or max')
  .refine((t) => t.min === null || t.max === null || t.min < t.max, 'min must be below max');

@Controller()
@UseGuards(UserGuard)
export class AlertsController {
  constructor(private readonly db: Db) {}

  @Get('alerts')
  async list(@Query() query: unknown) {
    const f = parse(List, query);
    const data = await this.db.query(
      `SELECT id, device_id AS "deviceId", type, nullif(parameter,'') AS parameter, severity, status, message,
              opened_at AS "openedAt", last_triggered_at AS "lastTriggeredAt", resolved_at AS "resolvedAt"
       FROM alerts
       WHERE ($1::text IS NULL OR status=$1) AND ($2::text IS NULL OR severity=$2)
         AND ($3::text IS NULL OR device_id=$3)
       ORDER BY opened_at DESC, id DESC LIMIT $4 OFFSET $5`,
      [f.status ?? null, f.severity ?? null, f.deviceId ?? null, f.limit, f.offset]);
    return { data, page: { limit: f.limit, offset: f.offset } };
  }

  @Put('thresholds/:parameter')
  @UseGuards(AdminGuard)
  async setThreshold(@Param('parameter') raw: string, @Body() body: unknown) {
    const parameter = parse(Parameter, raw);
    const t = parse(Threshold, body);
    await this.db.query(
      `INSERT INTO thresholds VALUES ($1,$2,$3,$4) ON CONFLICT (parameter)
       DO UPDATE SET min_value=$2, max_value=$3, severity=$4`, [parameter, t.min, t.max, t.severity]);
    return { parameter, ...t };
  }
}
