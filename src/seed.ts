import * as argon2 from 'argon2';
import { hashKey, newDeviceKey } from './auth/crypto';
import { Db } from './common/db';

async function main() {
  const { SEED_ADMIN_EMAIL: email, SEED_ADMIN_PASSWORD: password } = process.env;
  if (!email || !password || password.length < 12) {
    throw new Error('Set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD (12+ characters)');
  }
  const db = new Db();
  await db.query(
    `INSERT INTO users (email, password_hash, role) VALUES ($1,$2,'admin') ON CONFLICT (email) DO NOTHING`,
    [email.toLowerCase(), await argon2.hash(password)]);
  await db.query(
    `INSERT INTO thresholds VALUES ('ph',6.5,8.5,'warning'), ('temperature',5,35,'warning'),
     ('dissolved_oxygen',4,NULL,'critical'), ('turbidity',NULL,50,'warning') ON CONFLICT DO NOTHING`);
  const key = newDeviceKey();
  const created = await db.query(
    `INSERT INTO devices (id, name, site, key_hash) VALUES ('POD-LOOP-001','Loop sensor 1','Demo site',$1)
     ON CONFLICT DO NOTHING RETURNING id`, [hashKey(key)]);
  if (created.length) console.log(`Demo device POD-LOOP-001 key (shown once): ${key}`);
  await db.onModuleDestroy();
}
void main();
