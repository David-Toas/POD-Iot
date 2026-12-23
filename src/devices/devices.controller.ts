import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AdminGuard, UserGuard } from '../auth/guards';
import { parse } from '../common/errors';
import { DevicesService } from './devices.service';

const Register = z.object({
  deviceId: z.string().regex(/^[A-Z0-9][A-Z0-9-]{2,63}$/, 'Use A-Z, 0-9 and hyphens (3-64 chars)'),
  name: z.string().trim().min(1).max(120),
  site: z.string().trim().min(1).max(120),
  metadata: z.record(z.string(), z.unknown()).default({}).refine((m) => JSON.stringify(m).length <= 4096, 'Max 4 KB'),
}).strict();

const List = z.object({
  site: z.string().max(120).optional(),
  status: z.enum(['never_seen', 'online', 'stale', 'offline']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

@Controller('devices')
@UseGuards(UserGuard)
export class DevicesController {
  constructor(private readonly devices: DevicesService) {}

  @Post() @UseGuards(AdminGuard)
  register(@Body() body: unknown) { return this.devices.register(parse(Register, body)); }

  @Get()
  list(@Query() query: unknown) { return this.devices.list(parse(List, query)); }

  @Get(':deviceId')
  get(@Param('deviceId') id: string) { return this.devices.get(id); }

  @Post(':deviceId/key') @UseGuards(AdminGuard)
  rotate(@Param('deviceId') id: string) { return this.devices.rotateKey(id); }

  @Delete(':deviceId/key') @UseGuards(AdminGuard) @HttpCode(204)
  revoke(@Param('deviceId') id: string) { return this.devices.revokeKey(id); }
}
