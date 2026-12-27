import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  Injectable,
  Module,
  Post,
  RawBodyRequest,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  AccessToken,
  EgressClient,
  EncodedFileOutput,
  EncodedFileType,
  RoomServiceClient,
  S3Upload,
  WebhookReceiver,
} from 'livekit-server-sdk';
import { PrismaService } from '../database/database.module';

@Injectable()
export class LivekitService {
  private get apiKey(): string {
    const k = process.env.LIVEKIT_API_KEY;
    if (!k) throw new Error('LIVEKIT_API_KEY missing');
    return k;
  }

  private get apiSecret(): string {
    const s = process.env.LIVEKIT_API_SECRET;
    if (!s) throw new Error('LIVEKIT_API_SECRET missing');
    return s;
  }

  private get internalUrl(): string {
    const u = process.env.LIVEKIT_INTERNAL_URL || process.env.LIVEKIT_URL || '';
    if (u.includes('.livekit.cloud')) {
      throw new Error('LiveKit Cloud is prohibited; self-hosted LiveKit SFU required.');
    }
    return u;
  }

  async createRoomToken(params: { roomName: string; identity: string; name: string; isHost: boolean }) {
    const token = new AccessToken(this.apiKey, this.apiSecret, {
      identity: params.identity,
      name: params.name,
      ttl: '2h',
    });
    token.addGrant({
      room: params.roomName,
      roomJoin: true,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
      roomAdmin: params.isHost,
      roomRecord: params.isHost,
    });
    return token.toJwt();
  }

  async startCompositeMp4Egress(roomName: string, objectKey: string) {
    const client = new EgressClient(this.internalUrl, this.apiKey, this.apiSecret);
    const output = new EncodedFileOutput({
      fileType: EncodedFileType.MP4,
      filepath: objectKey,
      output: {
        case: 's3',
        value: new S3Upload({
          accessKey: process.env.MINIO_ROOT_USER!,
          secret: process.env.MINIO_ROOT_PASSWORD!,
          bucket: process.env.MINIO_BUCKET || 'meridian-recordings',
          endpoint: `http://${process.env.MINIO_ENDPOINT || 'minio'}:${process.env.MINIO_PORT || '9000'}`,
          forcePathStyle: true,
        }),
      },
    });
    return client.startRoomCompositeEgress(roomName, { file: output }, { layout: 'grid' });
  }

  async stopEgress(egressId: string) {
    const client = new EgressClient(this.internalUrl, this.apiKey, this.apiSecret);
    return client.stopEgress(egressId);
  }

  async removeParticipant(roomName: string, identity: string) {
    const client = new RoomServiceClient(this.internalUrl, this.apiKey, this.apiSecret);
    return client.removeParticipant(roomName, identity);
  }

  async verifyWebhook(rawBody: string, authHeader: string) {
    const receiver = new WebhookReceiver(
      this.apiKey,
      process.env.LIVEKIT_WEBHOOK_SECRET || this.apiSecret,
    );
    return receiver.receive(rawBody, authHeader);
  }
}

@Controller('webhooks')
export class LivekitWebhookController {
  constructor(
    private readonly livekit: LivekitService,
    private readonly prisma: PrismaService,
  ) {}

  @Post('livekit')
  async handleWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('authorization') authHeader: string,
    @Body() _body: unknown,
  ) {
    const raw = req.rawBody?.toString('utf8');
    if (!raw) throw new BadRequestException('Raw webhook body required');

    let event;
    try {
      event = await this.livekit.verifyWebhook(raw, authHeader || '');
    } catch {
      throw new UnauthorizedException('Invalid LiveKit webhook signature');
    }

    await this.prisma.$transaction(async (tx) => {
      const exists = await tx.meetingEvent.findUnique({ where: { externalEventId: event.id } });
      if (exists) return;

      const meeting = event.room?.name
        ? await tx.meeting.findUnique({ where: { roomName: event.room.name } })
        : null;

      if (event.event === 'egress_ended' && event.egressInfo) {
        await tx.recording.updateMany({
          where: { egressId: event.egressInfo.egressId },
          data: {
            status: event.egressInfo.error ? 'FAILED' : 'COMPLETED',
            failureReason: event.egressInfo.error || null,
            endedAt: new Date(),
          },
        });
        if (meeting) {
          await tx.meeting.update({ where: { id: meeting.id }, data: { isRecordingActive: false } });
        }
      }

      await tx.meetingEvent.create({
        data: {
          meetingId: meeting?.id || null,
          eventType: `LIVEKIT_${event.event.toUpperCase()}`,
          externalEventId: event.id,
          payload: { room: event.room?.name, participant: event.participant?.identity },
        },
      });
    });

    return { ok: true };
  }
}

@Module({
  controllers: [LivekitWebhookController],
  providers: [LivekitService],
  exports: [LivekitService],
})
export class LivekitModule {}
