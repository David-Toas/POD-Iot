import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import * as argon2 from 'argon2';
import request from 'supertest';

// Tests DROP the schema, so they use a separate variable on purpose.
if (!process.env.TEST_DATABASE_URL) throw new Error('TEST_DATABASE_URL is required');
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.JWT_SECRET ??= 'test-only-secret-test-only-secret-123';
process.env.LOG_LEVEL = 'silent';

describe('POD IoT API', () => {
  let app: any, db: any, alerts: any, http: any, token: string, key: string;
  const id = 'POD-TEST-001';
  const auth = () => ({ Authorization: `Bearer ${token}` });
  const reading = (value: number, minutesAgo = 0, parameter = 'ph', unit = 'pH') => ({
    parameter, value, unit, recordedAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
  });
  const send = (readings: unknown[], k = key) =>
    request(http).post(`/api/v1/devices/${id}/telemetry`).set('Authorization', `Bearer ${k}`).send({ readings });
  const openAlerts = async () =>
    (await request(http).get('/api/v1/alerts?status=open').set(auth()).expect(200)).body.data;

  before(async () => {
    const { createApp } = await import('../src/app');
    const { Db, migrate } = await import('../src/common/db');
    const { AlertsService } = await import('../src/alerts/alerts.service');
    app = await createApp();
    await app.init();
    db = app.get(Db);
    alerts = app.get(AlertsService);
    http = app.getHttpServer();
    await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
    await migrate(db);
    await db.query(`INSERT INTO users (email,password_hash,role) VALUES ('a@example.com',$1,'admin')`,
      [await argon2.hash('correct-horse-battery')]);
    await db.query(`INSERT INTO thresholds VALUES ('ph',6.5,8.5,'warning')`);
    token = (await request(http).post('/api/v1/auth/login')
      .send({ email: 'a@example.com', password: 'correct-horse-battery' }).expect(200)).body.accessToken;
  });
  after(() => app?.close());

  it('registers a device once and never exposes the key again', async () => {
    const body = { deviceId: id, name: 'Sensor', site: 'Lab' };
    key = (await request(http).post('/api/v1/devices').set(auth()).send(body).expect(201)).body.apiKey;
    await request(http).post('/api/v1/devices').set(auth()).send(body).expect(409);
    const got = await request(http).get(`/api/v1/devices/${id}`).set(auth()).expect(200);
    assert.equal(got.body.status, 'never_seen');
    assert.equal(got.body.apiKey, undefined);
  });

  it('rejects unauthorised requests', async () => {
    await request(http).get('/api/v1/devices').expect(401);
    await send([reading(7)], 'pod_wrong').expect(401);
    await send([reading(7)], token).expect(401);
    await request(http).get('/api/v1/devices').set('Authorization', `Bearer ${key}`).expect(401);
  });

  it('rejects a bad envelope and quarantines bad readings', async () => {
    await send([]).expect(400);
    const res = await send([
      reading(7, 1),
      reading(7, 0, 'salinity'),
      reading(7, 0, 'ph', 'volts'),
      reading(99),
      reading(7, -60),
      reading(7, 8 * 24 * 60),
      { parameter: 'ph' },
    ]).expect(200);
    assert.equal(res.body.accepted, 1);
    assert.equal(res.body.quarantined.length, 6);
  });

  it('is idempotent across retries and concurrent submissions', async () => {
    const batch = [reading(7.1, 2)];
    const results = await Promise.all(Array.from({ length: 5 }, () => send(batch).expect(200)));
    assert.equal(results.reduce((n, r) => n + r.body.accepted, 0), 1);
    assert.equal(results.reduce((n, r) => n + r.body.duplicates, 0), 4);
    const changed = await send([{ ...batch[0], value: 8 }]).expect(200);
    assert.equal(changed.body.conflicts, 1);
  });

  it('keeps one open alert, ignores old data, then resolves', async () => {
    await send([reading(9.1, 0.3)]).expect(200);
    await send([reading(9.4, 0.2)]).expect(200);
    assert.equal((await openAlerts()).length, 1);
    await send([reading(7, 60)]).expect(200); // late, healthy value
    assert.equal((await openAlerts()).length, 1);
    await send([reading(7.2)]).expect(200);
    assert.equal((await openAlerts()).length, 0);
  });

  it('raises one offline alert and resolves it on reconnect', async () => {
    await db.query(`UPDATE devices SET last_seen_at = now() - interval '1 hour'`);
    assert.equal(await alerts.raiseOfflineAlerts(), 1);
    assert.equal(await alerts.raiseOfflineAlerts(), 0);
    const summary = (await request(http).get('/api/v1/dashboard/summary').set(auth()).expect(200)).body;
    assert.deepEqual([summary.total, summary.offline, summary.alerting], [1, 1, 1]);
    await send([reading(7.3)]).expect(200);
    assert.equal((await openAlerts()).length, 0);
  });

  it('paginates readings without gaps or repeats', async () => {
    const seen: string[] = [];
    let cursor = '';
    do {
      const res = await request(http)
        .get(`/api/v1/devices/${id}/readings?parameter=ph&limit=2${cursor && `&cursor=${cursor}`}`)
        .set(auth()).expect(200);
      seen.push(...res.body.data.map((r: any) => r.recordedAt));
      cursor = res.body.nextCursor ?? '';
    } while (cursor);
    assert.equal(seen.length, 7);
    assert.equal(new Set(seen).size, 7);
    assert.deepEqual(seen, [...seen].sort().reverse());
  });

  it('rolls back readings if the alert write fails, so a retry is safe', async () => {
    await db.query(`CREATE FUNCTION boom() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''boom''; END';
      CREATE TRIGGER boom BEFORE INSERT ON alerts FOR EACH ROW EXECUTE FUNCTION boom()`);
    const batch = [reading(9.9)];
    await send(batch).expect(500);
    await db.query('DROP TRIGGER boom ON alerts');
    const retry = await send(batch).expect(200);
    assert.deepEqual([retry.body.accepted, retry.body.duplicates], [1, 0]);
    assert.equal((await openAlerts()).length, 1);
  });

  it('stops accepting a revoked key', async () => {
    await request(http).delete(`/api/v1/devices/${id}/key`).set(auth()).expect(204);
    await send([reading(7)]).expect(401);
  });
});
