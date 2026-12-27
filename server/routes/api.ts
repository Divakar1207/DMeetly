import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { db, RECORDINGS_DIR } from '../db.ts';
import {
  getLiveKitConfig,
  mintLiveKitParticipantToken,
  muteLiveKitParticipant,
  removeLiveKitParticipant,
  startLiveKitCompositeEgress,
  stopLiveKitEgress,
  verifyAndDecodeLiveKitWebhook,
} from '../livekit.ts';
import {
  broadcastToMeeting,
  disconnectParticipantSockets,
  notifyWaitingParticipant,
} from '../realtime.ts';
import {
  type AccessTokenPayload,
  type ParticipantSessionPayload,
  generateMeetingCode,
  generateOpaqueToken,
  hashPassword,
  sha256Hex,
  signAccessToken,
  signParticipantSessionToken,
  signRecordingDownloadToken,
  signRefreshJwt,
  verifyAccessToken,
  verifyParticipantSessionToken,
  verifyPassword,
  verifyRecordingDownloadToken,
  verifyRefreshJwt,
} from '../security.ts';
import type { MeetingRecord, RecordingRecord, UserRecord, UserRole } from '../types.ts';

interface AuthedRequest extends Request {
  user?: AccessTokenPayload;
  participantSession?: ParticipantSessionPayload;
}

const authRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { trustProxy: false },
  message: { error: 'Too many authentication attempts. Please wait a minute.' },
});

const apiRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 240,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { trustProxy: false },
});

function sanitizeUser(user: UserRecord) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    jobTitle: user.jobTitle,
    avatarUrl: user.avatarUrl,
    role: user.role,
    status: user.status,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
  };
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  try {
    const token = header.slice('Bearer '.length).trim();
    req.user = verifyAccessToken(token);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired access token.' });
  }
}

function optionalAuth(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) {
    try {
      req.user = verifyAccessToken(header.slice('Bearer '.length).trim());
    } catch {
      // Ignore invalid optional token; treated as unauthenticated guest
    }
  }
  const participantHeader = req.headers['x-participant-token'];
  if (typeof participantHeader === 'string' && participantHeader.trim()) {
    try {
      req.participantSession = verifyParticipantSessionToken(participantHeader.trim());
    } catch {
      // Ignore invalid optional participant token
    }
  }
  next();
}

function requireRoles(...roles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user || !roles.includes(req.user.role)) {
      res.status(403).json({ error: 'Insufficient permissions.' });
      return;
    }
    next();
  };
}

function findMeetingByIdOrCode(meetings: MeetingRecord[], idOrCode: string): MeetingRecord | undefined {
  const normalized = idOrCode.trim().toUpperCase();
  return meetings.find((m) => m.id === idOrCode || m.meetingCode.toUpperCase() === normalized);
}

