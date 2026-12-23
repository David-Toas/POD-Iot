CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin','viewer')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE devices (
  id text PRIMARY KEY,
  name text NOT NULL,
  site text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}',
  key_hash text,                      -- SHA-256 of the API key; NULL = revoked
  last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX devices_site_idx ON devices (site);
CREATE INDEX devices_last_seen_idx ON devices (last_seen_at);

CREATE TABLE readings (
  id bigserial PRIMARY KEY,
  device_id text NOT NULL REFERENCES devices(id),
  parameter text NOT NULL,
  value double precision NOT NULL,
  unit text NOT NULL,
  recorded_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (device_id, parameter, recorded_at)   -- idempotency key
);
CREATE INDEX readings_device_time_idx ON readings (device_id, recorded_at DESC, id DESC);

CREATE TABLE quarantined_readings (
  id bigserial PRIMARY KEY,
  device_id text NOT NULL REFERENCES devices(id),
  payload jsonb NOT NULL,
  reason text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX quarantine_dedupe_idx ON quarantined_readings (device_id, md5(payload::text));

CREATE TABLE thresholds (
  parameter text PRIMARY KEY,
  min_value double precision,
  max_value double precision,
  severity text NOT NULL CHECK (severity IN ('warning','critical')),
  CHECK (min_value IS NOT NULL OR max_value IS NOT NULL),
  CHECK (min_value IS NULL OR max_value IS NULL OR min_value < max_value)
);

CREATE TABLE alerts (
  id bigserial PRIMARY KEY,
  device_id text NOT NULL REFERENCES devices(id),
  type text NOT NULL CHECK (type IN ('threshold','offline')),
  parameter text NOT NULL DEFAULT '',
  severity text NOT NULL CHECK (severity IN ('warning','critical')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
  message text NOT NULL,
  opened_at timestamptz NOT NULL DEFAULT now(),
  last_triggered_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
-- at most one OPEN alert per device/type/parameter
CREATE UNIQUE INDEX alerts_one_open_idx ON alerts (device_id, type, parameter) WHERE status = 'open';
CREATE INDEX alerts_list_idx ON alerts (status, severity, opened_at DESC);
