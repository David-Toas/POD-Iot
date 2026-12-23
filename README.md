# POD IoT Platform API

NestJS, TypeScript and PostgreSQL. SQL is written by hand with `pg`, so constraints, idempotency and locking are visible.

## Run with Docker
    cp .env.example .env        # replace every placeholder (use a URL-safe POSTGRES_PASSWORD)
    docker compose up --build -d
    docker compose exec api node dist/src/seed.js   # admin, thresholds, demo device (key printed once)

## Run locally (Node 22, PostgreSQL 16)
    npm ci && npm run build
    set -a; . ./.env; set +a
    npm run migrate && npm run seed && npm start

## Tests
Point `TEST_DATABASE_URL` at a **disposable** database: the tests drop its `public` schema.

    TEST_DATABASE_URL=postgres://USER:PASSWORD@localhost:5432/pod_test npm test

## Environment
| Variable | Purpose | Default |
|---|---|---|
| DATABASE_URL | PostgreSQL connection | required |
| JWT_SECRET | signs user tokens, 32+ chars | required |
| PORT | HTTP port | 3000 |
| STALE_AFTER_SECONDS / OFFLINE_AFTER_SECONDS | status rule | 300 / 900 |
| SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD | seed only | none |
| POSTGRES_PASSWORD | Docker Compose only | none |

## Architecture
Feature folders under `src/`: controllers (HTTP and validation), services (rules), repositories (SQL).
Small read-only endpoints (alerts list, summary) query the database from the controller to avoid empty layers.

See [API](docs/API.md) and [walkthrough](docs/WALKTHROUGH.md).

## Design assumptions
- Status from server receipt time of the last authenticated, well-formed submission: online up to 5 min, stale up to 15, then offline; `never_seen` before the first.
- Ingestion is synchronous. A 200 response means the data is committed.
- Idempotency key is (device, parameter, recordedAt). First write wins; a different value is counted as a conflict.
- Readings more than 5 min ahead or 7 days old are quarantined. Readings older than 15 min are stored but do not change threshold alerts.
- Parameters: `ph`, `temperature` (°C), `dissolved_oxygen` (mg/L), `turbidity` (NTU). Seeded thresholds are examples, not POD's operating limits.
- Single organisation: any signed-in user can read all devices; admins can change them.
