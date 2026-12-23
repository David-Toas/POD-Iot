import { Controller, Get, UseGuards } from '@nestjs/common';
import { UserGuard } from '../auth/guards';
import { Db } from '../common/db';
import { statusSql } from '../devices/status';

@Controller('dashboard')
@UseGuards(UserGuard)
export class DashboardController {
  constructor(private readonly db: Db) {}

  @Get('summary')
  async summary() {
    const [row] = await this.db.query(
      `SELECT count(*)::int AS total,
        count(*) FILTER (WHERE s='online')::int AS online,
        count(*) FILTER (WHERE s='stale')::int AS stale,
        count(*) FILTER (WHERE s='offline')::int AS offline,
        count(*) FILTER (WHERE s='never_seen')::int AS "neverSeen",
        (SELECT count(DISTINCT device_id)::int FROM alerts WHERE status='open') AS alerting
       FROM (SELECT ${statusSql} AS s FROM devices) d`);
    return row;
  }
}
