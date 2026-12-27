import * as crypto from 'node:crypto';
import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Injectable,
  Module,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { IsEmail, IsOptional, IsString, MinLength } from 'class-validator';
import { PrismaService } from '../database/database.module';

class RegisterDto {
  @IsEmail() email!: string;
  @IsString() @MinLength(8) password!: string;
  @IsString() @MinLength(2) fullName!: string;
  @IsOptional() @IsString() jobTitle?: string;
}

class LoginDto {
  @IsEmail() email!: string;
  @IsString() @MinLength(1) password!: string;
}

class RefreshDto {
  @IsString() refreshToken!: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  private sha256(val: string) {
    return crypto.createHash('sha256').update(val).digest('hex');
  }

  private async issueSession(userId: string, email: string, role: string, fullName: string, familyId?: string, req?: { ip?: string; headers?: Record<string, string> }) {
    const accessToken = this.jwt.sign(
      { sub: userId, email, role, fullName, type: 'access' },
      { secret: process.env.JWT_ACCESS_SECRET, expiresIn: process.env.JWT_ACCESS_TTL || '15m' },
    );

    const tokenId = crypto.randomUUID();
    const fid = familyId || crypto.randomUUID();
    const days = Number(process.env.JWT_REFRESH_TTL_DAYS || 30);
    const refreshToken = this.jwt.sign(
      { jti: tokenId, sub: userId, fid, type: 'refresh' },
      { secret: process.env.JWT_REFRESH_SECRET, expiresIn: `${days}d` },
    );

    await this.prisma.refreshToken.create({
      data: {
        id: tokenId,
        userId,
        tokenHash: this.sha256(refreshToken),
        familyId: fid,
        expiresAt: new Date(Date.now() + days * 86400 * 1000),
        userAgent: req?.headers?.['user-agent']?.slice(0, 250) || null,
        ipAddress: req?.ip || null,
      },
    });

    return { accessToken, refreshToken };
  }

  async register(dto: RegisterDto, req: { ip?: string; headers?: Record<string, string> }) {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) throw new ConflictException('Email already registered');

    const totalUsers = await this.prisma.user.count();
    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });

    const user = await this.prisma.user.create({
      data: {
        email,
        passwordHash,
        fullName: dto.fullName.trim(),
        jobTitle: dto.jobTitle?.trim() || null,
        role: totalUsers === 0 ? 'ADMIN' : 'HOST',
        status: 'ACTIVE',
      },
      select: { id: true, email: true, fullName: true, jobTitle: true, role: true, status: true, createdAt: true },
    });

    const tokens = await this.issueSession(user.id, user.email, user.role, user.fullName, undefined, req);
    return { user, ...tokens };
  }

  async login(dto: LoginDto, req: { ip?: string; headers?: Record<string, string> }) {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email.trim().toLowerCase() } });
    if (!user || !(await argon2.verify(user.passwordHash, dto.password))) {
      throw new UnauthorizedException('Invalid email or password');
    }
    if (user.status !== 'ACTIVE') throw new ForbiddenException('Account suspended');

    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    const tokens = await this.issueSession(user.id, user.email, user.role, user.fullName, undefined, req);
    return {
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        jobTitle: user.jobTitle,
        role: user.role,
        status: user.status,
      },
      ...tokens,
    };
  }

  async refresh(refreshToken: string, req: { ip?: string; headers?: Record<string, string> }) {
    let decoded: { jti: string; sub: string; fid: string; type: string };
    try {
      decoded = this.jwt.verify(refreshToken, { secret: process.env.JWT_REFRESH_SECRET });
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const hash = this.sha256(refreshToken);
    const stored = await this.prisma.refreshToken.findUnique({ where: { tokenHash: hash }, include: { user: true } });
    if (!stored || stored.revokedAt || stored.expiresAt <= new Date()) {
      await this.prisma.refreshToken.updateMany({
        where: { familyId: decoded.fid, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException('Refresh token revoked or expired');
    }

    const tokens = await this.issueSession(stored.user.id, stored.user.email, stored.user.role, stored.user.fullName, stored.familyId, req);
    await this.prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    });

    return {
      user: {
        id: stored.user.id,
        email: stored.user.email,
        fullName: stored.user.fullName,
        role: stored.user.role,
        status: stored.user.status,
      },
      ...tokens,
    };
  }

  async logout(refreshToken: string) {
    if (!refreshToken) return { ok: true };
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash: this.sha256(refreshToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { ok: true };
  }
}

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('register')
  register(@Body() dto: RegisterDto, @Req() req: { ip?: string; headers?: Record<string, string> }) {
    return this.auth.register(dto, req);
  }

  @Post('login')
  login(@Body() dto: LoginDto, @Req() req: { ip?: string; headers?: Record<string, string> }) {
    return this.auth.login(dto, req);
  }

  @Post('refresh')
  refresh(@Body() dto: RefreshDto, @Req() req: { ip?: string; headers?: Record<string, string> }) {
    return this.auth.refresh(dto.refreshToken, req);
  }

  @Post('logout')
  logout(@Body() dto: RefreshDto) {
    return this.auth.logout(dto.refreshToken);
  }
}

@Module({
  imports: [JwtModule.register({ global: true })],
  controllers: [AuthController],
  providers: [AuthService],
  exports: [AuthService, JwtModule],
})
export class AuthModule {}
