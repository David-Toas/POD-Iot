import { config } from '../config';

export type DeviceStatus = 'never_seen' | 'online' | 'stale' | 'offline';

/** online: age <= STALE; stale: STALE < age <= OFFLINE; offline: age > OFFLINE. */
export function deviceStatus(lastSeen: Date | null, now = new Date()): DeviceStatus {
  if (!lastSeen) return 'never_seen';
  const age = (now.getTime() - lastSeen.getTime()) / 1000;
  if (age <= config.STALE_AFTER_SECONDS) return 'online';
  return age <= config.OFFLINE_AFTER_SECONDS ? 'stale' : 'offline';
}

/** The same rule as SQL, so filtering and counting happen in the database. */
export const statusSql = `CASE
  WHEN last_seen_at IS NULL THEN 'never_seen'
  WHEN last_seen_at >= now() - make_interval(secs => ${config.STALE_AFTER_SECONDS}) THEN 'online'
  WHEN last_seen_at >= now() - make_interval(secs => ${config.OFFLINE_AFTER_SECONDS}) THEN 'stale'
  ELSE 'offline' END`;
