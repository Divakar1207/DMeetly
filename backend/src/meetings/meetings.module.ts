import * as crypto from 'node:crypto';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  GoneException,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { IsBoolean, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { JwtAuthGuard } from '../common/guards/auth.guards';
import { PrismaService } from '../database/database.module';
import { LivekitModule, LivekitService } from '../livekit/livekit.module';

class CreateMeetingDto {
  @IsString() title!: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsBoolean() instant?: boolean;
  @IsOptional() @IsString() scheduledStartAt?: string;
  @IsOptional() @IsInt() @Min(2) @Max(10) maxParticipants?: number;
  @IsOptional() @IsBoolean() allowGuests?: boolean;
  @IsOptional() @IsBoolean() waitingRoomEnabled?: boolean;
}

class JoinMeetingDto {
  @IsOptional() @IsString() guestName?: string;
  @IsOptional() @IsString() clientSessionId?: string;
}

@Injectable()
export class MeetingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly livekit: LivekitService,
  ) {}

  private generateCode(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const seg = (n: number) =>
      Array.from(crypto.randomBytes(n)).map((b) => chars[b % chars.length]).join('');
    return `MRD-${seg(4)}-${seg(4)}`;
  }

  async create(userId: string, dto: CreateMeetingDto) {
    const id = crypto.randomUUID();
    const isInstant = dto.instant ?? !dto.scheduledStartAt;
    const meeting = await this.prisma.meeting.create({
      data: {
        id,
        meetingCode: this.generateCode(),
        roomName: `mrd_${id.replace(/-/g, '').slice(0, 16)}`,
        title: dto.title.trim(),
        description: dto.description?.trim() || null,
        hostId: userId,
        status: isInstant ? 'ACTIVE' : 'SCHEDULED',
        maxParticipants: Math.min(10, dto.maxParticipants ?? 10),
        allowGuests: dto.allowGuests ?? true,
        waitingRoomEnabled: dto.waitingRoomEnabled ?? false,
        scheduledStartAt: dto.scheduledStartAt ? new Date(dto.scheduledStartAt) : null,
        startedAt: isInstant ? new Date() : null,
      },
    });
    return { meeting };
  }

  async list(userId: string, role: string) {
    const meetings = await this.prisma.meeting.findMany({
      where:
        role === 'ADMIN'
          ? {}
          : {
              OR: [
                { hostId: userId },
                { participants: { some: { userId } } },
              ],
            },
      orderBy: { createdAt: 'desc' },
    });
    return { meetings };
  }

  async getOne(idOrCode: string) {
    const meeting = await this.prisma.meeting.findFirst({
      where: {
        OR: [{ id: idOrCode }, { meetingCode: idOrCode.toUpperCase() }],
      },
    });
    if (!meeting) throw new NotFoundException('Meeting not found');
    return { meeting };
  }

  async joinAtomic(idOrCode: string, userId: string | null, dto: JoinMeetingDto) {
    const result = await this.prisma.$transaction(
      async (tx) => {
        const meeting = await tx.meeting.findFirst({
          where: { OR: [{ id: idOrCode }, { meetingCode: idOrCode.toUpperCase() }] },
        });
        if (!meeting) throw new NotFoundException('Meeting not found');
        if (meeting.status === 'ENDED' || meeting.status === 'CANCELLED') {
          throw new GoneException('Meeting has already ended');
        }

        // Row-level lock ensures strict 10-participant ceiling under concurrent joins
        await tx.$executeRaw`SELECT id FROM meetings WHERE id = ${meeting.id}::uuid FOR UPDATE`;

        const user = userId ? await tx.user.findUnique({ where: { id: userId } }) : null;
        if (!user && !meeting.allowGuests) throw new ForbiddenException('Guest access disabled');
        if (!user && !dto.guestName?.trim()) throw new BadRequestException('Guest name required');

        const isHost = Boolean(user && (user.id === meeting.hostId || user.role === 'ADMIN'));
        const identityKey = user ? `user:${user.id}` : `guest:${dto.clientSessionId || crypto.randomUUID()}`;

        const activeCount = await tx.meetingParticipant.count({
          where: { meetingId: meeting.id, admissionStatus: 'ADMITTED', NOT: { identityKey } },
        });
        if (activeCount >= meeting.maxParticipants) {
          throw new ConflictException('Meeting capacity reached (max 10 participants)');
        }

        const admissionStatus = meeting.waitingRoomEnabled && !isHost ? 'WAITING' : 'ADMITTED';
        const participant = await tx.meetingParticipant.upsert({
          where: { meetingId_identityKey: { meetingId: meeting.id, identityKey } },
          create: {
            meetingId: meeting.id,
            userId: user?.id || null,
            guestName: user ? null : dto.guestName!.trim(),
            identityKey,
            role: isHost ? 'HOST' : user ? 'PARTICIPANT' : 'GUEST',
            admissionStatus,
            joinedAt: admissionStatus === 'ADMITTED' ? new Date() : null,
          },
          update: {
            admissionStatus,
            leftAt: null,
            joinedAt: admissionStatus === 'ADMITTED' ? new Date() : null,
          },
        });

        if (admissionStatus === 'ADMITTED' && meeting.status === 'SCHEDULED') {
          await tx.meeting.update({
            where: { id: meeting.id },
            data: { status: 'ACTIVE', startedAt: meeting.startedAt || new Date() },
          });
        }

        return { meeting, participant, isHost, displayName: user?.fullName || dto.guestName!.trim() };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    const livekitToken =
      result.participant.admissionStatus === 'ADMITTED'
        ? await this.livekit.createRoomToken({
            roomName: result.meeting.roomName,
            identity: result.participant.identityKey,
            name: result.displayName,
            isHost: result.isHost,
          })
        : null;

    return {
      meeting: result.meeting,
      participant: result.participant,
      media: {
        mode: 'livekit-sfu',
        livekitUrl: process.env.LIVEKIT_URL,
        livekitToken,
      },
    };
  }

  async leave(idOrCode: string, userId: string | null) {
    const { meeting } = await this.getOne(idOrCode);
    if (userId) {
      await this.prisma.meetingParticipant.updateMany({
        where: { meetingId: meeting.id, userId, admissionStatus: 'ADMITTED' },
        data: { admissionStatus: 'LEFT', leftAt: new Date() },
      });
    }
    return { ok: true };
  }

  async end(id: string, userId: string, role: string) {
    const meeting = await this.prisma.meeting.findUnique({ where: { id } });
    if (!meeting) throw new NotFoundException('Meeting not found');
    if (meeting.hostId !== userId && role !== 'ADMIN') {
      throw new ForbiddenException('Only the host or admin can end this meeting');
    }
    const updated = await this.prisma.meeting.update({
      where: { id },
      data: { status: 'ENDED', endedAt: new Date(), isRecordingActive: false },
    });
    return { meeting: updated };
  }
}

@Controller('meetings')
export class MeetingsController {
  constructor(private readonly service: MeetingsService) {}

  @Post()
  @UseGuards(JwtAuthGuard)
  create(@Req() req: { user: { sub: string } }, @Body() dto: CreateMeetingDto) {
    return this.service.create(req.user.sub, dto);
  }

  @Get()
  @UseGuards(JwtAuthGuard)
  list(@Req() req: { user: { sub: string; role: string } }) {
    return this.service.list(req.user.sub, req.user.role);
  }

  @Get(':id')
  getOne(@Param('id') id: string) {
    return this.service.getOne(id);
  }

  @Post(':id/join')
  join(@Param('id') id: string, @Req() req: { user?: { sub: string } }, @Body() dto: JoinMeetingDto) {
    return this.service.joinAtomic(id, req.user?.sub || null, dto);
  }

  @Post(':id/leave')
  leave(@Param('id') id: string, @Req() req: { user?: { sub: string } }) {
    return this.service.leave(id, req.user?.sub || null);
  }

  @Post(':id/end')
  @UseGuards(JwtAuthGuard)
  end(@Param('id') id: string, @Req() req: { user: { sub: string; role: string } }) {
    return this.service.end(id, req.user.sub, req.user.role);
  }
}

@Module({
  imports: [LivekitModule],
  controllers: [MeetingsController],
  providers: [MeetingsService],
  exports: [MeetingsService],
})
export class MeetingsModule {}
