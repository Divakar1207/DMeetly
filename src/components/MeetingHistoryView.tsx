import React, { useState } from 'react';
import { Check, Copy, Eye, PhoneOff, Video, X } from 'lucide-react';
import { api } from '../lib/api';
import type { Meeting, MeetingParticipant, User } from '../types/api';

interface MeetingHistoryViewProps {
  meetings: Meeting[];
  currentUser: User;
  onJoinMeeting: (meetingCode: string) => void;
  onRefresh: () => void;
}

export const MeetingHistoryView: React.FC<MeetingHistoryViewProps> = ({
  meetings,
  currentUser,
  onJoinMeeting,
  onRefresh,
}) => {
  const [filter, setFilter] = useState<'all' | 'active' | 'scheduled' | 'ended'>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [attendanceModal, setAttendanceModal] = useState<{
    meeting: Meeting;
    participants: MeetingParticipant[];
  } | null>(null);

  const filtered = meetings.filter((m) => {
    if (filter === 'active') return m.status === 'ACTIVE';
    if (filter === 'scheduled') return m.status === 'SCHEDULED';
    if (filter === 'ended') return m.status === 'ENDED' || m.status === 'CANCELLED';
    return true;
  });

  async function copyInvite(m: Meeting) {
    const link = `${window.location.origin}/?join=${encodeURIComponent(m.meetingCode)}`;
    await navigator.clipboard.writeText(link);
    setCopiedId(m.id);
    setTimeout(() => setCopiedId(null), 1800);
  }

  async function viewAttendance(m: Meeting) {
    try {
      const res = await api.getParticipants(m.id);
      setAttendanceModal({ meeting: m, participants: res.participants });
    } catch {
      // ignore if user lacks access
    }
  }

  async function endMeeting(m: Meeting) {
    await api.endMeeting(m.id);
    onRefresh();
  }

  function formatDuration(m: Meeting): string {
    if (!m.startedAt) return '—';
    const end = m.endedAt ? new Date(m.endedAt).getTime() : Date.now();
    const mins = Math.max(1, Math.round((end - new Date(m.startedAt).getTime()) / 60000));
    return `${mins} min`;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">Meetings & History</h1>
          <p className="text-sm text-slate-500 mt-1">
            Manage active rooms, scheduled meetings, attendance logs, and invite links.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(['all', 'active', 'scheduled', 'ended'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap shrink-0 ${
                filter === tab ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">
            No meetings match the selected filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <th className="py-3 px-4">Meeting</th>
                  <th className="py-3 px-4">Code</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Host</th>
                  <th className="py-3 px-4 text-right">Participants</th>
                  <th className="py-3 px-4 text-right">Duration</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filtered.map((m) => {
                  const canManage = m.hostId === currentUser.id || currentUser.role === 'ADMIN';
                  const isJoinable = m.status === 'ACTIVE' || m.status === 'SCHEDULED';
                  return (
                    <tr key={m.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900">{m.title}</p>
                        <p className="text-xs text-slate-500 tabular-nums">
                          {m.scheduledStartAt
                            ? `Scheduled ${new Date(m.scheduledStartAt).toLocaleString()}`
                            : `Created ${new Date(m.createdAt).toLocaleString()}`}
                        </p>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-700">{m.meetingCode}</td>
                      <td className="py-3 px-4 text-xs font-medium text-slate-700 capitalize">
                        {m.status.toLowerCase()}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">{m.hostName || 'Host'}</td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-700">
                        {m.activeParticipantCount ?? 0} / {m.maxParticipants}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-600">
                        {formatDuration(m)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => viewAttendance(m)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded"
                          >
                            <Eye className="w-3 h-3" />
                            <span>Attendance</span>
                          </button>
                          {isJoinable && (
                            <>
                              <button
                                type="button"
                                onClick={() => copyInvite(m)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded"
                              >
                                {copiedId === m.id ? (
                                  <Check className="w-3 h-3 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                                <span>{copiedId === m.id ? 'Copied' : 'Invite'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onJoinMeeting(m.meetingCode)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-[#155A96] hover:bg-[#114878] rounded"
                              >
                                <Video className="w-3 h-3" />
                                <span>Join</span>
                              </button>
                              {canManage && m.status === 'ACTIVE' && (
                                <button
                                  type="button"
                                  onClick={() => endMeeting(m)}
                                  title="End meeting for all"
                                  className="p-1.5 text-red-600 hover:bg-red-50 rounded"
                                >
                                  <PhoneOff className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {attendanceModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Attendance — {attendanceModal.meeting.title}
                </h2>
                <p className="text-xs text-slate-500 font-mono">{attendanceModal.meeting.meetingCode}</p>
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
