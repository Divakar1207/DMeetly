import { Body, Controller, Get, Module, Param, Patch, UseGuards } from '@nestjs/common';
import type { AccountStatus, UserRole } from '@prisma/client';
import { JwtAuthGuard, Roles, RolesGuard } from '../common/guards/auth.guards';
import { PrismaService } from '../database/database.module';

@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('overview')
  async overview() {
    const [totalUsers, activeMeetings, totalMeetings, totalRecordings] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.meeting.count({ where: { status: 'ACTIVE' } }),
      this.prisma.meeting.count(),
      this.prisma.recording.count({ where: { NOT: { status: 'DELETED' } } }),
    ]);
    return { totalUsers, activeMeetings, totalMeetings, totalRecordings };
  }

  @Get('users')
  async users() {
    const users = await this.prisma.user.findMany({
      select: { id: true, email: true, fullName: true, role: true, status: true, lastLoginAt: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    });
    return { users };
  }

  @Patch('users/:id')
  updateUser(@Param('id') id: string, @Body() body: { role?: UserRole; status?: AccountStatus }) {
    return this.prisma.user.update({
      where: { id },
      data: { ...(body.role ? { role: body.role } : {}), ...(body.status ? { status: body.status } : {}) },
      select: { id: true, email: true, fullName: true, role: true, status: true },
    });
  }

  @Get('audit-logs')
  async auditLogs() {
    const logs = await this.prisma.meetingEvent.findMany({
      take: 150,
      orderBy: { createdAt: 'desc' },
    });
    return { logs };
  }
}

@Module({ controllers: [AdminController] })
export class AdminModule {}
