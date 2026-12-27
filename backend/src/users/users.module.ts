import { Controller, Get, Module, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/auth.guards';
import { PrismaService } from '../database/database.module';

@Controller('users')
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('me')
  async me(@Req() req: { user: { sub: string } }) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: req.user.sub },
      select: {
        id: true,
        email: true,
        fullName: true,
        jobTitle: true,
        avatarUrl: true,
        role: true,
        status: true,
        lastLoginAt: true,
        createdAt: true,
      },
    });
    return { user };
  }
}

@Module({ controllers: [UsersController] })
export class UsersModule {}
