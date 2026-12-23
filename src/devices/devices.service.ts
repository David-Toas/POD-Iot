import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { hashKey, newDeviceKey } from '../auth/crypto';
import { DevicesRepo } from './devices.repo';
import { deviceStatus } from './status';

const view = (r: any) => ({
  deviceId: r.id, name: r.name, site: r.site, metadata: r.metadata,
  status: deviceStatus(r.last_seen_at), lastSeenAt: r.last_seen_at, createdAt: r.created_at,
});

@Injectable()
export class DevicesService {
  constructor(private readonly repo: DevicesRepo) {}

  async register(input: { deviceId: string; name: string; site: string; metadata: object }) {
    const apiKey = newDeviceKey();
    const row = await this.repo.insert(input, hashKey(apiKey));
    if (!row) throw new ConflictException('deviceId already registered');
    return { ...view(row), apiKey }; // the only time the plaintext key is returned
  }

  async get(id: string) {
    const row = await this.repo.find(id);
    if (!row) throw new NotFoundException('Device not found');
    return view(row);
  }

  async list(filter: { site?: string; status?: string; limit: number; offset: number }) {
    const { rows, total } = await this.repo.list(filter);
    return { data: rows.map(view), page: { limit: filter.limit, offset: filter.offset, total } };
  }

  async rotateKey(id: string) {
    const apiKey = newDeviceKey();
    if (!(await this.repo.setKeyHash(id, hashKey(apiKey)))) throw new NotFoundException('Device not found');
    return { apiKey };
  }

  async revokeKey(id: string) {
    if (!(await this.repo.setKeyHash(id, null))) throw new NotFoundException('Device not found');
  }
}
