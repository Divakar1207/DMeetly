import * as crypto from 'node:crypto';
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Controller, ForbiddenException, Get, Module, NotFoundException, Param, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/auth.guards';
import { PrismaService } from '../database/database.module';
import { LivekitModule, LivekitService } from '../livekit/livekit.module';

@Controller()
@UseGuards(JwtAuthGuard)
export class RecordingsController {
  private readonly s3 = new S3Client({
    region: 'us-east-1',
    endpoint: `http://${process.env.MINIO_ENDPOINT || 'minio'}:${process.env.MINIO_PORT || '9000'}`,
    forcePathStyle: true,
    credentials: {
      accessKeyId: process.env.MINIO_ROOT_USER || '',
      secretAccessKey: process.env.MINIO_ROOT_PASSWORD || '',
    },
  });

  constructor(
    private readonly prisma: PrismaService,
    private readonly livekit: LivekitService,
  ) {}

  @Post('meetings/:id/recordings/start')
  async start(@Param('id') id: string, @Req() req: { user: { sub: string; role: string } }) {
    const meeting = await this.prisma.meeting.findUnique({ where: { id } });
    if (!meeting) throw new NotFoundException();
    if (meeting.hostId !== req.user.sub && req.user.role !== 'ADMIN') {
      throw new ForbiddenException('Host permissions required');
    }
    const recId = crypto.randomUUID();
    const objectKey = `meetings/${meeting.id}/recordings/${recId}.mp4`;
    const egress = await this.livekit.startCompositeMp4Egress(meeting.roomName, objectKey);
    const recording = await this.prisma.recording.create({
      data: {
        id: recId,
        meetingId: meeting.id,
        startedById: req.user.sub,
        egressId: egress.egressId,
        status: 'RECORDING',
        objectKey,
        bucketName: process.env.MINIO_BUCKET || 'meridian-recordings',
      },
    });
    await this.prisma.meeting.update({ where: { id }, data: { isRecordingActive: true } });
    return { recording };
  }

  @Post('meetings/:id/recordings/stop')
  async stop(@Param('id') id: string, @Req() req: { user: { sub: string; role: string } }) {
    const meeting = await this.prisma.meeting.findUnique({ where: { id } });
    if (!meeting) throw new NotFoundException();
    if (meeting.hostId !== req.user.sub && req.user.role !== 'ADMIN') {
      throw new ForbiddenException('Host permissions required');
    }
    const active = await this.prisma.recording.findFirst({
      where: { meetingId: id, status: 'RECORDING' },
    });
    if (!active?.egressId) throw new NotFoundException('No active recording');
    await this.livekit.stopEgress(active.egressId);
    const recording = await this.prisma.recording.update({
      where: { id: active.id },
      data: { status: 'PROCESSING', endedAt: new Date() },
    });
    await this.prisma.meeting.update({ where: { id }, data: { isRecordingActive: false } });
    return { recording };
  }

  @Get('meetings/:id/recordings')
  async listByMeeting(@Param('id') id: string) {
    const recordings = await this.prisma.recording.findMany({
      where: { meetingId: id, NOT: { status: 'DELETED' } },
      orderBy: { startedAt: 'desc' },
    });
    return { recordings };
  }

  @Get('recordings/:id/download')
  async presignedDownload(@Param('id') id: string, @Req() req: { user: { sub: string; role: string } }) {
    const rec = await this.prisma.recording.findUnique({ where: { id }, include: { meeting: true } });
    if (!rec) throw new NotFoundException();
    const isParticipant = await this.prisma.meetingParticipant.findFirst({
      where: { meetingId: rec.meetingId, userId: req.user.sub },
    });
    if (req.user.role !== 'ADMIN' && rec.meeting.hostId !== req.user.sub && !isParticipant) {
      throw new ForbiddenException('Not authorized to download this recording');
    }
    const signedUrl = await getSignedUrl(
      this.s3,
      new GetObjectCommand({ Bucket: rec.bucketName, Key: rec.objectKey }),
      { expiresIn: 300 },
    );
    return { signedUrl, expiresInSeconds: 300 };
  }
}

@Module({
  imports: [LivekitModule],
  controllers: [RecordingsController],
})
export class RecordingsModule {}
