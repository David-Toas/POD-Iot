import { Injectable } from '@nestjs/common';
import { Db } from '../common/db';
import { statusSql } from './status';

const COLUMNS = 'id, name, site, metadata, last_seen_at, created_at';

@Injectable()
export class DevicesRepo {
  constructor(private readonly db: Db) {}

  async insert(d: { deviceId: string; name: string; site: string; metadata: object }, keyHash: string) {
    const [row] = await this.db.query(
      `INSERT INTO devices (id, name, site, metadata, key_hash) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (id) DO NOTHING RETURNING ${COLUMNS}`,
      [d.deviceId, d.name, d.site, d.metadata, keyHash],
    );
    return row;
  }

  async find(id: string) {
    const [row] = await this.db.query(`SELECT ${COLUMNS} FROM devices WHERE id = $1`, [id]);
    return row;
  }

  async list(f: { site?: string; status?: string; limit: number; offset: number }) {
    const where = `WHERE ($1::text IS NULL OR site = $1) AND ($2::text IS NULL OR (${statusSql}) = $2)`;
    const params = [f.site ?? null, f.status ?? null];
    const rows = await this.db.query(
      `SELECT ${COLUMNS} FROM devices ${where} ORDER BY id LIMIT $3 OFFSET $4`, [...params, f.limit, f.offset]);
    const [{ total }] = await this.db.query(`SELECT count(*)::int AS total FROM devices ${where}`, params);
    return { rows, total };
  }

  async setKeyHash(id: string, hash: string | null) {
    const rows = await this.db.query('UPDATE devices SET key_hash = $2 WHERE id = $1 RETURNING id', [id, hash]);
    return rows.length > 0;
  }
}
