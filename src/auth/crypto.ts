import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** Device keys carry 256 bits of entropy, so a fast hash is sufficient (unlike passwords). */
export const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');
export const newDeviceKey = () => `pod_${randomBytes(32).toString('base64url')}`;
export const keyMatches = (key: string, hash: string) =>
  timingSafeEqual(Buffer.from(hashKey(key), 'hex'), Buffer.from(hash, 'hex'));
