'use client';

import React, { useState } from 'react';
import { LiveKitRoomView } from '../components/LiveKitRoomView';

export default function DMeetlyHomePage() {
  const [meetingCode, setMeetingCode] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [roomSession, setRoomSession] = useState<{
    meetingId: string;
    title: string;
    token: string;
    serverUrl: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const apiBase = process.env.NEXT_PUBLIC_API_URL || '/api/v1';

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch(`${apiBase}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.message || 'Login failed');
      return;
    }
    setAccessToken(data.accessToken);
  }

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    if (!accessToken || !meetingCode.trim()) return;
    setError(null);
    const res = await fetch(`${apiBase}/meetings/${encodeURIComponent(meetingCode.trim())}/join`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({}),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.message || 'Unable to join meeting');
      return;
    }
    setRoomSession({
      meetingId: data.meeting.id,
      title: data.meeting.title,
      token: data.media.livekitToken,
      serverUrl: data.media.livekitUrl || process.env.NEXT_PUBLIC_LIVEKIT_URL || '',
    });
  }

  if (roomSession && accessToken) {
    return (
      <LiveKitRoomView
        meetingId={roomSession.meetingId}
        meetingTitle={roomSession.title}
        token={roomSession.token}
        serverUrl={roomSession.serverUrl}
        accessToken={accessToken}
        onDisconnected={() => setRoomSession(null)}
      />
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8 space-y-6">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">DMeetly</h1>
          <p className="text-sm text-slate-500 mt-1">Self-hosted enterprise video conferencing</p>
        </div>

        {error && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded p-3">{error}</p>}

        {!accessToken ? (
          <form onSubmit={handleLogin} className="space-y-4">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
            <button type="submit" className="w-full py-2.5 text-sm font-medium text-white bg-[#155A96] rounded-md">
              Sign In
            </button>
          </form>
        ) : (
          <form onSubmit={handleJoin} className="space-y-4">
            <input
              type="text"
              required
              value={meetingCode}
              onChange={(e) => setMeetingCode(e.target.value)}
              placeholder="Meeting Code (e.g. MRD-XXXX-XXXX)"
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
            />
            <button type="submit" className="w-full py-2.5 text-sm font-medium text-white bg-[#155A96] rounded-md">
              Join Meeting Room
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
