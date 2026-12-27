import type {
  AdminMeetingMonitoring,
  AdminOverview,
  AdminUserMonitoring,
  AuditLogEntry,
  ChatMessage,
  JoinMeetingResponse,
  Meeting,
  MeetingParticipant,
  RecordingItem,
  SystemCapabilities,
  User,
  UserRole,
  AccountStatus,
} from '../types/api';

const ACCESS_KEY = 'meridian_access_token';
const REFRESH_KEY = 'meridian_refresh_token';
const USER_KEY = 'meridian_user';

export function getStoredTokens() {
  return {
    accessToken: localStorage.getItem(ACCESS_KEY),
    refreshToken: localStorage.getItem(REFRESH_KEY),
  };
}

export function setStoredSession(user: User, accessToken: string, refreshToken: string) {
  localStorage.setItem(ACCESS_KEY, accessToken);
  localStorage.setItem(REFRESH_KEY, refreshToken);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearStoredSession() {
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
  localStorage.removeItem(USER_KEY);
}

export function getStoredUser(): User | null {
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as User;
  } catch {
    return null;
  }
}

let refreshPromise: Promise<string | null> | null = null;

async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  const refreshToken = localStorage.getItem(REFRESH_KEY);
  if (!refreshToken) return null;

  refreshPromise = (async () => {
    try {
      const res = await fetch('/api/v1/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (!res.ok) {
        clearStoredSession();
        return null;
      }
      const data = (await res.json()) as { user: User; accessToken: string; refreshToken: string };
      setStoredSession(data.user, data.accessToken, data.refreshToken);
      return data.accessToken;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { participantToken?: string; skipAuth?: boolean } = {},
): Promise<T> {
  const { participantToken, skipAuth, headers: customHeaders, ...rest } = options;
  const headers = new Headers(customHeaders);
  if (!(rest.body instanceof ArrayBuffer) && !(rest.body instanceof Blob) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (!skipAuth) {
    const accessToken = localStorage.getItem(ACCESS_KEY);
    if (accessToken) {
      headers.set('Authorization', `Bearer ${accessToken}`);
    }
  }
  if (participantToken) {
    headers.set('x-participant-token', participantToken);
  }

  let res = await fetch(`/api/v1${path}`, { ...rest, headers });

  if (res.status === 401 && !skipAuth && localStorage.getItem(REFRESH_KEY)) {
    const newAccess = await refreshAccessToken();
    if (newAccess) {
      headers.set('Authorization', `Bearer ${newAccess}`);
      res = await fetch(`/api/v1${path}`, { ...rest, headers });
    }
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const errBody = (await res.json()) as { error?: string; message?: string };
      message = errBody.error || errBody.message || message;
    } catch {
      // ignore non-json error body
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

export const api = {
  getCapabilities: () => apiFetch<SystemCapabilities>('/system/capabilities', { skipAuth: true }),
  register: (payload: { email: string; password: string; fullName: string; jobTitle?: string }) =>
    apiFetch<{ user: User; accessToken: string; refreshToken: string }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
      skipAuth: true,
    }),
  login: (payload: { email: string; password: string }) =>
    apiFetch<{ user: User; accessToken: string; refreshToken: string }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
      skipAuth: true,
    }),
  logout: (refreshToken: string | null) =>
    apiFetch<{ ok: boolean }>('/auth/logout', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
      skipAuth: true,
    }),
  requestPasswordReset: (email: string) =>
    apiFetch<{ ok: boolean; message: string }>('/auth/password-reset/request', {
      method: 'POST',
      body: JSON.stringify({ email }),
      skipAuth: true,
    }),
  confirmPasswordReset: (token: string, newPassword: string) =>
    apiFetch<{ ok: boolean }>('/auth/password-reset/confirm', {
      method: 'POST',
      body: JSON.stringify({ token, newPassword }),
      skipAuth: true,
    }),
  getMe: () => apiFetch<{ user: User }>('/users/me'),
  updateMe: (payload: { fullName?: string; jobTitle?: string | null }) =>
    apiFetch<{ user: User }>('/users/me', { method: 'PATCH', body: JSON.stringify(payload) }),
  changePassword: (payload: { currentPassword: string; newPassword: string }) =>
    apiFetch<{ ok: boolean }>('/users/me/password', { method: 'POST', body: JSON.stringify(payload) }),
  listMeetings: () => apiFetch<{ meetings: Meeting[] }>('/meetings'),
  getMeeting: (idOrCode: string) => apiFetch<{ meeting: Meeting }>(`/meetings/${encodeURIComponent(idOrCode)}`),
  createMeeting: (payload: {
    title: string;
    description?: string;
    instant?: boolean;
    scheduledStartAt?: string | null;
    scheduledEndAt?: string | null;
    maxParticipants?: number;
    allowGuests?: boolean;
    waitingRoomEnabled?: boolean;
  }) => apiFetch<{ meeting: Meeting }>('/meetings', { method: 'POST', body: JSON.stringify(payload) }),
  joinMeeting: (idOrCode: string, payload: { guestName?: string; clientSessionId?: string }) =>
    apiFetch<JoinMeetingResponse>(`/meetings/${encodeURIComponent(idOrCode)}/join`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  leaveMeeting: (idOrCode: string, participantId?: string, participantToken?: string) =>
    apiFetch<{ ok: boolean }>(`/meetings/${encodeURIComponent(idOrCode)}/leave`, {
      method: 'POST',
      body: JSON.stringify({ participantId }),
      participantToken,
    }),
  endMeeting: (id: string) => apiFetch<{ meeting: Meeting }>(`/meetings/${id}/end`, { method: 'POST' }),
  getParticipants: (id: string, participantToken?: string) =>
    apiFetch<{ participants: MeetingParticipant[] }>(`/meetings/${id}/participants`, { participantToken }),
  admitParticipant: (meetingId: string, participantId: string) =>
    apiFetch<{ participant: MeetingParticipant }>(`/meetings/${meetingId}/admit/${participantId}`, { method: 'POST' }),
  rejectParticipant: (meetingId: string, participantId: string) =>
    apiFetch<{ participant: MeetingParticipant }>(`/meetings/${meetingId}/reject/${participantId}`, { method: 'POST' }),
  muteParticipant: (meetingId: string, participantId: string) =>
    apiFetch<{ participant: MeetingParticipant }>(`/meetings/${meetingId}/participants/${participantId}/mute`, {
      method: 'POST',
    }),
  removeParticipant: (meetingId: string, participantId: string) =>
    apiFetch<{ ok: boolean }>(`/meetings/${meetingId}/participants/${participantId}/remove`, { method: 'POST' }),
  getMessages: (meetingId: string, participantToken?: string) =>
    apiFetch<{ messages: ChatMessage[] }>(`/meetings/${meetingId}/messages`, { participantToken }),
  startRecording: (meetingId: string) =>
    apiFetch<{ recording: RecordingItem }>(`/meetings/${meetingId}/recordings/start`, { method: 'POST' }),
  stopRecording: (meetingId: string) =>
    apiFetch<{ recording: RecordingItem }>(`/meetings/${meetingId}/recordings/stop`, { method: 'POST' }),
  uploadRecordingBlob: async (meetingId: string, recordingId: string, blob: Blob) => {
    const accessToken = localStorage.getItem(ACCESS_KEY);
    const res = await fetch(`/api/v1/meetings/${meetingId}/recordings/${recordingId}/upload`, {
      method: 'POST',
      headers: {
        'Content-Type': blob.type || 'video/webm',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: blob,
    });
    if (!res.ok) throw new Error('Failed to upload recording payload.');
    return (await res.json()) as { recording: RecordingItem };
  },
  listRecordings: () => apiFetch<{ recordings: RecordingItem[] }>('/recordings'),
  signRecordingUrl: (recordingId: string) =>
    apiFetch<{ signedUrl: string; expiresInSeconds: number }>(`/recordings/${recordingId}/sign`),
  deleteRecording: (recordingId: string) =>
    apiFetch<{ ok: boolean }>(`/recordings/${recordingId}`, { method: 'DELETE' }),
  getAdminOverview: () => apiFetch<AdminOverview>('/admin/overview'),
  getAdminUsers: () => apiFetch<{ users: AdminUserMonitoring[] }>('/admin/users'),
  getAdminMeetings: () => apiFetch<{ meetings: AdminMeetingMonitoring[] }>('/admin/meetings'),
  revokeUserSessions: (userId: string) =>
    apiFetch<{ ok: boolean; revokedCount: number }>(`/admin/users/${userId}/revoke-sessions`, { method: 'POST' }),
  updateAdminUser: (userId: string, payload: { role?: UserRole; status?: AccountStatus }) =>
    apiFetch<{ user: User }>(`/admin/users/${userId}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  getAdminAuditLogs: () => apiFetch<{ logs: AuditLogEntry[] }>('/admin/audit-logs'),
  updateRetentionDays: (recordingRetentionDays: number) =>
    apiFetch<{ recordingRetentionDays: number }>('/admin/settings/retention', {
      method: 'PATCH',
      body: JSON.stringify({ recordingRetentionDays }),
    }),
};
