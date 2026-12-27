'use client';

import React, { useEffect, useState } from 'react';
import { LiveKitRoom, GridLayout, ParticipantTile, RoomAudioRenderer, ControlBar } from '@livekit/components-react';
import { io, type Socket } from 'socket.io-client';

interface LiveKitRoomViewProps {
  meetingId: string;
  meetingTitle: string;
  token: string;
  serverUrl: string;
  accessToken: string;
  onDisconnected: () => void;
}

export const LiveKitRoomView: React.FC<LiveKitRoomViewProps> = ({
  meetingId,
  meetingTitle,
  token,
  serverUrl,
  accessToken,
  onDisconnected,
}) => {
  const [messages, setMessages] = useState<Array<{ id: string; senderName: string; content: string; createdAt: string }>>([]);
  const [draft, setDraft] = useState('');
  const [socket, setSocket] = useState<Socket | null>(null);

  useEffect(() => {
    const apiBase = process.env.NEXT_PUBLIC_API_URL || '/api/v1';
    fetch(`${apiBase}/meetings/${meetingId}/messages`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
      .then((r) => r.json())
      .then((d) => setMessages(d.messages || []))
      .catch(() => undefined);

    const s = io(process.env.NEXT_PUBLIC_WS_URL || '', {
      path: '/socket.io',
      auth: { token: accessToken },
    });
    s.on('chat:message', (msg) => {
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
    });
    setSocket(s);
    return () => {
      s.disconnect();
    };
  }, [meetingId, accessToken]);

  function sendChat(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.trim() || !socket) return;
    socket.emit('chat:send', { meetingId, content: draft.trim() });
    setDraft('');
  }

  return (
    <div className="h-screen bg-[#0B111A] text-slate-100 flex flex-col">
      <header className="h-14 px-6 border-b border-slate-800 bg-[#0F172A] flex items-center justify-between">
        <span className="font-semibold text-white">{meetingTitle}</span>
        <span className="text-xs text-slate-400">Self-Hosted LiveKit SFU</span>
      </header>
      <div className="flex-1 flex min-h-0">
        <div className="flex-1 flex flex-col min-w-0">
          <LiveKitRoom
            video
            audio
            token={token}
            serverUrl={serverUrl}
            onDisconnected={onDisconnected}
            className="flex-1 flex flex-col"
          >
            <GridLayout tracks={[]} className="flex-1 p-4">
              <ParticipantTile />
            </GridLayout>
            <RoomAudioRenderer />
            <ControlBar />
          </LiveKitRoom>
        </div>
        <aside className="w-80 border-l border-slate-800 bg-[#0F172A] flex flex-col">
          <div className="px-4 py-3 border-b border-slate-800 text-xs font-semibold">Meeting Chat</div>
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {messages.map((m) => (
              <div key={m.id} className="text-sm">
                <p className="text-xs font-semibold text-slate-300">{m.senderName}</p>
                <p className="text-slate-100">{m.content}</p>
              </div>
            ))}
          </div>
          <form onSubmit={sendChat} className="p-3 border-t border-slate-800 flex gap-2">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Message..."
              className="flex-1 px-3 py-1.5 text-sm bg-slate-900 border border-slate-700 rounded"
            />
            <button type="submit" className="px-3 py-1.5 text-xs bg-[#155A96] text-white rounded">
              Send
            </button>
          </form>
        </aside>
      </div>
    </div>
  );
};
