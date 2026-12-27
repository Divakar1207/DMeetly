import type { Server as HttpServer } from 'node:http';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import { v4 as uuidv4 } from 'uuid';
import { db } from './db.ts';
import { verifyParticipantSessionToken, type ParticipantSessionPayload } from './security.ts';

interface SocketPresence {
  socketId: string;
  participantId: string;
  identityKey: string;
  displayName: string;
  role: 'HOST' | 'PARTICIPANT' | 'GUEST';
  audioEnabled: boolean;
  videoEnabled: boolean;
  screenSharing: boolean;
  handRaised: boolean;
}

let ioInstance: SocketIOServer | null = null;
// roomMap: meetingId -> Map<socketId, SocketPresence>
const roomPresence = new Map<string, Map<string, SocketPresence>>();

export function getIO(): SocketIOServer | null {
  return ioInstance;
}

export function initRealtimeServer(httpServer: HttpServer): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    path: '/socket.io',
    cors: {
      origin: process.env.CORS_ORIGIN || true,
      credentials: true,
    },
  });

  ioInstance = io;

  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth?.participantToken as string | undefined;
      if (!token) {
        return next(new Error('Missing participant session token'));
      }
      const session = verifyParticipantSessionToken(token);
      (socket.data as { session: ParticipantSessionPayload }).session = session;
      return next();
    } catch {
      return next(new Error('Invalid or expired participant session token'));
    }
  });

  io.on('connection', async (socket: Socket) => {
    const session = (socket.data as { session: ParticipantSessionPayload }).session;
    const meetingId = session.meetingId;

    const authorized = await db.read((state) => {
      const meeting = state.meetings.find((m) => m.id === meetingId);
      const participant = state.meetingParticipants.find(
        (p) => p.id === session.participantId && p.meetingId === meetingId,
      );
      if (!meeting || meeting.status === 'ENDED' || meeting.status === 'CANCELLED') {
        return { ok: false as const, reason: 'Meeting is closed' };
      }
      if (!participant) {
        return { ok: false as const, reason: 'Participant not registered' };
      }
      if (participant.admissionStatus === 'REMOVED' || participant.admissionStatus === 'REJECTED') {
        return { ok: false as const, reason: 'Access revoked' };
      }
      return { ok: true as const, participant, meeting };
    });

    if (!authorized.ok) {
      socket.emit('room:error', { message: authorized.reason });
      socket.disconnect(true);
      return;
    }

    // Join personal participant channel (used to notify waiting users when admitted)
    socket.join(`participant:${session.participantId}`);

    if (authorized.participant.admissionStatus === 'WAITING') {
      socket.join(`waiting:${meetingId}`);
      io.to(`host:${meetingId}`).emit('participant:waiting', {
        participant: authorized.participant,
      });
    } else if (authorized.participant.admissionStatus === 'ADMITTED') {
      registerAdmittedPresence(io, socket, session);
    }

    socket.on('room:sync-admitted', async () => {
      const latest = await db.read((state) =>
        state.meetingParticipants.find(
          (p) => p.id === session.participantId && p.meetingId === meetingId,
        ),
      );
      if (latest?.admissionStatus === 'ADMITTED') {
        socket.leave(`waiting:${meetingId}`);
        registerAdmittedPresence(io, socket, session);
      }
    });

    // Real-time chat with strict server-side membership validation & PostgreSQL/store persistence
    socket.on('chat:send', async (payload: { content?: string; clientTempId?: string }, ack?: (res: unknown) => void) => {
      try {
        const content = (payload?.content || '').trim();
        if (!content || content.length > 2000) {
          ack?.({ ok: false, error: 'Message must be 1–2000 characters.' });
          return;
        }

        const saved = await db.transaction((state) => {
          const meeting = state.meetings.find((m) => m.id === meetingId);
          const participant = state.meetingParticipants.find(
            (p) => p.id === session.participantId && p.meetingId === meetingId,
          );
          if (!meeting || meeting.status === 'ENDED' || meeting.status === 'CANCELLED') {
            throw new Error('Meeting has ended.');
          }
          if (!participant || participant.admissionStatus !== 'ADMITTED') {
            throw new Error('Only admitted meeting participants may send chat messages.');
          }
          const msg = {
            id: uuidv4(),
            meetingId,
            senderParticipantId: participant.id,
            senderUserId: participant.userId,
            senderName: participant.displayName,
            content,
            messageType: 'TEXT' as const,
            createdAt: new Date().toISOString(),
          };
          state.messages.push(msg);
          return msg;
        });

        io.to(`room:${meetingId}`).emit('chat:message', saved);
        ack?.({ ok: true, message: saved });
      } catch (err) {
        ack?.({ ok: false, error: err instanceof Error ? err.message : 'Unable to send message' });
      }
    });

    // Media & Screen Sharing status sync
    socket.on('media:state', (state: Partial<Pick<SocketPresence, 'audioEnabled' | 'videoEnabled' | 'screenSharing' | 'handRaised'>>) => {
      const room = roomPresence.get(meetingId);
      const entry = room?.get(socket.id);
      if (!entry) return;
      if (typeof state.audioEnabled === 'boolean') entry.audioEnabled = state.audioEnabled;
      if (typeof state.videoEnabled === 'boolean') entry.videoEnabled = state.videoEnabled;
      if (typeof state.screenSharing === 'boolean') entry.screenSharing = state.screenSharing;
      if (typeof state.handRaised === 'boolean') entry.handRaised = state.handRaised;

      io.to(`room:${meetingId}`).emit('presence:updated', {
        socketId: socket.id,
        participantId: entry.participantId,
        audioEnabled: entry.audioEnabled,
        videoEnabled: entry.videoEnabled,
        screenSharing: entry.screenSharing,
        handRaised: entry.handRaised,
      });
    });

    socket.on('speaker:active', (data: { speaking: boolean; level: number }) => {
      socket.to(`room:${meetingId}`).emit('speaker:updated', {
        socketId: socket.id,
        participantId: session.participantId,
        speaking: Boolean(data?.speaking),
        level: Number(data?.level || 0),
      });
    });

    // Built-in WebRTC Mesh Signaling (used when external LiveKit SFU is not attached)
    socket.on('rtc:offer', (data: { targetSocketId: string; sdp: unknown }) => {
      io.to(data.targetSocketId).emit('rtc:offer', {
        fromSocketId: socket.id,
        participantId: session.participantId,
        displayName: session.displayName,
        sdp: data.sdp,
      });
    });

    socket.on('rtc:answer', (data: { targetSocketId: string; sdp: unknown }) => {
      io.to(data.targetSocketId).emit('rtc:answer', {
        fromSocketId: socket.id,
        participantId: session.participantId,
        sdp: data.sdp,
      });
    });

    socket.on('rtc:ice-candidate', (data: { targetSocketId: string; candidate: unknown }) => {
      io.to(data.targetSocketId).emit('rtc:ice-candidate', {
        fromSocketId: socket.id,
        candidate: data.candidate,
      });
    });

    socket.on('disconnect', () => {
      const room = roomPresence.get(meetingId);
      if (room?.has(socket.id)) {
        const removed = room.get(socket.id)!;
        room.delete(socket.id);
        if (room.size === 0) {
          roomPresence.delete(meetingId);
        }
        io.to(`room:${meetingId}`).emit('presence:left', {
          socketId: socket.id,
          participantId: removed.participantId,
        });
      }
    });
  });

  return io;
}

