import { Injectable } from '@nestjs/common';
import { AlertsService } from '../alerts/alerts.service';
import { Db } from '../common/db';
import { TelemetryRepo } from './telemetry.repo';
import { checkReading, Reading } from './validation';

const keyOf = (parameter: string, at: Date) => `${parameter}|${at.toISOString()}`;

@Injectable()
export class TelemetryService {
  constructor(private readonly db: Db, private readonly repo: TelemetryRepo, private readonly alerts: AlertsService) {}

  async ingest(deviceId: string, rawReadings: unknown[]) {
    const now = new Date();
    const unique = new Map<string, Reading>();
    const rejected: { index: number; reason: string; raw: unknown }[] = [];
    let repeated = 0;
    let clashing = 0;

    rawReadings.forEach((raw, index) => {
      const result = checkReading(raw, now);
      if ('reason' in result) return void rejected.push({ index, reason: result.reason, raw });
      const key = keyOf(result.ok.parameter, result.ok.recordedAt);
      const first = unique.get(key);
      if (!first) return void unique.set(key, result.ok);
      first.value === result.ok.value ? repeated++ : clashing++;
    });

    // Readings, quarantine and alerts commit together or not at all.
    const stored = await this.db.tx(async (c) => {
      await this.repo.touchDevice(c, deviceId);
      await this.alerts.resolveOffline(c, deviceId);
      for (const r of rejected) await this.repo.quarantine(c, deviceId, r.raw, r.reason);

      const valid = [...unique.values()];
      const inserted = valid.length ? await this.repo.insert(c, deviceId, valid) : [];
      const insertedKeys = new Set(inserted.map((r) => keyOf(r.parameter, r.recorded_at)));
      let duplicates = 0;
      let conflicts = 0;

      for (const r of valid) {
        if (insertedKeys.has(keyOf(r.parameter, r.recordedAt))) continue;
        // First write wins; a different value for the same key is reported, not applied.
        (await this.repo.storedValue(c, deviceId, r)) === r.value ? duplicates++ : conflicts++;
      }

      for (const parameter of new Set(inserted.map((r) => r.parameter))) {
        const latest = await this.repo.latest(c, deviceId, parameter);
        if (latest) await this.alerts.evaluate(c, deviceId, parameter, latest.value, latest.recorded_at);
      }
      return { accepted: inserted.length, duplicates, conflicts };
    });

    return {
      accepted: stored.accepted,
      duplicates: stored.duplicates + repeated,
      conflicts: stored.conflicts + clashing,
      quarantined: rejected.map(({ index, reason }) => ({ index, reason })),
    };
  }
}
