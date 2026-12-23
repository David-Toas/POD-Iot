import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Db, Queryable } from '../common/db';
import { config } from '../config';

/** Readings older than this are history: stored, but they do not change alert state. */
const FRESH_MS = 15 * 60_000;

@Injectable()
export class AlertsService {
  private readonly logger = new Logger(AlertsService.name);

  constructor(private readonly db: Db) {}

  async evaluate(c: Queryable, deviceId: string, parameter: string, value: number, recordedAt: Date) {
    if (Date.now() - recordedAt.getTime() > FRESH_MS) return;
    const { rows: [t] } = await c.query('SELECT * FROM thresholds WHERE parameter = $1', [parameter]);
    if (!t) return;
    const breached = (t.min_value !== null && value < t.min_value) || (t.max_value !== null && value > t.max_value);
    if (!breached) {
      await c.query(
        `UPDATE alerts SET status='resolved', resolved_at=now()
         WHERE device_id=$1 AND type='threshold' AND parameter=$2 AND status='open'`, [deviceId, parameter]);
      return;
    }
    await c.query(
      `INSERT INTO alerts (device_id, type, parameter, severity, message) VALUES ($1,'threshold',$2,$3,$4)
       ON CONFLICT (device_id, type, parameter) WHERE status = 'open'
       DO UPDATE SET last_triggered_at = now(), message = EXCLUDED.message, severity = EXCLUDED.severity`,
      [deviceId, parameter, t.severity, `${parameter} is ${value}, outside the configured range`]);
  }

  async resolveOffline(c: Queryable, deviceId: string) {
    await c.query(
      `UPDATE alerts SET status='resolved', resolved_at=now()
       WHERE device_id=$1 AND type='offline' AND status='open'`, [deviceId]);
  }

  /** Safe to run concurrently: rows being ingested are skipped and the unique index dedupes. */
  async raiseOfflineAlerts(): Promise<number> {
    const rows = await this.db.query(
      `INSERT INTO alerts (device_id, type, severity, message)
       SELECT id, 'offline', 'critical', 'Device has not reported within the allowed interval' FROM devices
       WHERE coalesce(last_seen_at, created_at) < now() - make_interval(secs => $1)
       FOR UPDATE SKIP LOCKED
       ON CONFLICT (device_id, type, parameter) WHERE status = 'open' DO NOTHING
       RETURNING id`, [config.OFFLINE_AFTER_SECONDS]);
    return rows.length;
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async scheduled() {
    // After a restart, give devices a full window to report before judging them.
    if (process.uptime() < config.OFFLINE_AFTER_SECONDS) return;
    try {
      const raised = await this.raiseOfflineAlerts();
      if (raised) this.logger.warn(`Raised ${raised} offline alert(s)`);
    } catch (error: any) {
      this.logger.error(`Offline check failed: ${error.code ?? error.name}`);
    }
  }
}
