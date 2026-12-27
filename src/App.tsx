import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Film,
  History,
  LayoutDashboard,
  LogOut,
  Plus,
  Shield,
  User as UserIcon,
  Video,
} from 'lucide-react';
import { AdminDashboardView } from './components/AdminDashboardView';
import { AuthScreen } from './components/AuthScreen';
import { CreateMeetingDialog } from './components/CreateMeetingDialog';
import { MeetingHistoryView } from './components/MeetingHistoryView';
import { MeetingRoom } from './components/MeetingRoom';
import { PreJoinScreen } from './components/PreJoinScreen';
import { ProfileView } from './components/ProfileView';
import { RecordingsLibraryView } from './components/RecordingsLibraryView';
import { api, clearStoredSession, getStoredTokens, getStoredUser } from './lib/api';
import type { JoinMeetingResponse, Meeting, RecordingItem, User } from './types/api';

type NavSection = 'dashboard' | 'meetings' | 'recordings' | 'profile' | 'admin';

export default function App() {
  const [user, setUser] = useState<User | null>(() => getStoredUser());
  const [booting, setBooting] = useState(true);
  const [section, setSection] = useState<NavSection>('dashboard');

  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [recordings, setRecordings] = useState<RecordingItem[]>([]);

  const [joinTargetCode, setJoinTargetCode] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('join');
  });
  const [activeRoomSession, setActiveRoomSession] = useState<{
    joinData: JoinMeetingResponse;
    devices: {
      audioEnabled: boolean;
      videoEnabled: boolean;
      audioDeviceId: string;
      videoDeviceId: string;
    };
  } | null>(null);

  const [createDialog, setCreateDialog] = useState<{ open: boolean; mode: 'instant' | 'scheduled' }>({
    open: false,
    mode: 'instant',
  });
  const [joinCodeInput, setJoinCodeInput] = useState('');

  const loadWorkspaceData = useCallback(async () => {
    try {
      const [mRes, rRes] = await Promise.all([api.listMeetings(), api.listRecordings()]);
      setMeetings(mRes.meetings);
      setRecordings(rRes.recordings);
    } catch {
      // ignore if user unauthenticated
    }
  }, []);

  useEffect(() => {
    const { accessToken, refreshToken } = getStoredTokens();
    if (!accessToken && !refreshToken) {
      setBooting(false);
      return;
    }

    api
      .getMe()
      .then((res) => {
        setUser(res.user);
        return loadWorkspaceData();
      })
      .catch(() => {
        clearStoredSession();
        setUser(null);
      })
      .finally(() => setBooting(false));
  }, [loadWorkspaceData]);

  async function handleLogout() {
    const { refreshToken } = getStoredTokens();
    await api.logout(refreshToken).catch(() => undefined);
    clearStoredSession();
    setUser(null);
    setMeetings([]);
    setRecordings([]);
    setSection('dashboard');
  }

  function extractMeetingCode(raw: string): string {
    const trimmed = raw.trim();
    try {
      if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
        const u = new URL(trimmed);
        const param = u.searchParams.get('join');
        if (param) return param.trim();
        const seg = u.pathname.split('/').filter(Boolean).pop();
        if (seg) return seg.trim();
      }
    } catch {
      // treat as raw meeting code
    }
    return trimmed;
  }

  function handleJoinSubmit(e: React.FormEvent) {
    e.preventDefault();
    const code = extractMeetingCode(joinCodeInput);
    if (!code) return;
    setJoinCodeInput('');
    setJoinTargetCode(code);
  }

  if (booting) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">
        Loading DMeetly workspace...
      </div>
    );
  }

  // Active Video Conference Room
  if (activeRoomSession) {
    return (
      <MeetingRoom
        joinData={activeRoomSession.joinData}
        currentUser={user}
        initialDevices={activeRoomSession.devices}
        onLeave={() => {
          setActiveRoomSession(null);
          setJoinTargetCode(null);
          window.history.replaceState({}, '', '/');
          if (user) loadWorkspaceData();
        }}
      />
    );
  }

  // Pre-Join Device Check & Lobby
  if (joinTargetCode) {
    return (
      <PreJoinScreen
        meetingCodeOrId={joinTargetCode}
        currentUser={user}
        onCancel={() => {
          setJoinTargetCode(null);
          window.history.replaceState({}, '', '/');
        }}
        onAdmitted={(joinData, devices) => {
          setActiveRoomSession({ joinData, devices });
        }}
      />
    );
  }

  // Unauthenticated Sign-In / Registration
  if (!user) {
    return (
      <AuthScreen
        onAuthenticated={(u) => {
          setUser(u);
          loadWorkspaceData();
        }}
        onJoinByCode={(code) => setJoinTargetCode(extractMeetingCode(code))}
      />
    );
  }

  const upcomingMeetings = meetings.filter((m) => m.status === 'SCHEDULED' || m.status === 'ACTIVE');
  const pastMeetings = meetings.filter((m) => m.status === 'ENDED' || m.status === 'CANCELLED').slice(0, 5);
  const recentRecordings = recordings.slice(0, 4);

  const navItems: Array<{ id: NavSection; label: string; icon: React.ReactNode }> = [
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'meetings', label: 'Meetings', icon: <History className="w-4 h-4" /> },
    { id: 'recordings', label: 'Recordings', icon: <Film className="w-4 h-4" /> },
    { id: 'profile', label: 'Profile', icon: <UserIcon className="w-4 h-4" /> },
    ...(user.role === 'ADMIN'
      ? [{ id: 'admin' as const, label: 'Admin', icon: <Shield className="w-4 h-4" /> }]
      : []),
  ];

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="w-full lg:w-64 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col justify-between shrink-0">
        <div>
          <div className="h-16 px-5 border-b border-slate-200 flex items-center gap-2.5">
            <img
              src="/dmeetly-logo.png"
              alt="DMeetly"
              className="w-8 h-8 rounded-lg object-cover border border-slate-200 shrink-0"
            />
            <span className="font-display text-base font-semibold text-slate-900 whitespace-nowrap">
              DMeetly
            </span>
          </div>

          <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  section === item.id
                    ? 'bg-[#EEF4FA] text-[#155A96]'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </nav>
        </div>

        <div className="hidden lg:block p-4 border-t border-slate-200 space-y-3">
          <div className="text-xs">
            <p className="font-medium text-slate-900 truncate">{user.fullName}</p>
            <p className="text-slate-500 truncate">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="min-h-16 py-2 px-4 sm:px-6 bg-white border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="text-sm text-slate-500 truncate min-w-0">
            Workspace / <span className="font-medium text-slate-900 capitalize">{section}</span>
          </div>
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setCreateDialog({ open: true, mode: 'scheduled' })}
              className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-md whitespace-nowrap shrink-0"
            >
              <Calendar className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Schedule</span>
            </button>
            <button
              type="button"
              onClick={() => setCreateDialog({ open: true, mode: 'instant' })}
              className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 text-xs font-medium text-white bg-[#155A96] hover:bg-[#114878] rounded-md whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Meeting</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              title="Sign Out"
              aria-label="Sign Out"
              className="lg:hidden inline-flex items-center justify-center p-2 text-slate-600 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-6xl w-full mx-auto">
          {section === 'dashboard' && (
            <div className="space-y-8">
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
                  <div>
                    <h1 className="font-display text-2xl font-semibold text-slate-900">
                      Welcome, {user.fullName}
                    </h1>
                    <p className="text-sm text-slate-500 mt-1 max-w-xl">
                      Launch an instant room, schedule a conference, or enter a meeting ID to join up to 10 participants.
                    </p>
                  </div>

                  <div className="mt-6 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setCreateDialog({ open: true, mode: 'instant' })}
                      className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#155A96] hover:bg-[#114878] rounded-md whitespace-nowrap shrink-0"
                    >
                      <Video className="w-4 h-4" />
                      <span>Create Instant Meeting</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCreateDialog({ open: true, mode: 'scheduled' })}
                      className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0"
                    >
                      <Calendar className="w-4 h-4" />
                      <span>Schedule Meeting</span>
                    </button>
                  </div>
                </div>

                <form
                  onSubmit={handleJoinSubmit}
                  className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between"
                >
                  <div>
                    <h2 className="font-display text-base font-semibold text-slate-900">
                      Join a Meeting
                    </h2>
                    <p className="text-xs text-slate-500 mt-1">
                      Paste a meeting ID (MRD-XXXX-XXXX) or full invitation URL.
                    </p>
                  </div>

                  <div className="mt-5 flex items-center gap-2">
                    <input
                      type="text"
                      value={joinCodeInput}
                      onChange={(e) => setJoinCodeInput(e.target.value)}
                      placeholder="MRD-XXXX-XXXX or invite link"
                      className="flex-1 px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#155A96]"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#155A96] hover:bg-[#114878] rounded-md whitespace-nowrap shrink-0"
                    >
                      <span>Join</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </form>
              </section>

              <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                    <h2 className="font-display text-base font-semibold text-slate-900">
                      Active & Upcoming Meetings
                    </h2>
                    <button
                      type="button"
                      onClick={() => setSection('meetings')}
                      className="text-xs font-medium text-[#155A96] hover:underline"
                    >
                      View all
                    </button>
                  </div>
                  <div className="divide-y divide-slate-200">
                    {upcomingMeetings.length === 0 ? (
                      <div className="p-8 text-center space-y-2">
                        <p className="text-sm font-medium text-slate-800">No active or upcoming meetings</p>
                        <p className="text-xs text-slate-500">
                          Create an instant room or schedule one to collaborate with your team.
                        </p>
                      </div>
                    ) : (
                      upcomingMeetings.slice(0, 5).map((m) => (
                        <div key={m.id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-900 truncate">{m.title}</p>
                            <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                              {m.meetingCode} · {m.status} · {m.activeParticipantCount ?? 0}/{m.maxParticipants}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setJoinTargetCode(m.meetingCode)}
                            className="px-3 py-1.5 text-xs font-medium text-white bg-[#155A96] hover:bg-[#114878] rounded-md whitespace-nowrap shrink-0"
                          >
                            Enter Room
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                    <h2 className="font-display text-base font-semibold text-slate-900">
                      Recent Recordings
                    </h2>
                    <button
                      type="button"
                      onClick={() => setSection('recordings')}
                      className="text-xs font-medium text-[#155A96] hover:underline"
                    >
                      Open library
                    </button>
                  </div>
                  <div className="divide-y divide-slate-200">
                    {recentRecordings.length === 0 ? (
                      <div className="p-8 text-center space-y-2">
                        <p className="text-sm font-medium text-slate-800">No recordings recorded yet</p>
                        <p className="text-xs text-slate-500">
                          Authorized hosts can record meetings directly from the conference room toolbar.
                        </p>
                      </div>
                    ) : (
                      recentRecordings.map((rec) => (
                        <div key={rec.id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-900 truncate">
                              {rec.meetingTitle || 'Meeting Recording'}
                            </p>
                            <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                              {rec.status} · {new Date(rec.startedAt).toLocaleString()}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setSection('recordings')}
                            className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0"
                          >
                            Inspect
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </section>

              {pastMeetings.length > 0 && (
                <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                    <h2 className="font-display text-base font-semibold text-slate-900">
                      Recent Meeting History
                    </h2>
                    <button
                      type="button"
                      onClick={() => setSection('meetings')}
                      className="text-xs font-medium text-[#155A96] hover:underline"
                    >
                      Full history
                    </button>
                  </div>
                  <div className="divide-y divide-slate-200">
                    {pastMeetings.map((m) => (
                      <div key={m.id} className="px-5 py-3 flex items-center justify-between gap-4 text-sm">
                        <div>
                          <p className="font-medium text-slate-900">{m.title}</p>
                          <p className="text-xs text-slate-500 font-mono">
                            {m.meetingCode} · Ended {m.endedAt ? new Date(m.endedAt).toLocaleString() : '—'}
                          </p>
                        </div>
                        <span className="text-xs text-slate-500 tabular-nums">
                          {m.totalParticipantCount ?? 0} attendees · {m.recordingCount ?? 0} recordings
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}

          {section === 'meetings' && (
            <MeetingHistoryView
              meetings={meetings}
              currentUser={user}
              onJoinMeeting={(code) => setJoinTargetCode(code)}
              onRefresh={loadWorkspaceData}
            />
          )}

          {section === 'recordings' && <RecordingsLibraryView currentUser={user} />}

          {section === 'profile' && (
            <ProfileView
              currentUser={user}
              onUpdated={(updated) => {
                setUser(updated);
                localStorage.setItem('meridian_user', JSON.stringify(updated));
              }}
            />
          )}

          {section === 'admin' && user.role === 'ADMIN' && <AdminDashboardView />}
        </main>
      </div>

      <CreateMeetingDialog
        open={createDialog.open}
        initialMode={createDialog.mode}
        onClose={() => setCreateDialog((d) => ({ ...d, open: false }))}
        onCreated={(meeting, enterImmediately) => {
          loadWorkspaceData();
          if (enterImmediately) {
            setJoinTargetCode(meeting.meetingCode);
          }
        }}
      />
    </div>
  );
}
