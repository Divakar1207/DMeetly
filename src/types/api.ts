export type UserRole = 'ADMIN' | 'HOST' | 'PARTICIPANT';
export type AccountStatus = 'ACTIVE' | 'SUSPENDED' | 'PENDING';
export type MeetingStatus = 'SCHEDULED' | 'ACTIVE' | 'ENDED' | 'CANCELLED';
export type ParticipantRole = 'HOST' | 'PARTICIPANT' | 'GUEST';
export type AdmissionStatus = 'WAITING' | 'ADMITTED' | 'REJECTED' | 'LEFT' | 'REMOVED';
export type RecordingStatus = 'STARTING' | 'RECORDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'DELETED';

export interface User {
  id: string;
  email: string;
  fullName: string;
  jobTitle: string | null;
  avatarUrl: string | null;
  role: UserRole;
  status: AccountStatus;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface Meeting {
  id: string;
  meetingCode: string;
  roomName?: string;
  title: string;
  description: string | null;
  hostId: string;
  hostName?: string;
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
  activeParticipantCount?: number;
  totalParticipantCount?: number;
  waitingParticipantCount?: number;
  recordingCount?: number;
}

export interface MeetingParticipant {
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
}

export interface ChatMessage {
  id: string;
  meetingId: string;
  senderParticipantId: string | null;
  senderUserId: string | null;
  senderName: string;
  content: string;
  messageType: 'TEXT' | 'SYSTEM';
  createdAt: string;
}

export interface RecordingItem {
  id: string;
  meetingId: string;
  meetingTitle?: string;
  meetingCode?: string;
  startedById: string;
  status: RecordingStatus;
  objectKey: string;
  mimeType: string;
  fileSizeBytes: number | null;
  durationSeconds: number | null;
  retentionUntil: string | null;
  failureReason: string | null;
  startedAt: string;
  endedAt: string | null;
}

export interface AuditLogEntry {
  id: string;
  meetingId: string | null;
  actorUserId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  meetingTitle: string | null;
  eventType: string;
  payload: Record<string, unknown>;
  ipAddress: string | null;
  createdAt: string;
}

export interface AdminOverview {
  totalUsers: number;
  loggedInUsersCount: number;
  activeMeetings: number;
  totalMeetings: number;
  totalRecordings: number;
  totalStorageBytes: number;
  recordingRetentionDays: number;
}

export interface AdminUserSessionSummary {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  expiresAt: string;
}

export interface AdminUserMonitoring extends User {
  isLoggedIn: boolean;
  activeSessionCount: number;
  meetingsHostedCount: number;
  meetingsAttendedCount: number;
  recentSessions: AdminUserSessionSummary[];
}

export interface AdminMeetingMonitoring extends Meeting {
  hostEmail?: string;
}

export interface JoinMeetingResponse {
  meeting: Meeting;
  participant: MeetingParticipant;
  participantSessionToken: string;
  media: {
    mode: 'livekit-sfu' | 'webrtc-p2p-mesh';
    livekitUrl: string | null;
    livekitToken: string | null;
    iceServers: RTCIceServer[];
  };
}

export interface SystemCapabilities {
  mediaTransport: 'livekit-sfu' | 'webrtc-p2p-mesh';
  livekitConfigured: boolean;
  maxParticipantsPerMeeting: number;
  recordingStorage: string;
}
