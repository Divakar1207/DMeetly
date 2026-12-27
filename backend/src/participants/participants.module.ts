import { Controller, ForbiddenException, Get, Module, NotFoundException, Param, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/auth.guards';
import { PrismaService } from '../database/database.module';
import { LivekitModule, LivekitService } from '../livekit/livekit.module';

@Controller('meetings/:id')
@UseGuards(JwtAuthGuard)
export class ParticipantsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly livekit: LivekitService,
  ) {}

  @Get('participants')
  async list(@Param('id') id: string) {
    const participants = await this.prisma.meetingParticipant.findMany({
      where: { meetingId: id },
      orderBy: { createdAt: 'asc' },
    });
    return { participants };
  }

  @Post('participants/:participantId/remove')
  async remove(
    @Param('id') id: string,
    @Param('participantId') participantId: string,
    @Req() req: { user: { sub: string; role: string } },
  ) {
    const meeting = await this.prisma.meeting.findUnique({ where: { id } });
    if (!meeting) throw new NotFoundException();
    if (meeting.hostId !== req.user.sub && req.user.role !== 'ADMIN') {
      throw new ForbiddenException('Host authorization required');
    }
    const target = await this.prisma.meetingParticipant.update({
      where: { id: participantId },
      data: { admissionStatus: 'REMOVED', leftAt: new Date() },
    });
    await this.livekit.removeParticipant(meeting.roomName, target.identityKey);
    return { ok: true };
  }
}

@Module({
  imports: [LivekitModule],
  controllers: [ParticipantsController],
})
export class ParticipantsModule {}