export function createApiRouter(): express.Router {
  const router = express.Router();
  router.use(apiRateLimiter);

  // =========================================================================
  // System Capabilities (non-sensitive infrastructure status)
  // =========================================================================
  router.get('/system/capabilities', (_req, res) => {
    const livekit = getLiveKitConfig();
    res.json({
      mediaTransport: livekit.configured ? 'livekit-sfu' : 'webrtc-p2p-mesh',
      livekitConfigured: livekit.configured,
      maxParticipantsPerMeeting: 10,
      recordingStorage: process.env.MINIO_ENDPOINT ? 'minio-s3-configured' : 'private-local-vault',
    });
  });

  // =========================================================================
  // Auth Module
  // =========================================================================
  const registerSchema = z.object({
    email: z.string().email().max(255),
    password: z.string().min(8).max(128),
    fullName: z.string().min(2).max(120),
    jobTitle: z.string().max(120).optional(),
  });

  router.post('/auth/register', authRateLimiter, async (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
      return;
    }

    try {
      const result = await db.transaction((state) => {
        const emailLower = parsed.data.email.trim().toLowerCase();
        if (state.users.some((u) => u.email.toLowerCase() === emailLower)) {
          throw new Error('EMAIL_EXISTS');
        }

        const now = new Date().toISOString();
        const isFirstUser = state.users.length === 0;
        const user: UserRecord = {
          id: uuidv4(),
          email: emailLower,
          passwordHash: hashPassword(parsed.data.password),
          fullName: parsed.data.fullName.trim(),
          jobTitle: parsed.data.jobTitle?.trim() || null,
          avatarUrl: null,
          role: isFirstUser ? 'ADMIN' : 'HOST',
          status: 'ACTIVE',
          resetTokenHash: null,
          resetTokenExpiresAt: null,
          lastLoginAt: now,
          createdAt: now,
          updatedAt: now,
        };
        state.users.push(user);

        const tokenId = uuidv4();
        const familyId = uuidv4();
        const refreshTokenJwt = signRefreshJwt(tokenId, user.id, familyId);
        const days = Number(process.env.JWT_REFRESH_TTL_DAYS || 30);
        state.refreshTokens.push({
          id: tokenId,
          userId: user.id,
          tokenHash: sha256Hex(refreshTokenJwt),
          familyId,
          expiresAt: new Date(Date.now() + days * 86400 * 1000).toISOString(),
          revokedAt: null,
          replacedById: null,
          userAgent: req.headers['user-agent']?.slice(0, 250) || null,
          ipAddress: req.ip || null,
          createdAt: now,
        });

        state.meetingEvents.push({
          id: uuidv4(),
          meetingId: null,
          actorUserId: user.id,
          eventType: 'USER_REGISTERED',
          externalEventId: null,
          payload: { role: user.role },
          ipAddress: req.ip || null,
          createdAt: now,
        });

        const accessToken = signAccessToken({
          sub: user.id,
          email: user.email,
          role: user.role,
          fullName: user.fullName,
        });

        return { user: sanitizeUser(user), accessToken, refreshToken: refreshTokenJwt };
      });

      res.status(201).json(result);
    } catch (err) {
      if (err instanceof Error && err.message === 'EMAIL_EXISTS') {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }
      res.status(500).json({ error: 'Unable to register account.' });
    }
  });

  const loginSchema = z.object({
    email: z.string().email(),
    password: z.string().min(1),
  });

  router.post('/auth/login', authRateLimiter, async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid email and password are required.' });
      return;
    }

    try {
      const result = await db.transaction((state) => {
        const emailLower = parsed.data.email.trim().toLowerCase();
        const user = state.users.find((u) => u.email.toLowerCase() === emailLower);
        if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
          throw new Error('INVALID_CREDENTIALS');
        }
        if (user.status !== 'ACTIVE') {
          throw new Error('ACCOUNT_SUSPENDED');
        }

        const now = new Date().toISOString();
        user.lastLoginAt = now;
        user.updatedAt = now;

        const tokenId = uuidv4();
        const familyId = uuidv4();
        const refreshTokenJwt = signRefreshJwt(tokenId, user.id, familyId);
        const days = Number(process.env.JWT_REFRESH_TTL_DAYS || 30);
        state.refreshTokens.push({
          id: tokenId,
          userId: user.id,
          tokenHash: sha256Hex(refreshTokenJwt),
          familyId,
          expiresAt: new Date(Date.now() + days * 86400 * 1000).toISOString(),
          revokedAt: null,
          replacedById: null,
          userAgent: req.headers['user-agent']?.slice(0, 250) || null,
          ipAddress: req.ip || null,
          createdAt: now,
        });

        state.meetingEvents.push({
          id: uuidv4(),
          meetingId: null,
          actorUserId: user.id,
          eventType: 'USER_LOGIN',
          externalEventId: null,
          payload: {},
          ipAddress: req.ip || null,
          createdAt: now,
        });

        const accessToken = signAccessToken({
          sub: user.id,
          email: user.email,
          role: user.role,
          fullName: user.fullName,
        });

        return { user: sanitizeUser(user), accessToken, refreshToken: refreshTokenJwt };
      });

      res.json(result);
    } catch (err) {
      if (err instanceof Error && err.message === 'INVALID_CREDENTIALS') {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }
      if (err instanceof Error && err.message === 'ACCOUNT_SUSPENDED') {
        res.status(403).json({ error: 'This account is suspended. Contact an administrator.' });
        return;
      }
      res.status(500).json({ error: 'Login failed.' });
    }
  });

  router.post('/auth/refresh', async (req, res) => {
    const refreshToken = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : '';
    if (!refreshToken) {
      res.status(400).json({ error: 'Refresh token is required.' });
      return;
    }

    try {
      const decoded = verifyRefreshJwt(refreshToken);
      const result = await db.transaction((state) => {
        const tokenHash = sha256Hex(refreshToken);
        const stored = state.refreshTokens.find((t) => t.tokenHash === tokenHash);
        const now = new Date().toISOString();

        // Reuse detection: revoke entire token family if a rotated/revoked token is replayed
        if (!stored || stored.revokedAt) {
          for (const t of state.refreshTokens) {
            if (t.familyId === decoded.fid && !t.revokedAt) {
              t.revokedAt = now;
            }
          }
          throw new Error('REFRESH_REUSE_OR_REVOKED');
        }

        if (new Date(stored.expiresAt).getTime() <= Date.now()) {
          throw new Error('REFRESH_EXPIRED');
        }

        const user = state.users.find((u) => u.id === stored.userId);
        if (!user || user.status !== 'ACTIVE') {
          throw new Error('USER_INACTIVE');
        }

        const newTokenId = uuidv4();
        const newRefreshJwt = signRefreshJwt(newTokenId, user.id, stored.familyId);
        stored.revokedAt = now;
        stored.replacedById = newTokenId;

        const days = Number(process.env.JWT_REFRESH_TTL_DAYS || 30);
        state.refreshTokens.push({
          id: newTokenId,
          userId: user.id,
          tokenHash: sha256Hex(newRefreshJwt),
          familyId: stored.familyId,
          expiresAt: new Date(Date.now() + days * 86400 * 1000).toISOString(),
          revokedAt: null,
          replacedById: null,
          userAgent: req.headers['user-agent']?.slice(0, 250) || null,
          ipAddress: req.ip || null,
          createdAt: now,
        });

        const accessToken = signAccessToken({
          sub: user.id,
          email: user.email,
          role: user.role,
          fullName: user.fullName,
        });

        return { user: sanitizeUser(user), accessToken, refreshToken: newRefreshJwt };
      });

      res.json(result);
    } catch {
      res.status(401).json({ error: 'Refresh token invalid or revoked. Please sign in again.' });
    }
  });

  router.post('/auth/logout', async (req, res) => {
    const refreshToken = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : '';
    if (refreshToken) {
      await db.transaction((state) => {
        const hash = sha256Hex(refreshToken);
        const token = state.refreshTokens.find((t) => t.tokenHash === hash);
        if (token && !token.revokedAt) {
          const now = new Date().toISOString();
          token.revokedAt = now;
          state.meetingEvents.push({
            id: uuidv4(),
            meetingId: null,
            actorUserId: token.userId,
            eventType: 'USER_LOGOUT',
            externalEventId: null,
            payload: {},
            ipAddress: req.ip || null,
            createdAt: now,
          });
        }
      });
    }
    res.json({ ok: true });
  });

  router.post('/auth/password-reset/request', authRateLimiter, async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!email) {
      res.status(400).json({ error: 'Email is required.' });
      return;
    }

    const resetToken = await db.transaction((state) => {
      const user = state.users.find((u) => u.email.toLowerCase() === email);
      if (!user) return null;
      const rawToken = generateOpaqueToken(24);
      user.resetTokenHash = sha256Hex(rawToken);
      user.resetTokenExpiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      user.updatedAt = new Date().toISOString();
      state.meetingEvents.push({
        id: uuidv4(),
        meetingId: null,
        actorUserId: user.id,
        eventType: 'PASSWORD_RESET_REQUESTED',
        externalEventId: null,
        payload: {},
        ipAddress: req.ip || null,
        createdAt: new Date().toISOString(),
      });
      return rawToken;
    });

    res.json({
      ok: true,
      message: 'If an account matches that email, password reset instructions have been issued by your workspace administrator.',
    });
  });

  router.post('/auth/password-reset/confirm', authRateLimiter, async (req, res) => {
    const schema = z.object({
      token: z.string().min(16),
      newPassword: z.string().min(8).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid reset token and new password (min 8 chars) are required.' });
      return;
    }

    try {
      await db.transaction((state) => {
        const hash = sha256Hex(parsed.data.token.trim());
        const user = state.users.find(
          (u) =>
            u.resetTokenHash === hash &&
            u.resetTokenExpiresAt &&
            new Date(u.resetTokenExpiresAt).getTime() > Date.now(),
        );
        if (!user) {
          throw new Error('INVALID_RESET_TOKEN');
        }
        const now = new Date().toISOString();
        user.passwordHash = hashPassword(parsed.data.newPassword);
        user.resetTokenHash = null;
        user.resetTokenExpiresAt = null;
        user.updatedAt = now;
        for (const rt of state.refreshTokens) {
          if (rt.userId === user.id && !rt.revokedAt) {
            rt.revokedAt = now;
          }
        }
      });
      res.json({ ok: true });
    } catch {
      res.status(400).json({ error: 'Reset token is invalid or expired.' });
    }
  });

  // =========================================================================
  // Users Module
  // =========================================================================
  router.get('/users/me', requireAuth, async (req: AuthedRequest, res) => {
    const user = await db.read((state) => state.users.find((u) => u.id === req.user!.sub));
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    res.json({ user: sanitizeUser(user) });
  });

  router.patch('/users/me', requireAuth, async (req: AuthedRequest, res) => {
    const schema = z.object({
      fullName: z.string().min(2).max(120).optional(),
      jobTitle: z.string().max(120).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid profile fields.' });
      return;
    }

    const updated = await db.transaction((state) => {
      const user = state.users.find((u) => u.id === req.user!.sub);
      if (!user) return null;
      if (parsed.data.fullName !== undefined) user.fullName = parsed.data.fullName.trim();
      if (parsed.data.jobTitle !== undefined) user.jobTitle = parsed.data.jobTitle ? parsed.data.jobTitle.trim() : null;
      user.updatedAt = new Date().toISOString();
      return sanitizeUser(user);
    });

    if (!updated) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    res.json({ user: updated });
  });

  router.post('/users/me/password', requireAuth, async (req: AuthedRequest, res) => {
    const schema = z.object({
      currentPassword: z.string().min(1),
      newPassword: z.string().min(8).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Current password and a new password (min 8 chars) are required.' });
      return;
    }

    try {
      await db.transaction((state) => {
        const user = state.users.find((u) => u.id === req.user!.sub);
        if (!user) throw new Error('NOT_FOUND');
        if (!verifyPassword(parsed.data.currentPassword, user.passwordHash)) {
          throw new Error('INVALID_CURRENT_PASSWORD');
        }
        user.passwordHash = hashPassword(parsed.data.newPassword);
        user.updatedAt = new Date().toISOString();
      });
      res.json({ ok: true });
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'INVALID_CURRENT_PASSWORD') {
        res.status(400).json({ error: 'Current password is incorrect.' });
        return;
      }
      res.status(404).json({ error: 'User not found.' });
    }
  });

  // =========================================================================
  // Meetings Module
  // =========================================================================
  const createMeetingSchema = z.object({
    title: z.string().min(2).max(200),
    description: z.string().max(1500).optional(),
    instant: z.boolean().optional(),
    scheduledStartAt: z.string().datetime().optional().nullable(),
    scheduledEndAt: z.string().datetime().optional().nullable(),
    maxParticipants: z.number().int().min(2).max(10).optional(),
    allowGuests: z.boolean().optional(),
    waitingRoomEnabled: z.boolean().optional(),
  });

  router.post('/meetings', requireAuth, async (req: AuthedRequest, res) => {
    const parsed = createMeetingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid meeting details.', details: parsed.error.flatten() });
      return;
    }

    const meeting = await db.transaction((state) => {
      const now = new Date().toISOString();
      let code = generateMeetingCode();
      while (state.meetings.some((m) => m.meetingCode === code)) {
        code = generateMeetingCode();
      }
      const id = uuidv4();
      const isInstant = parsed.data.instant ?? !parsed.data.scheduledStartAt;
      const record: MeetingRecord = {
        id,
        meetingCode: code,
        roomName: `mrd_${id.replace(/-/g, '').slice(0, 16)}`,
        title: parsed.data.title.trim(),
        description: parsed.data.description?.trim() || null,
        hostId: req.user!.sub,
        status: isInstant ? 'ACTIVE' : 'SCHEDULED',
        maxParticipants: Math.min(10, Math.max(2, parsed.data.maxParticipants ?? 10)),
        allowGuests: parsed.data.allowGuests ?? true,
        waitingRoomEnabled: parsed.data.waitingRoomEnabled ?? false,
        isRecordingActive: false,
        scheduledStartAt: parsed.data.scheduledStartAt || null,
        scheduledEndAt: parsed.data.scheduledEndAt || null,
        startedAt: isInstant ? now : null,
        endedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      state.meetings.push(record);
      state.meetingEvents.push({
        id: uuidv4(),
        meetingId: record.id,
        actorUserId: req.user!.sub,
        eventType: 'MEETING_CREATED',
        externalEventId: null,
        payload: { title: record.title, meetingCode: record.meetingCode, maxParticipants: record.maxParticipants },
        ipAddress: req.ip || null,
        createdAt: now,
      });
      return record;
    });

    res.status(201).json({ meeting });
  });

  router.get('/meetings', requireAuth, async (req: AuthedRequest, res) => {
    const userId = req.user!.sub;
    const isAdmin = req.user!.role === 'ADMIN';

    const list = await db.read((state) => {
      const visible = state.meetings.filter((m) => {
        if (isAdmin) return true;
        if (m.hostId === userId) return true;
        return state.meetingParticipants.some((p) => p.meetingId === m.id && p.userId === userId);
      });

      return visible
        .map((m) => {
          const host = state.users.find((u) => u.id === m.hostId);
          const participants = state.meetingParticipants.filter((p) => p.meetingId === m.id);
          const activeCount = participants.filter((p) => p.admissionStatus === 'ADMITTED').length;
          const recordingCount = state.recordings.filter((r) => r.meetingId === m.id && r.status !== 'DELETED').length;
          return {
            ...m,
            hostName: host?.fullName || 'Unknown Host',
            activeParticipantCount: activeCount,
            totalParticipantCount: participants.length,
            recordingCount,
          };
        })
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    });

    res.json({ meetings: list });
  });

  router.get('/meetings/:id', optionalAuth, async (req: AuthedRequest, res) => {
    const data = await db.read((state) => {
      const meeting = findMeetingByIdOrCode(state.meetings, String(req.params.id));
      if (!meeting) return null;
      const host = state.users.find((u) => u.id === meeting.hostId);
      const participants = state.meetingParticipants.filter((p) => p.meetingId === meeting.id);
      const activeCount = participants.filter((p) => p.admissionStatus === 'ADMITTED').length;
      const waitingCount = participants.filter((p) => p.admissionStatus === 'WAITING').length;
      return {
        meeting: {
          id: meeting.id,
          meetingCode: meeting.meetingCode,
          title: meeting.title,
          description: meeting.description,
          hostId: meeting.hostId,
          hostName: host?.fullName || 'Meeting Host',
          status: meeting.status,
          maxParticipants: meeting.maxParticipants,
          allowGuests: meeting.allowGuests,
          waitingRoomEnabled: meeting.waitingRoomEnabled,
          isRecordingActive: meeting.isRecordingActive,
          scheduledStartAt: meeting.scheduledStartAt,
          startedAt: meeting.startedAt,
          endedAt: meeting.endedAt,
          activeParticipantCount: activeCount,
          waitingParticipantCount: waitingCount,
        },
      };
    });

    if (!data) {
      res.status(404).json({ error: 'Meeting not found.' });
      return;
    }
    res.json(data);
  });

  // =========================================================================
  // Atomic 10-Participant Admission & LiveKit Token Issuance
  // =========================================================================
  const joinSchema = z.object({
    guestName: z.string().min(2).max(120).optional(),
    clientSessionId: z.string().max(120).optional(),
  });

  router.post('/meetings/:id/join', optionalAuth, async (req: AuthedRequest, res) => {
    const parsed = joinSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid join request payload.' });
      return;
    }

    try {
      const outcome = await db.transaction(async (state) => {
        const meeting = findMeetingByIdOrCode(state.meetings, String(req.params.id));
        if (!meeting) throw new Error('NOT_FOUND');
        if (meeting.status === 'ENDED' || meeting.status === 'CANCELLED') {
          throw new Error('MEETING_CLOSED');
        }

        const authUser = req.user ? state.users.find((u) => u.id === req.user!.sub) : null;
        if (!authUser && !meeting.allowGuests) {
          throw new Error('GUESTS_DISABLED');
        }
        if (!authUser && !parsed.data.guestName?.trim()) {
          throw new Error('GUEST_NAME_REQUIRED');
        }

        const isHost = Boolean(authUser && (authUser.id === meeting.hostId || authUser.role === 'ADMIN'));
        const identityKey = authUser
          ? `user:${authUser.id}`
          : `guest:${parsed.data.clientSessionId || uuidv4()}`;
        const displayName = authUser ? authUser.fullName : parsed.data.guestName!.trim();

        const now = new Date().toISOString();
        let participant = state.meetingParticipants.find(
          (p) => p.meetingId === meeting.id && p.identityKey === identityKey,
        );

        if (participant?.admissionStatus === 'REMOVED' || participant?.admissionStatus === 'REJECTED') {
          throw new Error('PARTICIPANT_BLOCKED');
        }

        const activeAdmittedCount = state.meetingParticipants.filter(
          (p) =>
            p.meetingId === meeting.id &&
            p.admissionStatus === 'ADMITTED' &&
            p.id !== participant?.id,
        ).length;

        if (activeAdmittedCount >= meeting.maxParticipants) {
          throw new Error('MEETING_FULL');
        }

        const shouldWait = Boolean(meeting.waitingRoomEnabled && !isHost && participant?.admissionStatus !== 'ADMITTED');
        const nextStatus = shouldWait ? 'WAITING' : 'ADMITTED';

        if (!participant) {
          participant = {
            id: uuidv4(),
            meetingId: meeting.id,
            userId: authUser?.id || null,
            guestName: authUser ? null : displayName,
            identityKey,
            displayName,
            role: isHost ? 'HOST' : authUser ? 'PARTICIPANT' : 'GUEST',
            admissionStatus: nextStatus,
            isMutedByHost: false,
            joinedAt: nextStatus === 'ADMITTED' ? now : null,
            leftAt: null,
            createdAt: now,
            updatedAt: now,
          };
          state.meetingParticipants.push(participant);
        } else {
          participant.displayName = displayName;
          participant.admissionStatus = nextStatus;
          participant.leftAt = null;
          participant.joinedAt = participant.joinedAt || (nextStatus === 'ADMITTED' ? now : null);
          participant.updatedAt = now;
        }

        if (nextStatus === 'ADMITTED' && meeting.status === 'SCHEDULED') {
          meeting.status = 'ACTIVE';
          meeting.startedAt = meeting.startedAt || now;
          meeting.updatedAt = now;
        }

        state.meetingEvents.push({
          id: uuidv4(),
          meetingId: meeting.id,
          actorUserId: authUser?.id || null,
          eventType: nextStatus === 'WAITING' ? 'PARTICIPANT_WAITING' : 'PARTICIPANT_JOINED',
          externalEventId: null,
          payload: { participantId: participant.id, displayName, role: participant.role },
          ipAddress: req.ip || null,
          createdAt: now,
        });

        return { meeting, participant, isHost };
      });

      const participantSessionToken = signParticipantSessionToken({
        participantId: outcome.participant.id,
        meetingId: outcome.meeting.id,
        userId: outcome.participant.userId,
        identityKey: outcome.participant.identityKey,
        displayName: outcome.participant.displayName,
        role: outcome.participant.role,
      });

      const livekitConfig = getLiveKitConfig();
      let livekitToken: string | null = null;
      if (outcome.participant.admissionStatus === 'ADMITTED' && livekitConfig.configured) {
        livekitToken = await mintLiveKitParticipantToken({
          roomName: outcome.meeting.roomName,
          identity: outcome.participant.identityKey,
          name: outcome.participant.displayName,
          isHost: outcome.isHost,
        });
      }

      const iceServers = [
        { urls: 'stun:stun.l.google.com:19302' },
        ...(process.env.TURN_URL && !process.env.TURN_URL.includes('<YOUR_')
          ? [{ urls: process.env.TURN_URL }]
          : []),
      ];

      res.json({
        meeting: outcome.meeting,
        participant: outcome.participant,
        participantSessionToken,
        media: {
          mode: livekitConfig.configured ? 'livekit-sfu' : 'webrtc-p2p-mesh',
          livekitUrl: livekitConfig.publicUrl,
          livekitToken,
          iceServers,
        },
      });
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'NOT_FOUND') {
        res.status(404).json({ error: 'Meeting not found.' });
        return;
      }
      if (code === 'MEETING_CLOSED') {
        res.status(410).json({ error: 'This meeting has already ended or been cancelled.' });
        return;
      }
      if (code === 'GUESTS_DISABLED') {
        res.status(401).json({ error: 'Sign in required. Guest access is disabled for this meeting.' });
        return;
      }
      if (code === 'GUEST_NAME_REQUIRED') {
        res.status(400).json({ error: 'Display name is required to join as a guest.' });
        return;
      }
      if (code === 'PARTICIPANT_BLOCKED') {
        res.status(403).json({ error: 'You are not permitted to rejoin this meeting.' });
        return;
      }
      if (code === 'MEETING_FULL') {
        res.status(409).json({ error: 'Meeting capacity reached (maximum 10 active participants).' });
        return;
      }
      res.status(500).json({ error: 'Unable to join meeting.' });
    }
  });

  router.post('/meetings/:id/leave', optionalAuth, async (req: AuthedRequest, res) => {
    const meeting = await db.read((state) => findMeetingByIdOrCode(state.meetings, String(req.params.id)));
    if (!meeting) {
      res.status(404).json({ error: 'Meeting not found.' });
      return;
    }

    const participantId = req.participantSession?.participantId || req.body?.participantId;
    await db.transaction((state) => {
      const p = state.meetingParticipants.find(
        (row) =>
          row.meetingId === meeting.id &&
          ((participantId && row.id === participantId) || (req.user && row.userId === req.user.sub)),
      );
      if (p && (p.admissionStatus === 'ADMITTED' || p.admissionStatus === 'WAITING')) {
        p.admissionStatus = 'LEFT';
        p.leftAt = new Date().toISOString();
        p.updatedAt = p.leftAt;
        state.meetingEvents.push({
          id: uuidv4(),
          meetingId: meeting.id,
          actorUserId: req.user?.sub || null,
          eventType: 'PARTICIPANT_LEFT',
          externalEventId: null,
          payload: { participantId: p.id, displayName: p.displayName },
          ipAddress: req.ip || null,
          createdAt: p.leftAt,
        });
      }
    });

    res.json({ ok: true });
  });

  router.post('/meetings/:id/end', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const ended = await db.transaction((state) => {
        const meeting = findMeetingByIdOrCode(state.meetings, String(req.params.id));
        if (!meeting) throw new Error('NOT_FOUND');
        if (meeting.hostId !== req.user!.sub && req.user!.role !== 'ADMIN') {
          throw new Error('FORBIDDEN');
        }

        const now = new Date().toISOString();
        meeting.status = 'ENDED';
        meeting.isRecordingActive = false;
        meeting.endedAt = now;
        meeting.updatedAt = now;

        for (const p of state.meetingParticipants) {
          if (p.meetingId === meeting.id && (p.admissionStatus === 'ADMITTED' || p.admissionStatus === 'WAITING')) {
            p.admissionStatus = 'LEFT';
            p.leftAt = now;
            p.updatedAt = now;
          }
        }

        for (const rec of state.recordings) {
          if (rec.meetingId === meeting.id && (rec.status === 'STARTING' || rec.status === 'RECORDING')) {
            rec.status = 'COMPLETED';
            rec.endedAt = now;
            rec.updatedAt = now;
          }
        }

        state.meetingEvents.push({
          id: uuidv4(),
          meetingId: meeting.id,
          actorUserId: req.user!.sub,
          eventType: 'MEETING_ENDED',
          externalEventId: null,
          payload: {},
          ipAddress: req.ip || null,
          createdAt: now,
        });

        return meeting;
      });

      broadcastToMeeting(ended.id, 'meeting:ended', {
        meetingId: ended.id,
        endedAt: ended.endedAt,
      });

      res.json({ meeting: ended });
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'NOT_FOUND') {
        res.status(404).json({ error: 'Meeting not found.' });
        return;
      }
      if (code === 'FORBIDDEN') {
        res.status(403).json({ error: 'Only the meeting host or an administrator can end this meeting.' });
        return;
      }
      res.status(500).json({ error: 'Failed to end meeting.' });
    }
  });

  // =========================================================================
  // Waiting Room & Host Moderation Controls
  // =========================================================================
  router.post('/meetings/:id/admit/:participantId', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const admitted = await db.transaction((state) => {
        const meeting = findMeetingByIdOrCode(state.meetings, String(req.params.id));
        if (!meeting) throw new Error('NOT_FOUND');
        if (meeting.hostId !== req.user!.sub && req.user!.role !== 'ADMIN') throw new Error('FORBIDDEN');

        const activeCount = state.meetingParticipants.filter(
          (p) => p.meetingId === meeting.id && p.admissionStatus === 'ADMITTED',
        ).length;
        if (activeCount >= meeting.maxParticipants) throw new Error('MEETING_FULL');

        const target = state.meetingParticipants.find(
          (p) => p.id === req.params.participantId && p.meetingId === meeting.id,
        );
        if (!target) throw new Error('PARTICIPANT_NOT_FOUND');

        const now = new Date().toISOString();
        target.admissionStatus = 'ADMITTED';
        target.joinedAt = target.joinedAt || now;
        target.updatedAt = now;
        if (meeting.status === 'SCHEDULED') {
          meeting.status = 'ACTIVE';
          meeting.startedAt = meeting.startedAt || now;
          meeting.updatedAt = now;
        }

        state.meetingEvents.push({
          id: uuidv4(),
          meetingId: meeting.id,
          actorUserId: req.user!.sub,
          eventType: 'PARTICIPANT_ADMITTED',
          externalEventId: null,
          payload: { participantId: target.id, displayName: target.displayName },
          ipAddress: req.ip || null,
          createdAt: now,
        });

        return { meeting, participant: target };
      });

      const livekitConfig = getLiveKitConfig();
      const livekitToken = livekitConfig.configured
        ? await mintLiveKitParticipantToken({
            roomName: admitted.meeting.roomName,
            identity: admitted.participant.identityKey,
            name: admitted.participant.displayName,
            isHost: false,
          })
        : null;

      notifyWaitingParticipant(admitted.participant.id, 'participant:admitted', {
        participant: admitted.participant,
        livekitToken,
      });
      broadcastToMeeting(admitted.meeting.id, 'participants:changed', {});

      res.json({ participant: admitted.participant });
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'FORBIDDEN') res.status(403).json({ error: 'Host authorization required.' });
      else if (code === 'MEETING_FULL') res.status(409).json({ error: 'Meeting is at 10-participant capacity.' });
      else res.status(404).json({ error: 'Meeting or participant not found.' });
    }
  });

  router.post('/meetings/:id/reject/:participantId', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const result = await db.transaction((state) => {
        const meeting = findMeetingByIdOrCode(state.meetings, String(req.params.id));
        if (!meeting) throw new Error('NOT_FOUND');
        if (meeting.hostId !== req.user!.sub && req.user!.role !== 'ADMIN') throw new Error('FORBIDDEN');

        const target = state.meetingParticipants.find(
          (p) => p.id === req.params.participantId && p.meetingId === meeting.id,
        );
        if (!target) throw new Error('PARTICIPANT_NOT_FOUND');

        target.admissionStatus = 'REJECTED';
        target.updatedAt = new Date().toISOString();
        return { meeting, participant: target };
      });

      notifyWaitingParticipant(result.participant.id, 'participant:rejected', {
        participantId: result.participant.id,
      });
      broadcastToMeeting(result.meeting.id, 'participants:changed', {});
      res.json({ participant: result.participant });
    } catch (err) {
      res.status(err instanceof Error && err.message === 'FORBIDDEN' ? 403 : 404).json({
        error: 'Unable to reject participant.',
      });
    }
  });

  router.post('/meetings/:id/participants/:participantId/mute', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const result = await db.transaction((state) => {
        const meeting = findMeetingByIdOrCode(state.meetings, String(req.params.id));
        if (!meeting) throw new Error('NOT_FOUND');
        if (meeting.hostId !== req.user!.sub && req.user!.role !== 'ADMIN') throw new Error('FORBIDDEN');

        const target = state.meetingParticipants.find(
          (p) => p.id === req.params.participantId && p.meetingId === meeting.id,
        );
        if (!target) throw new Error('PARTICIPANT_NOT_FOUND');

        target.isMutedByHost = true;
        target.updatedAt = new Date().toISOString();

        state.meetingEvents.push({
          id: uuidv4(),
          meetingId: meeting.id,
          actorUserId: req.user!.sub,
          eventType: 'PARTICIPANT_MUTED_BY_HOST',
          externalEventId: null,
          payload: { participantId: target.id, displayName: target.displayName },
          ipAddress: req.ip || null,
          createdAt: target.updatedAt,
        });

        return { meeting, target };
      });

      await muteLiveKitParticipant(result.meeting.roomName, result.target.identityKey, true);
      broadcastToMeeting(result.meeting.id, 'host:mute-participant', {
        participantId: result.target.id,
      });

      res.json({ participant: result.target });
    } catch (err) {
      res.status(err instanceof Error && err.message === 'FORBIDDEN' ? 403 : 404).json({
        error: 'Unable to mute participant.',
      });
    }
  });

  router.post('/meetings/:id/participants/:participantId/remove', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const result = await db.transaction((state) => {
        const meeting = findMeetingByIdOrCode(state.meetings, String(req.params.id));
        if (!meeting) throw new Error('NOT_FOUND');
        if (meeting.hostId !== req.user!.sub && req.user!.role !== 'ADMIN') throw new Error('FORBIDDEN');

        const target = state.meetingParticipants.find(
          (p) => p.id === req.params.participantId && p.meetingId === meeting.id,
        );
        if (!target) throw new Error('PARTICIPANT_NOT_FOUND');
        if (target.userId === meeting.hostId) throw new Error('CANNOT_REMOVE_HOST');

        const now = new Date().toISOString();
        target.admissionStatus = 'REMOVED';
        target.leftAt = now;
        target.updatedAt = now;

        state.meetingEvents.push({
          id: uuidv4(),
          meetingId: meeting.id,
          actorUserId: req.user!.sub,
          eventType: 'PARTICIPANT_REMOVED_BY_HOST',
          externalEventId: null,
          payload: { participantId: target.id, displayName: target.displayName },
          ipAddress: req.ip || null,
          createdAt: now,
        });

        return { meeting, target };
      });

      await removeLiveKitParticipant(result.meeting.roomName, result.target.identityKey);
      disconnectParticipantSockets(result.meeting.id, result.target.id);
      broadcastToMeeting(result.meeting.id, 'participants:changed', {});

      res.json({ ok: true });
    } catch (err) {
      res.status(err instanceof Error && err.message === 'FORBIDDEN' ? 403 : 400).json({
        error: 'Unable to remove participant.',
      });
    }
  });

  router.get('/meetings/:id/participants', optionalAuth, async (req: AuthedRequest, res) => {
    const result = await db.read((state) => {
      const meeting = findMeetingByIdOrCode(state.meetings, String(req.params.id));
      if (!meeting) return { status: 404 as const };

      const isAuthorizedUser =
        req.user &&
        (req.user.role === 'ADMIN' ||
          meeting.hostId === req.user.sub ||
          state.meetingParticipants.some(
            (p) => p.meetingId === meeting.id && p.userId === req.user!.sub && p.admissionStatus !== 'REMOVED',
          ));
      const isAuthorizedSession =
        req.participantSession &&
        req.participantSession.meetingId === meeting.id &&
        state.meetingParticipants.some(
          (p) =>
            p.id === req.participantSession!.participantId &&
            p.admissionStatus === 'ADMITTED',
        );

      if (!isAuthorizedUser && !isAuthorizedSession) {
        return { status: 403 as const };
      }

      const participants = state.meetingParticipants.filter((p) => p.meetingId === meeting.id);
      return { status: 200 as const, participants };
    });

    if (result.status !== 200) {
      res.status(result.status).json({ error: result.status === 404 ? 'Meeting not found.' : 'Unauthorized.' });
      return;
    }
    res.json({ participants: result.participants });
  });

  // =========================================================================
  // Messages History (authorized meeting members only)
  // =========================================================================
  router.get('/meetings/:id/messages', optionalAuth, async (req: AuthedRequest, res) => {
    const result = await db.read((state) => {
      const meeting = findMeetingByIdOrCode(state.meetings, String(req.params.id));
      if (!meeting) return { status: 404 as const };

      const isAuthorizedUser =
        req.user &&
        (req.user.role === 'ADMIN' ||
          meeting.hostId === req.user.sub ||
          state.meetingParticipants.some(
            (p) => p.meetingId === meeting.id && p.userId === req.user!.sub && p.admissionStatus === 'ADMITTED',
          ));
      const isAuthorizedSession =
        req.participantSession &&
        req.participantSession.meetingId === meeting.id &&
        state.meetingParticipants.some(
          (p) =>
            p.id === req.participantSession!.participantId &&
            p.admissionStatus === 'ADMITTED',
        );

      if (!isAuthorizedUser && !isAuthorizedSession) {
        return { status: 403 as const };
      }

      const messages = state.messages.filter((m) => m.meetingId === meeting.id);
      return { status: 200 as const, messages };
    });

    if (result.status !== 200) {
      res.status(result.status).json({ error: result.status === 404 ? 'Meeting not found.' : 'Unauthorized.' });
      return;
    }
    res.json({ messages: result.messages });
  });

  // =========================================================================
  // Recordings & Private Storage / Egress Module
  // =========================================================================
  router.post('/meetings/:id/recordings/start', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const prepared = await db.transaction((state) => {
        const meeting = findMeetingByIdOrCode(state.meetings, String(req.params.id));
        if (!meeting) throw new Error('NOT_FOUND');
        if (meeting.hostId !== req.user!.sub && req.user!.role !== 'ADMIN') throw new Error('FORBIDDEN');
        if (meeting.status !== 'ACTIVE') throw new Error('MEETING_NOT_ACTIVE');
        if (meeting.isRecordingActive) throw new Error('RECORDING_ALREADY_ACTIVE');

        const recordingId = uuidv4();
        const now = new Date().toISOString();
        const objectKey = `meetings/${meeting.id}/recordings/${recordingId}.webm`;
        const retentionDays = state.settings.recordingRetentionDays || 90;
        const retentionUntil = new Date(Date.now() + retentionDays * 86400 * 1000).toISOString();

        const rec: RecordingRecord = {
          id: recordingId,
          meetingId: meeting.id,
          startedById: req.user!.sub,
          egressId: null,
          status: 'RECORDING',
          objectKey,
          bucketName: process.env.MINIO_BUCKET || 'meridian-recordings',
          mimeType: getLiveKitConfig().configured ? 'video/mp4' : 'video/webm',
          fileSizeBytes: null,
          durationSeconds: null,
          retentionUntil,
          failureReason: null,
          startedAt: now,
          endedAt: null,
          createdAt: now,
          updatedAt: now,
        };

        meeting.isRecordingActive = true;
        meeting.updatedAt = now;
        state.recordings.push(rec);

        state.messages.push({
          id: uuidv4(),
          meetingId: meeting.id,
          senderParticipantId: null,
          senderUserId: req.user!.sub,
          senderName: 'System Notice',
          content: `Recording started by ${req.user!.fullName}. Participants are being recorded.`,
          messageType: 'SYSTEM',
          createdAt: now,
        });

        state.meetingEvents.push({
          id: uuidv4(),
          meetingId: meeting.id,
          actorUserId: req.user!.sub,
          eventType: 'RECORDING_STARTED',
          externalEventId: null,
          payload: { recordingId },
          ipAddress: req.ip || null,
          createdAt: now,
        });

        return { meeting, recording: rec };
      });

      const egress = await startLiveKitCompositeEgress({
        roomName: prepared.meeting.roomName,
        objectKey: prepared.recording.objectKey.replace('.webm', '.mp4'),
      });

      if (egress) {
        await db.transaction((state) => {
          const rec = state.recordings.find((r) => r.id === prepared.recording.id);
          if (rec) {
            rec.egressId = egress.egressId;
            rec.objectKey = rec.objectKey.replace('.webm', '.mp4');
            rec.mimeType = 'video/mp4';
          }
        });
      }

      broadcastToMeeting(prepared.meeting.id, 'recording:status', {
        isRecordingActive: true,
        recording: prepared.recording,
      });

      res.status(201).json({ recording: prepared.recording });
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'FORBIDDEN') res.status(403).json({ error: 'Only the host or admin can start recording.' });
      else if (code === 'RECORDING_ALREADY_ACTIVE') res.status(409).json({ error: 'Recording is already in progress.' });
      else if (code === 'MEETING_NOT_ACTIVE') res.status(400).json({ error: 'Meeting must be active to record.' });
      else res.status(404).json({ error: 'Meeting not found.' });
    }
  });

  router.post('/meetings/:id/recordings/stop', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const stopped = await db.transaction((state) => {
        const meeting = findMeetingByIdOrCode(state.meetings, String(req.params.id));
        if (!meeting) throw new Error('NOT_FOUND');
        if (meeting.hostId !== req.user!.sub && req.user!.role !== 'ADMIN') throw new Error('FORBIDDEN');

        const activeRec = state.recordings.find(
          (r) => r.meetingId === meeting.id && (r.status === 'RECORDING' || r.status === 'STARTING'),
        );
        if (!activeRec) throw new Error('NO_ACTIVE_RECORDING');

        const now = new Date().toISOString();
        const durationSeconds = Math.max(
          1,
          Math.round((Date.now() - new Date(activeRec.startedAt).getTime()) / 1000),
        );
        activeRec.status = activeRec.egressId ? 'PROCESSING' : 'PROCESSING';
        activeRec.endedAt = now;
        activeRec.durationSeconds = durationSeconds;
        activeRec.updatedAt = now;

        meeting.isRecordingActive = false;
        meeting.updatedAt = now;

        state.messages.push({
          id: uuidv4(),
          meetingId: meeting.id,
          senderParticipantId: null,
          senderUserId: req.user!.sub,
          senderName: 'System Notice',
          content: `Recording stopped by ${req.user!.fullName}.`,
          messageType: 'SYSTEM',
          createdAt: now,
        });

        state.meetingEvents.push({
          id: uuidv4(),
          meetingId: meeting.id,
          actorUserId: req.user!.sub,
          eventType: 'RECORDING_STOPPED',
          externalEventId: null,
          payload: { recordingId: activeRec.id, durationSeconds },
          ipAddress: req.ip || null,
          createdAt: now,
        });

        return { meeting, recording: activeRec };
      });

      if (stopped.recording.egressId) {
        await stopLiveKitEgress(stopped.recording.egressId);
      }

      broadcastToMeeting(stopped.meeting.id, 'recording:status', {
        isRecordingActive: false,
        recording: stopped.recording,
      });

      res.json({ recording: stopped.recording });
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'FORBIDDEN') res.status(403).json({ error: 'Only the host or admin can stop recording.' });
      else if (code === 'NO_ACTIVE_RECORDING') res.status(400).json({ error: 'No active recording in this meeting.' });
      else res.status(404).json({ error: 'Meeting not found.' });
    }
  });

  // Private composite media upload from Host MediaRecorder (sandbox fallback when LiveKit Egress container is absent)
  router.post(
    '/meetings/:id/recordings/:recordingId/upload',
    requireAuth,
    express.raw({ type: ['video/webm', 'video/mp4', 'application/octet-stream'], limit: '250mb' }),
    async (req: AuthedRequest, res) => {
      const bodyBuffer = Buffer.isBuffer(req.body) ? req.body : null;
      if (!bodyBuffer || bodyBuffer.length === 0) {
        res.status(400).json({ error: 'Empty recording payload.' });
        return;
      }

      try {
        const updated = await db.transaction((state) => {
          const meeting = findMeetingByIdOrCode(state.meetings, String(req.params.id));
          if (!meeting) throw new Error('NOT_FOUND');
          if (meeting.hostId !== req.user!.sub && req.user!.role !== 'ADMIN') throw new Error('FORBIDDEN');

          const rec = state.recordings.find(
            (r) => r.id === req.params.recordingId && r.meetingId === meeting.id,
          );
          if (!rec) throw new Error('RECORDING_NOT_FOUND');

          const safeFilename = `${rec.id}.webm`;
          const diskPath = path.join(RECORDINGS_DIR, safeFilename);
          fs.writeFileSync(diskPath, bodyBuffer);

          const now = new Date().toISOString();
          rec.status = 'COMPLETED';
          rec.fileSizeBytes = bodyBuffer.length;
          rec.mimeType = (req.headers['content-type'] || 'video/webm').split(';')[0];
          rec.endedAt = rec.endedAt || now;
          rec.durationSeconds =
            rec.durationSeconds ||
            Math.max(1, Math.round((Date.now() - new Date(rec.startedAt).getTime()) / 1000));
          rec.updatedAt = now;

          return rec;
        });

        res.json({ recording: updated });
      } catch (err) {
        res.status(err instanceof Error && err.message === 'FORBIDDEN' ? 403 : 400).json({
          error: 'Unable to store recording payload.',
        });
      }
    },
  );

  router.get('/meetings/:id/recordings', requireAuth, async (req: AuthedRequest, res) => {
    const result = await db.read((state) => {
      const meeting = findMeetingByIdOrCode(state.meetings, String(req.params.id));
      if (!meeting) return { status: 404 as const };
      const canAccess =
        req.user!.role === 'ADMIN' ||
        meeting.hostId === req.user!.sub ||
        state.meetingParticipants.some((p) => p.meetingId === meeting.id && p.userId === req.user!.sub);
      if (!canAccess) return { status: 403 as const };

      const recordings = state.recordings
        .filter((r) => r.meetingId === meeting.id && r.status !== 'DELETED')
        .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
      return { status: 200 as const, recordings };
    });

    if (result.status !== 200) {
      res.status(result.status).json({ error: 'Unauthorized or meeting not found.' });
      return;
    }
    res.json({ recordings: result.recordings });
  });

  router.get('/recordings', requireAuth, async (req: AuthedRequest, res) => {
    const recordings = await db.read((state) => {
      const isAdmin = req.user!.role === 'ADMIN';
      return state.recordings
        .filter((rec) => {
          if (rec.status === 'DELETED') return false;
          if (isAdmin) return true;
          const meeting = state.meetings.find((m) => m.id === rec.meetingId);
          if (!meeting) return false;
          if (meeting.hostId === req.user!.sub) return true;
          return state.meetingParticipants.some(
            (p) => p.meetingId === meeting.id && p.userId === req.user!.sub,
          );
        })
        .map((rec) => {
          const meeting = state.meetings.find((m) => m.id === rec.meetingId);
          return {
            ...rec,
            meetingTitle: meeting?.title || 'Untitled Meeting',
            meetingCode: meeting?.meetingCode || '',
          };
        })
        .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
    });

    res.json({ recordings });
  });

  router.get('/recordings/:id/sign', requireAuth, async (req: AuthedRequest, res) => {
    const check = await db.read((state) => {
      const rec = state.recordings.find((r) => r.id === req.params.id && r.status !== 'DELETED');
      if (!rec) return { status: 404 as const };
      const meeting = state.meetings.find((m) => m.id === rec.meetingId);
      const allowed =
        req.user!.role === 'ADMIN' ||
        meeting?.hostId === req.user!.sub ||
        state.meetingParticipants.some((p) => p.meetingId === rec.meetingId && p.userId === req.user!.sub);
      if (!allowed) return { status: 403 as const };
      return { status: 200 as const, rec };
    });

    if (check.status !== 200) {
      res.status(check.status).json({ error: 'Recording unavailable or unauthorized.' });
      return;
    }

    const token = signRecordingDownloadToken(check.rec.id, req.user!.sub);
    res.json({
      signedUrl: `/api/v1/recordings/${check.rec.id}/download?token=${encodeURIComponent(token)}`,
      expiresInSeconds: 300,
    });
  });

  router.get('/recordings/:id/download', optionalAuth, async (req: AuthedRequest, res) => {
    let authorizedRequester: string | null = null;
    const queryToken = typeof req.query.token === 'string' ? req.query.token : '';

    if (queryToken) {
      try {
        const decoded = verifyRecordingDownloadToken(queryToken);
        if (decoded.recordingId !== req.params.id) {
          res.status(403).json({ error: 'Token does not match recording.' });
          return;
        }
        authorizedRequester = decoded.requesterId;
      } catch {
        res.status(401).json({ error: 'Signed download URL has expired or is invalid.' });
        return;
      }
    } else if (req.user) {
      authorizedRequester = req.user.sub;
    }

    if (!authorizedRequester) {
      res.status(401).json({ error: 'Authorization required to access private recordings.' });
      return;
    }

    const rec = await db.read((state) => {
      const r = state.recordings.find((item) => item.id === req.params.id && item.status !== 'DELETED');
      if (!r) return null;
      const requester = state.users.find((u) => u.id === authorizedRequester);
      const meeting = state.meetings.find((m) => m.id === r.meetingId);
      const allowed =
        requester?.role === 'ADMIN' ||
        meeting?.hostId === authorizedRequester ||
        state.meetingParticipants.some(
          (p) => p.meetingId === r.meetingId && p.userId === authorizedRequester,
        );
      return allowed ? r : 'FORBIDDEN';
    });

    if (!rec) {
      res.status(404).json({ error: 'Recording not found.' });
      return;
    }
    if (rec === 'FORBIDDEN') {
      res.status(403).json({ error: 'You are not authorized to access this recording.' });
      return;
    }

    const diskPath = path.join(RECORDINGS_DIR, `${rec.id}.webm`);
    if (!fs.existsSync(diskPath)) {
      res.status(404).json({ error: 'Recording media file not yet finalized in private storage.' });
      return;
    }

    const stat = fs.statSync(diskPath);
    const total = stat.size;
    const range = req.headers.range;
    const ext = rec.mimeType === 'video/mp4' ? 'mp4' : 'webm';

    if (req.query.download === '1') {
      res.setHeader('Content-Disposition', `attachment; filename="dmeetly-recording-${rec.id.slice(0, 8)}.${ext}"`);
    }

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : total - 1;
      const chunksize = end - start + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunksize,
        'Content-Type': rec.mimeType,
        'Cache-Control': 'private, no-store',
      });
      fs.createReadStream(diskPath, { start, end }).pipe(res);
    } else {
      res.writeHead(200, {
        'Content-Length': total,
        'Content-Type': rec.mimeType,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, no-store',
      });
      fs.createReadStream(diskPath).pipe(res);
    }
  });

  router.delete('/recordings/:id', requireAuth, async (req: AuthedRequest, res) => {
    try {
      await db.transaction((state) => {
        const rec = state.recordings.find((r) => r.id === req.params.id);
        if (!rec) throw new Error('NOT_FOUND');
        const meeting = state.meetings.find((m) => m.id === rec.meetingId);
        if (req.user!.role !== 'ADMIN' && meeting?.hostId !== req.user!.sub) {
          throw new Error('FORBIDDEN');
        }
        rec.status = 'DELETED';
        rec.updatedAt = new Date().toISOString();

        const diskPath = path.join(RECORDINGS_DIR, `${rec.id}.webm`);
        if (fs.existsSync(diskPath)) {
          fs.unlinkSync(diskPath);
        }

        state.meetingEvents.push({
          id: uuidv4(),
          meetingId: rec.meetingId,
          actorUserId: req.user!.sub,
          eventType: 'RECORDING_DELETED',
          externalEventId: null,
          payload: { recordingId: rec.id },
          ipAddress: req.ip || null,
          createdAt: rec.updatedAt,
        });
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(err instanceof Error && err.message === 'FORBIDDEN' ? 403 : 404).json({
        error: 'Unable to delete recording.',
      });
    }
  });

  // =========================================================================
  // Self-Hosted LiveKit Webhook Receiver (Signature-Verified + Idempotent)
  // =========================================================================
  router.post(
    '/webhooks/livekit',
    express.text({ type: ['application/webhook+json', 'application/json'] }),
    async (req, res) => {
      try {
        const authHeader = req.headers.authorization || '';
        const rawBody = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
        const event = await verifyAndDecodeLiveKitWebhook(rawBody, authHeader);

        await db.transaction((state) => {
          if (state.meetingEvents.some((e) => e.externalEventId === event.id)) {
            return; // Idempotent skip
          }
          const meeting = event.room
            ? state.meetings.find((m) => m.roomName === event.room?.name)
            : undefined;

          if (event.event === 'egress_ended' && event.egressInfo) {
            const rec = state.recordings.find((r) => r.egressId === event.egressInfo?.egressId);
            if (rec) {
              const failed = Boolean(event.egressInfo.error);
              rec.status = failed ? 'FAILED' : 'COMPLETED';
              rec.failureReason = event.egressInfo.error || null;
              rec.endedAt = new Date().toISOString();
              rec.updatedAt = rec.endedAt;
            }
            if (meeting) {
              meeting.isRecordingActive = false;
            }
          }

          state.meetingEvents.push({
            id: uuidv4(),
            meetingId: meeting?.id || null,
            actorUserId: null,
            eventType: `LIVEKIT_${event.event.toUpperCase()}`,
            externalEventId: event.id,
            payload: { room: event.room?.name, participant: event.participant?.identity },
            ipAddress: req.ip || null,
            createdAt: new Date().toISOString(),
          });
        });

        res.status(200).json({ ok: true });
      } catch (err) {
        res.status(401).json({ error: err instanceof Error ? err.message : 'Invalid webhook signature' });
      }
    },
  );

  // =========================================================================
  // Admin Dashboard & Monitoring Module
  // =========================================================================
  router.get('/admin/overview', requireAuth, requireRoles('ADMIN'), async (_req, res) => {
    const overview = await db.read((state) => {
      const nowMs = Date.now();
      const totalUsers = state.users.length;
      const loggedInUserIds = new Set(
        state.refreshTokens
          .filter((rt) => !rt.revokedAt && new Date(rt.expiresAt).getTime() > nowMs)
          .map((rt) => rt.userId),
      );
      const activeMeetings = state.meetings.filter((m) => m.status === 'ACTIVE').length;
      const totalMeetings = state.meetings.length;
      const totalRecordings = state.recordings.filter((r) => r.status !== 'DELETED').length;
      const totalStorageBytes = state.recordings
        .filter((r) => r.status !== 'DELETED')
        .reduce((acc, r) => acc + (r.fileSizeBytes || 0), 0);
      return {
        totalUsers,
        loggedInUsersCount: loggedInUserIds.size,
        activeMeetings,
        totalMeetings,
        totalRecordings,
        totalStorageBytes,
        recordingRetentionDays: state.settings.recordingRetentionDays,
      };
    });
    res.json(overview);
  });

  router.get('/admin/users', requireAuth, requireRoles('ADMIN'), async (_req, res) => {
    const users = await db.read((state) => {
      const nowMs = Date.now();
      return state.users
        .map((u) => {
          const activeSessions = state.refreshTokens.filter(
            (rt) => rt.userId === u.id && !rt.revokedAt && new Date(rt.expiresAt).getTime() > nowMs,
          );
          const meetingsHostedCount = state.meetings.filter((m) => m.hostId === u.id).length;
          const meetingsAttendedCount = new Set(
            state.meetingParticipants
              .filter((p) => p.userId === u.id)
              .map((p) => p.meetingId),
          ).size;
          return {
            ...sanitizeUser(u),
            isLoggedIn: activeSessions.length > 0,
            activeSessionCount: activeSessions.length,
            meetingsHostedCount,
            meetingsAttendedCount,
            recentSessions: activeSessions.slice(-3).map((s) => ({
              id: s.id,
              ipAddress: s.ipAddress,
              userAgent: s.userAgent,
              createdAt: s.createdAt,
              expiresAt: s.expiresAt,
            })),
          };
        })
        .sort((a, b) => {
          if (a.isLoggedIn !== b.isLoggedIn) return a.isLoggedIn ? -1 : 1;
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        });
    });
    res.json({ users });
  });

  router.post('/admin/users/:id/revoke-sessions', requireAuth, requireRoles('ADMIN'), async (req: AuthedRequest, res) => {
    const count = await db.transaction((state) => {
      const now = new Date().toISOString();
      let revoked = 0;
      for (const rt of state.refreshTokens) {
        if (rt.userId === req.params.id && !rt.revokedAt) {
          rt.revokedAt = now;
          revoked += 1;
        }
      }
      state.meetingEvents.push({
        id: uuidv4(),
        meetingId: null,
        actorUserId: req.user!.sub,
        eventType: 'ADMIN_SESSIONS_REVOKED',
        externalEventId: null,
        payload: { targetUserId: req.params.id, revokedCount: revoked },
        ipAddress: req.ip || null,
        createdAt: now,
      });
      return revoked;
    });
    res.json({ ok: true, revokedCount: count });
  });

  router.get('/admin/meetings', requireAuth, requireRoles('ADMIN'), async (_req, res) => {
    const meetings = await db.read((state) =>
      state.meetings
        .map((m) => {
          const host = state.users.find((u) => u.id === m.hostId);
          const participants = state.meetingParticipants.filter((p) => p.meetingId === m.id);
          const activeParticipantCount = participants.filter((p) => p.admissionStatus === 'ADMITTED').length;
          const recordingCount = state.recordings.filter(
            (r) => r.meetingId === m.id && r.status !== 'DELETED',
          ).length;
          return {
            ...m,
            hostName: host?.fullName || 'Unknown Host',
            hostEmail: host?.email || '',
            activeParticipantCount,
            totalParticipantCount: participants.length,
            recordingCount,
          };
        })
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    );
    res.json({ meetings });
  });

  router.patch('/admin/users/:id', requireAuth, requireRoles('ADMIN'), async (req: AuthedRequest, res) => {
    const schema = z.object({
      role: z.enum(['ADMIN', 'HOST', 'PARTICIPANT']).optional(),
      status: z.enum(['ACTIVE', 'SUSPENDED', 'PENDING']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid user update payload.' });
      return;
    }

    const updated = await db.transaction((state) => {
      const user = state.users.find((u) => u.id === req.params.id);
      if (!user) return null;
      if (parsed.data.role) user.role = parsed.data.role;
      if (parsed.data.status) user.status = parsed.data.status;
      user.updatedAt = new Date().toISOString();

      state.meetingEvents.push({
        id: uuidv4(),
        meetingId: null,
        actorUserId: req.user!.sub,
        eventType: 'ADMIN_USER_UPDATED',
        externalEventId: null,
        payload: { targetUserId: user.id, role: user.role, status: user.status },
        ipAddress: req.ip || null,
        createdAt: user.updatedAt,
      });

      return sanitizeUser(user);
    });

    if (!updated) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    res.json({ user: updated });
  });

  router.get('/admin/audit-logs', requireAuth, requireRoles('ADMIN'), async (_req, res) => {
    const logs = await db.read((state) =>
      state.meetingEvents
        .slice(-150)
        .reverse()
        .map((evt) => {
          const actor = evt.actorUserId ? state.users.find((u) => u.id === evt.actorUserId) : null;
          const meeting = evt.meetingId ? state.meetings.find((m) => m.id === evt.meetingId) : null;
          return {
            ...evt,
            actorName: actor?.fullName || null,
            actorEmail: actor?.email || null,
            meetingTitle: meeting?.title || null,
          };
        }),
    );
    res.json({ logs });
  });

  router.patch('/admin/settings/retention', requireAuth, requireRoles('ADMIN'), async (req: AuthedRequest, res) => {
    const days = Number(req.body?.recordingRetentionDays);
    if (!Number.isInteger(days) || days < 1 || days > 3650) {
      res.status(400).json({ error: 'Retention days must be an integer between 1 and 3650.' });
      return;
    }
    await db.transaction((state) => {
      state.settings.recordingRetentionDays = days;
      state.meetingEvents.push({
        id: uuidv4(),
        meetingId: null,
        actorUserId: req.user!.sub,
        eventType: 'ADMIN_RETENTION_UPDATED',
        externalEventId: null,
        payload: { recordingRetentionDays: days },
        ipAddress: req.ip || null,
        createdAt: new Date().toISOString(),
      });
    });
    res.json({ recordingRetentionDays: days });
  });

  return router;
}
