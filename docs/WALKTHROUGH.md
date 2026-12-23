# Walkthrough

## Security
- Passwords: argon2. Device keys: 256 random bits, only the SHA-256 is stored, compared in constant time.
- Key lifecycle: issued at registration, shown once, rotated or revoked by an admin. Devices should hold it in secure storage and use TLS.
- User tokens last 15 minutes, with no refresh token. A role change takes effect when the token expires.
- A device key works only for its own device. Parameterised SQL, rate limits, body limits, helmet, and logs without headers or bodies.

## Data model
users, devices, readings, quarantined_readings, thresholds, alerts. A unique constraint gives idempotency;
a partial unique index allows one open alert per device, type and parameter.

## Failure handling
**A batch retried five times.** `ON CONFLICT DO NOTHING` on the unique key; each retry gets 200 with a duplicate count.

**Future or late timestamps.** Over 5 minutes ahead or 7 days old: quarantined with a reason. Otherwise stored.
Alerts follow the newest reading per parameter, and only if it is under 15 minutes old.

**Commit succeeds but alert creation fails.** For threshold alerts this cannot happen: both are in one transaction,
so a failure rolls back and the device retries (tested). The cost is that an alerting bug can block ingestion.
At scale I would write an outbox row in the same transaction and evaluate alerts in a retrying worker.

**Offline alerts.** A job every minute inserts with `ON CONFLICT DO NOTHING` and skips rows being ingested,
so several instances are safe. It waits one offline window after a restart to avoid false positives.

**Millions of readings a day.** Range-partition readings by time, drop or archive old partitions to object storage,
add rollups for dashboards. Partitioning keeps the unique key valid if it includes recorded_at.
Then queue ingestion (acknowledge only after a durable write) or consider TimescaleDB.

## First production changes
TLS and a secrets manager; shared rate-limit store and trusted-proxy settings; separate migration step and
least-privilege database role; CI; metrics and alerting; refresh tokens and audit log; per-device thresholds;
alert acknowledgement and notifications; hysteresis to stop flapping; retention for quarantine.
Known limit: without a gateway, unauthenticated floods still reach the application.
