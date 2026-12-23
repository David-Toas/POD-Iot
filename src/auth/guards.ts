import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Db } from '../common/db';
import { keyMatches } from './crypto';

const bearer = (req: any): string | undefined => /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1];

@Injectable()
export class UserGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}

  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    try {
      req.user = await this.jwt.verifyAsync(bearer(req) ?? '', { algorithms: ['HS256'] });
      return true;
    } catch {
      throw new UnauthorizedException('Valid user token required');
    }
  }
}

/** Use after UserGuard. */
@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(ctx: ExecutionContext) {
    if (ctx.switchToHttp().getRequest().user?.role !== 'admin') throw new ForbiddenException('Admin role required');
    return true;
  }
}

/** A device key only authorises submissions for its own deviceId. */
@Injectable()
export class DeviceGuard implements CanActivate {
  constructor(private readonly db: Db) {}

  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    const key = bearer(req);
    const [device] = await this.db.query('SELECT key_hash FROM devices WHERE id = $1', [req.params.deviceId]);
    if (!key || !device?.key_hash || !keyMatches(key, device.key_hash)) {
      throw new UnauthorizedException('Valid device key required');
    }
    return true;
  }
}
