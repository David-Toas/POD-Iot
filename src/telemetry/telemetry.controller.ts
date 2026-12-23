import { BadRequestException, Body, Controller, Get, HttpCode, NotFoundException, Param, Post, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { DeviceGuard, UserGuard } from '../auth/guards';
import { parse } from '../common/errors';
import { DevicesRepo } from '../devices/devices.repo';
import { TelemetryRepo } from './telemetry.repo';
import { TelemetryService } from './telemetry.service';
import { Envelope } from './validation';

const date = z.string().datetime({ offset: true }).transform((s) => new Date(s));
const Cursor = z.tuple([z.string().datetime(), z.string().regex(/^\d{1,18}$/)]);
const ReadingsQuery = z.object({
  parameter: z.enum(['ph', 'temperature', 'dissolved_oxygen', 'turbidity']).optional(),
  from: date.optional(),
  to: date.optional(),
  order: z.enum(['asc', 'desc']).default('desc'),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  cursor: z.string().max(200).transform((s, ctx): [string, string] => {
    try { return Cursor.parse(JSON.parse(Buffer.from(s, 'base64url').toString())); }
    catch { ctx.addIssue({ code: 'custom', message: 'Invalid cursor' }); return z.NEVER; }
  }).optional(),
}).refine((q) => !q.from || !q.to || q.from <= q.to, 'from must not be after to');

@Controller('devices/:deviceId')
export class TelemetryController {
  constructor(
    private readonly telemetry: TelemetryService,
    private readonly repo: TelemetryRepo,
    private readonly devices: DevicesRepo,
  ) {}

  @Post('telemetry')
  @HttpCode(200)
  @UseGuards(DeviceGuard)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  ingest(@Param('deviceId') deviceId: string, @Body() body: unknown) {
    const envelope = parse(Envelope, body);
    if (envelope.deviceId && envelope.deviceId !== deviceId) {
      throw new BadRequestException('Body deviceId does not match the URL');
    }
    return this.telemetry.ingest(deviceId, envelope.readings);
  }

  @Get('readings')
  @UseGuards(UserGuard)
  async readings(@Param('deviceId') deviceId: string, @Query() query: unknown) {
    const filter = parse(ReadingsQuery, query);
    if (!(await this.devices.find(deviceId))) throw new NotFoundException('Device not found');
    const rows = await this.repo.query(deviceId, filter);
    const page = rows.slice(0, filter.limit);
    const last = page[page.length - 1];
    return {
      data: page.map((r) => ({
        parameter: r.parameter, value: r.value, unit: r.unit, recordedAt: r.recorded_at, receivedAt: r.received_at,
      })),
      nextCursor: rows.length > filter.limit
        ? Buffer.from(JSON.stringify([last.recorded_at.toISOString(), String(last.id)])).toString('base64url')
        : null,
    };
  }
}