function registerAdmittedPresence(
  io: SocketIOServer,
  socket: Socket,
  session: ParticipantSessionPayload,
): void {
  const meetingId = session.meetingId;
  socket.join(`room:${meetingId}`);
  if (session.role === 'HOST') {
    socket.join(`host:${meetingId}`);
  }

  let room = roomPresence.get(meetingId);
  if (!room) {
    room = new Map();
    roomPresence.set(meetingId, room);
  }

  const entry: SocketPresence = {
    socketId: socket.id,
    participantId: session.participantId,
    identityKey: session.identityKey,
    displayName: session.displayName,
    role: session.role,
    audioEnabled: true,
    videoEnabled: true,
    screenSharing: false,
    handRaised: false,
  };
  room.set(socket.id, entry);

  // Send existing peers to newly joined socket
  const peers = Array.from(room.values()).filter((p) => p.socketId !== socket.id);
  socket.emit('presence:snapshot', { peers });

  // Notify existing peers about new arrival
  socket.to(`room:${meetingId}`).emit('presence:joined', entry);
}

export function broadcastToMeeting(meetingId: string, event: string, payload: unknown): void {
  ioInstance?.to(`room:${meetingId}`).emit(event, payload);
}

export function notifyWaitingParticipant(participantId: string, event: string, payload: unknown): void {
  ioInstance?.to(`participant:${participantId}`).emit(event, payload);
}

export function disconnectParticipantSockets(meetingId: string, participantId: string): void {
  const room = roomPresence.get(meetingId);
  if (!room || !ioInstance) return;
  for (const [socketId, presence] of room.entries()) {
    if (presence.participantId === participantId) {
      const sock = ioInstance.sockets.sockets.get(socketId);
      sock?.emit('participant:removed', { meetingId, participantId });
      sock?.disconnect(true);
      room.delete(socketId);
    }
  }
}
