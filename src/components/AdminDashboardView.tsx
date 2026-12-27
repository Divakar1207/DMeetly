import React, { useEffect, useState } from 'react';
import { Eye, LogOut, PhoneOff, RefreshCw, X } from 'lucide-react';
import { api } from '../lib/api';
import type {
  AccountStatus,
  AdminMeetingMonitoring,
  AdminOverview,
  AdminUserMonitoring,
  AuditLogEntry,
  MeetingParticipant,
  UserRole,
} from '../types/api';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const AdminDashboardView: React.FC = () => {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [users, setUsers] = useState<AdminUserMonitoring[]>([]);
  const [meetings, setMeetings] = useState<AdminMeetingMonitoring[]>([]);
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [retentionDays, setRetentionDays] = useState(90);
  const [tab, setTab] = useState<'meetings' | 'users' | 'logs' | 'retention'>('meetings');
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [attendanceModal, setAttendanceModal] = useState<{
    meeting: AdminMeetingMonitoring;
    participants: MeetingParticipant[];
  } | null>(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [ov, us, mt, lg] = await Promise.all([
        api.getAdminOverview(),
        api.getAdminUsers(),
        api.getAdminMeetings(),
        api.getAdminAuditLogs(),
      ]);
      setOverview(ov);
      setRetentionDays(ov.recordingRetentionDays);
      setUsers(us.users);
      setMeetings(mt.meetings);
      setLogs(lg.logs);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll().catch(() => undefined);
  }, []);

  async function updateUser(userId: string, role?: UserRole, status?: AccountStatus) {
    const res = await api.updateAdminUser(userId, { role, status });
    setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, ...res.user } : u)));
    setNotice(`Updated account settings for ${res.user.email}.`);
  }

  async function revokeSessions(user: AdminUserMonitoring) {
    await api.revokeUserSessions(user.id);
    setNotice(`Signed out all active sessions for ${user.email}.`);
    await loadAll();
  }

  async function endMeetingAsAdmin(meeting: AdminMeetingMonitoring) {
    await api.endMeeting(meeting.id);
    setNotice(`Ended meeting "${meeting.title}" (${meeting.meetingCode}).`);
    await loadAll();
  }

  async function inspectMeetingParticipants(meeting: AdminMeetingMonitoring) {
    const res = await api.getParticipants(meeting.id);
    setAttendanceModal({ meeting, participants: res.participants });
  }

  async function saveRetention(e: React.FormEvent) {
    e.preventDefault();
    const res = await api.updateRetentionDays(retentionDays);
    setRetentionDays(res.recordingRetentionDays);
    setNotice(`Recording retention policy updated to ${res.recordingRetentionDays} days.`);
  }

  const query = searchQuery.trim().toLowerCase();
  const filteredMeetings = meetings.filter(
    (m) =>
      !query ||
      m.title.toLowerCase().includes(query) ||
      m.meetingCode.toLowerCase().includes(query) ||
      (m.hostName || '').toLowerCase().includes(query) ||
      (m.hostEmail || '').toLowerCase().includes(query),
  );
  const filteredUsers = users.filter(
    (u) =>
      !query ||
      u.fullName.toLowerCase().includes(query) ||
      u.email.toLowerCase().includes(query) ||
      u.role.toLowerCase().includes(query),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">Workspace Monitoring</h1>
          <p className="text-sm text-slate-500 mt-1">
            Monitor all user-created meetings, logged-in users, attendance, and workspace activity.
          </p>
        </div>
        <button
          type="button"
          onClick={() => loadAll()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Data</span>
        </button>
      </div>

      {notice && (
        <div className="px-4 py-2.5 text-sm text-[#155A96] bg-[#EEF4FA] border border-[#D8E6F4] rounded-lg flex items-center justify-between">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-xs underline">
            Dismiss
          </button>
        </div>
      )}

      {overview && (
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Total Users</p>
            <p className="font-display text-2xl font-semibold text-slate-900 mt-1 tabular-nums">
              {overview.totalUsers}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Logged In Now</p>
            <p className="font-display text-2xl font-semibold text-emerald-700 mt-1 tabular-nums">
              {overview.loggedInUsersCount}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Active Meetings</p>
            <p className="font-display text-2xl font-semibold text-[#155A96] mt-1 tabular-nums">
              {overview.activeMeetings}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">All Meetings</p>
            <p className="font-display text-2xl font-semibold text-slate-900 mt-1 tabular-nums">
              {overview.totalMeetings}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Recordings</p>
            <p className="font-display text-2xl font-semibold text-slate-900 mt-1 tabular-nums">
              {overview.totalRecordings}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Recording Storage</p>
            <p className="font-display text-2xl font-semibold text-slate-900 mt-1 tabular-nums">
              {formatBytes(overview.totalStorageBytes)}
            </p>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
          <button
            type="button"
            onClick={() => setTab('meetings')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
              tab === 'meetings' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            All Meetings ({meetings.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('users')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
              tab === 'users' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Users & Logins ({users.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('logs')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
              tab === 'logs' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Activity Logs
          </button>
          <button
            type="button"
            onClick={() => setTab('retention')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
              tab === 'retention' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Retention Policy
          </button>
        </div>

        {(tab === 'meetings' || tab === 'users') && (
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={tab === 'meetings' ? 'Filter by meeting or host...' : 'Filter by name or email...'}
            className="w-64 px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#155A96]"
          />
        )}
      </div>

      {tab === 'meetings' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {filteredMeetings.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No meetings have been created by workspace users yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                    <th className="py-3 px-4">Meeting</th>
                    <th className="py-3 px-4">Created By (Host)</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Live / Total Attendees</th>
                    <th className="py-3 px-4 text-right">Recordings</th>
                    <th className="py-3 px-4">Created At</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {filteredMeetings.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900">{m.title}</p>
                        <p className="text-xs text-slate-500 font-mono">{m.meetingCode}</p>
                      </td>
                      <td className="py-3 px-4">
                        <p className="text-sm text-slate-900">{m.hostName}</p>
                        <p className="text-xs text-slate-500">{m.hostEmail}</p>
                      </td>
                      <td className="py-3 px-4 text-xs font-medium text-slate-700 capitalize">
                        {m.status.toLowerCase()}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-700">
                        {m.activeParticipantCount ?? 0} live / {m.totalParticipantCount ?? 0} total
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-700">
                        {m.recordingCount ?? 0}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                        {new Date(m.createdAt).toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => inspectMeetingParticipants(m)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded"
                          >
                            <Eye className="w-3 h-3" />
                            <span>Attendees</span>
                          </button>
                          {m.status === 'ACTIVE' && (
                            <button
                              type="button"
                              onClick={() => endMeetingAsAdmin(m)}
                              title="End meeting"
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded"
                            >
                              <PhoneOff className="w-3 h-3" />
                              <span>End</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'users' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Login State</th>
                  <th className="py-3 px-4 text-right">Hosted / Joined</th>
                  <th className="py-3 px-4">Last Login</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Sessions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredUsers.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{u.fullName}</p>
                      <p className="text-xs text-slate-500">{u.email}</p>
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <span className={u.isLoggedIn ? 'font-medium text-emerald-700' : 'text-slate-500'}>
                        {u.isLoggedIn ? `Logged In (${u.activeSessionCount})` : 'Signed Out'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-700">
                      {u.meetingsHostedCount} / {u.meetingsAttendedCount}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : 'Never'}
                    </td>
                    <td className="py-3 px-4">
                      <select
                        value={u.role}
                        onChange={(e) => updateUser(u.id, e.target.value as UserRole, undefined)}
                        className="px-2.5 py-1 text-xs border border-slate-300 rounded bg-white"
                      >
                        <option value="ADMIN">ADMIN</option>
                        <option value="HOST">HOST</option>
                        <option value="PARTICIPANT">PARTICIPANT</option>
                      </select>
                    </td>
                    <td className="py-3 px-4">
                      <select
                        value={u.status}
                        onChange={(e) => updateUser(u.id, undefined, e.target.value as AccountStatus)}
                        className="px-2.5 py-1 text-xs border border-slate-300 rounded bg-white"
                      >
                        <option value="ACTIVE">ACTIVE</option>
                        <option value="SUSPENDED">SUSPENDED</option>
                        <option value="PENDING">PENDING</option>
                      </select>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {u.isLoggedIn ? (
                        <button
                          type="button"
                          onClick={() => revokeSessions(u)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded"
                        >
                          <LogOut className="w-3 h-3" />
                          <span>Revoke</span>
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'logs' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Event</th>
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Meeting</th>
                  <th className="py-3 px-4">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {logs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 font-mono font-medium text-slate-900">{log.eventType}</td>
                    <td className="py-2.5 px-4 text-slate-700">
                      {log.actorName || log.actorEmail || 'System'}
                      {log.actorEmail && log.actorName ? ` (${log.actorEmail})` : ''}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">{log.meetingTitle || '—'}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-500 max-w-xs truncate">
                      {JSON.stringify(log.payload)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'retention' && (
        <form onSubmit={saveRetention} className="max-w-lg bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Recording Retention Window
          </h2>
          <p className="text-sm text-slate-500">
            New meeting recordings are tagged with a retention expiration date based on this policy.
          </p>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Retention Period (Days)</label>
            <input
              type="number"
              min={1}
              max={3650}
              value={retentionDays}
              onChange={(e) => setRetentionDays(Number(e.target.value))}
              className="w-40 px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 text-sm font-medium text-white bg-[#155A96] hover:bg-[#114878] rounded-md"
          >
            Update Retention Policy
          </button>
        </form>
      )}

      {attendanceModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Attendees — {attendanceModal.meeting.title}
                </h2>
                <p className="text-xs text-slate-500 font-mono">
                  {attendanceModal.meeting.meetingCode} · Host: {attendanceModal.meeting.hostName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAttendanceModal(null)}
                className="p-1 text-slate-400 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 max-h-96 overflow-y-auto divide-y divide-slate-200">
              {attendanceModal.participants.length === 0 ? (
                <p className="text-sm text-slate-500 py-4">No participants have joined this meeting yet.</p>
              ) : (
                attendanceModal.participants.map((p) => (
                  <div key={p.id} className="py-2.5 flex items-center justify-between gap-4 text-sm">
                    <div>
                      <p className="font-medium text-slate-900">{p.displayName}</p>
                      <p className="text-xs text-slate-500">
                        {p.role} · {p.admissionStatus}
                      </p>
                    </div>
                    <div className="text-right text-xs text-slate-500 font-mono tabular-nums">
                      {p.joinedAt ? new Date(p.joinedAt).toLocaleTimeString() : 'Waiting'}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
