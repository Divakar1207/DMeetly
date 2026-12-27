import { Controller, ForbiddenException, Get, Module, Param, Req, UseGuards } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConnectedSocket, MessageBody, OnGatewayConnection, SubscribeMessage, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { JwtAuthGuard } from '../common/guards/auth.guards';
import { PrismaService } from '../database/database.module';

@WebSocketGateway({ cors: { origin: true, credentials: true }, path: '/socket.io' })
export class ChatGateway implements OnGatewayConnection {
  @WebSocketServer() server!: Server;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async handleConnection(socket: Socket) {
    try {
      const token = socket.handshake.auth?.token as string;
      const decoded = this.jwt.verify(token, { secret: process.env.JWT_ACCESS_SECRET }) as { sub: string; fullName: string };
      socket.data.user = decoded;
    } catch {
      socket.disconnect(true);
    }
  }

  @SubscribeMessage('chat:send')
  async onMessage(
    @ConnectedSocket() socket: Socket,
    @MessageBody() payload: { meetingId: string; content: string },
  ) {
    const user = socket.data.user as { sub: string; fullName: string } | undefined;
    if (!user) return { ok: false, error: 'Unauthorized' };

    const participant = await this.prisma.meetingParticipant.findFirst({
      where: { meetingId: payload.meetingId, userId: user.sub, admissionStatus: 'ADMITTED' },
    });
    if (!participant) return { ok: false, error: 'Not an admitted participant' };

    const saved = await this.prisma.message.create({
      data: {
        meetingId: payload.meetingId,
        senderParticipantId: participant.id,
        senderUserId: user.sub,
        senderName: user.fullName,
        content: payload.content.trim().slice(0, 2000),
      },
    });
    this.server.to(`room:${payload.meetingId}`).emit('chat:message', saved);
    return { ok: true, message: saved };
  }
}

@Controller('meetings/:id/messages')
@UseGuards(JwtAuthGuard)
export class ChatController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async history(@Param('id') meetingId: string, @Req() req: { user: { sub: string; role: string } }) {
    const participant = await this.prisma.meetingParticipant.findFirst({
      where: { meetingId, userId: req.user.sub, admissionStatus: 'ADMITTED' },
    });
    if (!participant && req.user.role !== 'ADMIN') {
      throw new ForbiddenException('Not authorized for this meeting chat');
    }
    const messages = await this.prisma.message.findMany({
      where: { meetingId },
      orderBy: { createdAt: 'asc' },
    });
    return { messages };
  }
}

@Module({
  controllers: [ChatController],
  providers: [ChatGateway],
})
export class ChatModule {}
