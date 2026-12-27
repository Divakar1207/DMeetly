import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { UserRole } from './types.ts';

interface PersistedSecrets {
  jwtAccessSecret: string;
  jwtRefreshSecret: string;
  recordingSigningSecret: string;
  participantSessionSecret: string;
}

function loadOrCreateSecrets(): PersistedSecrets {
  const secretsFile = path.resolve(process.cwd(), 'data', '.secrets.json');
  try {
    fs.mkdirSync(path.dirname(secretsFile), { recursive: true });
    if (fs.existsSync(secretsFile)) {
      const parsed = JSON.parse(fs.readFileSync(secretsFile, 'utf8')) as Partial<PersistedSecrets>;
      if (
        parsed.jwtAccessSecret &&
        parsed.jwtRefreshSecret &&
        parsed.recordingSigningSecret &&
        parsed.participantSessionSecret
      ) {
        return parsed as PersistedSecrets;
      }
    }
    const generated: PersistedSecrets = {
      jwtAccessSecret: crypto.randomBytes(32).toString('hex'),
      jwtRefreshSecret: crypto.randomBytes(32).toString('hex'),
      recordingSigningSecret: crypto.randomBytes(32).toString('hex'),
      participantSessionSecret: crypto.randomBytes(32).toString('hex'),
    };
    fs.writeFileSync(secretsFile, JSON.stringify(generated, null, 2), { mode: 0o600 });
    return generated;
  } catch {
    return {
      jwtAccessSecret: crypto.randomBytes(32).toString('hex'),
      jwtRefreshSecret: crypto.randomBytes(32).toString('hex'),
      recordingSigningSecret: crypto.randomBytes(32).toString('hex'),
      participantSessionSecret: crypto.randomBytes(32).toString('hex'),
    };
  }
}

const fallbackSecrets = loadOrCreateSecrets();

function resolveSecret(envName: string, fallback: string): string {
  const value = process.env[envName];
  if (value && value.length >= 16 && !value.includes('<REPLACE_WITH')) {
    return value;
  }
  return fallback;
}

const ACCESS_SECRET = resolveSecret('JWT_ACCESS_SECRET', fallbackSecrets.jwtAccessSecret);
const REFRESH_SECRET = resolveSecret('JWT_REFRESH_SECRET', fallbackSecrets.jwtRefreshSecret);
const RECORDING_SIGNING_SECRET = resolveSecret('RECORDING_SIGNING_SECRET', fallbackSecrets.recordingSigningSecret);
const PARTICIPANT_SESSION_SECRET = resolveSecret('JWT_ACCESS_SECRET', fallbackSecrets.participantSessionSecret);

export interface AccessTokenPayload {
  sub: string;
  email: string;
  role: UserRole;
  fullName: string;
  type: 'access';
}

export interface ParticipantSessionPayload {
  participantId: string;
  meetingId: string;
  userId: string | null;
  identityKey: string;
  displayName: string;
  role: 'HOST' | 'PARTICIPANT' | 'GUEST';
  type: 'participant_session';
}

export interface RecordingDownloadPayload {
  recordingId: string;
  requesterId: string;
  type: 'recording_download';
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  return Buffer.from(padded, 'base64');
}

function signJwtHs256(payload: Record<string, unknown>, secret: string, expiresInSeconds: number): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64UrlEncode(
    JSON.stringify({
      ...payload,
      iat: nowSec,
      exp: nowSec + expiresInSeconds,
    }),
  );
  const signingInput = `${header}.${body}`;
  const sig = base64UrlEncode(crypto.createHmac('sha256', secret).update(signingInput).digest());
  return `${signingInput}.${sig}`;
}

function verifyJwtHs256<T>(token: string, secret: string): T {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed JWT');
  }
  const [header, body, sig] = parts;
  const signingInput = `${header}.${body}`;
  const expectedSig = base64UrlEncode(crypto.createHmac('sha256', secret).update(signingInput).digest());

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    throw new Error('Invalid JWT signature');
  }

  const parsed = JSON.parse(base64UrlDecode(body).toString('utf8')) as T & { exp?: number };
  if (typeof parsed.exp === 'number' && Math.floor(Date.now() / 1000) >= parsed.exp) {
    throw new Error('JWT expired');
  }
  return parsed;
}

function parseTtlSeconds(raw: string | undefined, defaultSeconds: number): number {
  if (!raw) return defaultSeconds;
  const match = raw.trim().match(/^(\d+)([smhd])$/i);
  if (!match) return defaultSeconds;
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  if (unit === 's') return amount;
  if (unit === 'm') return amount * 60;
  if (unit === 'h') return amount * 3600;
  return amount * 86400;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuffer = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuffer.length) return false;
  return crypto.timingSafeEqual(derived, keyBuffer);
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function signAccessToken(payload: Omit<AccessTokenPayload, 'type'>): string {
  const ttlSec = parseTtlSeconds(process.env.JWT_ACCESS_TTL, 15 * 60);
  return signJwtHs256({ ...payload, type: 'access' }, ACCESS_SECRET, ttlSec);
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const decoded = verifyJwtHs256<AccessTokenPayload>(token, ACCESS_SECRET);
  if (decoded.type !== 'access') {
    throw new Error('Invalid access token type');
  }
  return decoded;
}

export function signRefreshJwt(tokenId: string, userId: string, familyId: string): string {
  const days = Number(process.env.JWT_REFRESH_TTL_DAYS || 30);
  return signJwtHs256({ jti: tokenId, sub: userId, fid: familyId, type: 'refresh' }, REFRESH_SECRET, days * 86400);
}

export function verifyRefreshJwt(token: string): { jti: string; sub: string; fid: string } {
  const decoded = verifyJwtHs256<{ jti: string; sub: string; fid: string; type: string }>(token, REFRESH_SECRET);
  if (decoded.type !== 'refresh') {
    throw new Error('Invalid refresh token type');
  }
  return decoded;
}

export function signParticipantSessionToken(payload: Omit<ParticipantSessionPayload, 'type'>): string {
  return signJwtHs256({ ...payload, type: 'participant_session' }, PARTICIPANT_SESSION_SECRET, 6 * 3600);
}

export function verifyParticipantSessionToken(token: string): ParticipantSessionPayload {
  const decoded = verifyJwtHs256<ParticipantSessionPayload>(token, PARTICIPANT_SESSION_SECRET);
  if (decoded.type !== 'participant_session') {
    throw new Error('Invalid participant session token');
  }
  return decoded;
}

export function signRecordingDownloadToken(recordingId: string, requesterId: string): string {
  return signJwtHs256(
    { recordingId, requesterId, type: 'recording_download' },
    RECORDING_SIGNING_SECRET,
    300,
  );
}

export function verifyRecordingDownloadToken(token: string): RecordingDownloadPayload {
  const decoded = verifyJwtHs256<RecordingDownloadPayload>(token, RECORDING_SIGNING_SECRET);
  if (decoded.type !== 'recording_download') {
    throw new Error('Invalid recording download token');
  }
  return decoded;
}

export function generateMeetingCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const block = (len: number) =>
    Array.from(crypto.randomBytes(len))
      .map((b) => alphabet[b % alphabet.length])
      .join('');
  return `MRD-${block(4)}-${block(4)}`;
}
