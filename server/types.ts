export type UserRole = 'ADMIN' | 'HOST' | 'PARTICIPANT';
export type AccountStatus = 'ACTIVE' | 'SUSPENDED' | 'PENDING';
export type MeetingStatus = 'SCHEDULED' | 'ACTIVE' | 'ENDED' | 'CANCELLED';
export type ParticipantRole = 'HOST' | 'PARTICIPANT' | 'GUEST';
export type AdmissionStatus = 'WAITING' | 'ADMITTED' | 'REJECTED' | 'LEFT' | 'REMOVED';
export type MessageType = 'TEXT' | 'SYSTEM';
export type RecordingStatus = 'STARTING' | 'RECORDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'DELETED';

export interface UserRecord {
  id: string;
  email: string;
  passwordHash: string;
  fullName: string;
  jobTitle: string | null;
  avatarUrl: string | null;
  role: UserRole;
  status: AccountStatus;
  resetTokenHash: string | null;
  resetTokenExpiresAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RefreshTokenRecord {
  id: string;
  userId: string;
  tokenHash: string;
  familyId: string;
  expiresAt: string;
  revokedAt: string | null;
  replacedById: string | null;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
}

export interface MeetingRecord {
  id: string;
  meetingCode: string;
  roomName: string;
  title: string;
  description: string | null;
  hostId: string;
  status: MeetingStatus;
  maxParticipants: number;
  allowGuests: boolean;
  waitingRoomEnabled: boolean;
  isRecordingActive: boolean;
  scheduledStartAt: string | null;
  scheduledEndAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MeetingParticipantRecord {
  id: string;
  meetingId: string;
  userId: string | null;
  guestName: string | null;
  identityKey: string;
  displayName: string;
  role: ParticipantRole;
  admissionStatus: AdmissionStatus;
  isMutedByHost: boolean;
  joinedAt: string | null;
  leftAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MeetingInvitationRecord {
  id: string;
  meetingId: string;
  inviteeEmail: string | null;
  inviteTokenHash: string;
  invitedById: string;
  expiresAt: string;
  acceptedAt: string | null;
  createdAt: string;
}

export interface MessageRecord {
  id: string;
  meetingId: string;
  senderParticipantId: string | null;
  senderUserId: string | null;
  senderName: string;
  content: string;
  messageType: MessageType;
  createdAt: string;
}

export interface RecordingRecord {
  id: string;
  meetingId: string;
  startedById: string;
  egressId: string | null;
  status: RecordingStatus;
  objectKey: string;
  bucketName: string;
  mimeType: string;
  fileSizeBytes: number | null;
  durationSeconds: number | null;
  retentionUntil: string | null;
  failureReason: string | null;
  startedAt: string;
  endedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MeetingEventRecord {
  id: string;
  meetingId: string | null;
  actorUserId: string | null;
  eventType: string;
  externalEventId: string | null;
  payload: Record<string, unknown>;
  ipAddress: string | null;
  createdAt: string;
}

export interface MeridianDatabaseSchema {
  users: UserRecord[];
  refreshTokens: RefreshTokenRecord[];
  meetings: MeetingRecord[];
  meetingParticipants: MeetingParticipantRecord[];
  meetingInvitations: MeetingInvitationRecord[];
  messages: MessageRecord[];
  recordings: RecordingRecord[];
  meetingEvents: MeetingEventRecord[];
  settings: {
    recordingRetentionDays: number;
  };
}
