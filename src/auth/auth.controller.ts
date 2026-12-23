import { Body, Controller, HttpCode, Post, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Throttle } from '@nestjs/throttler';
import * as argon2 from 'argon2';
import { z } from 'zod';
import { Db } from '../common/db';
import { parse } from '../common/errors';

const Login = z.object({ email: z.string().email().toLowerCase(), password: z.string().min(1).max(200) });

@Controller('auth')
export class AuthController {
  private readonly dummyHash = argon2.hash('timing-equaliser');

  constructor(private readonly db: Db, private readonly jwt: JwtService) {}

  @Post('login')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async login(@Body() body: unknown) {
    const { email, password } = parse(Login, body);
    const [user] = await this.db.query('SELECT id, password_hash, role FROM users WHERE email = $1', [email]);
    const valid = await argon2.verify(user?.password_hash ?? (await this.dummyHash), password);
    if (!user || !valid) throw new UnauthorizedException('Invalid credentials');
    return { accessToken: await this.jwt.signAsync({ sub: user.id, role: user.role }), expiresIn: 900 };
  }
}
