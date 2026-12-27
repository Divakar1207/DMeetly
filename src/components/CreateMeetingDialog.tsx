import React, { useState } from 'react';
import { Calendar, Check, Copy, Video, X } from 'lucide-react';
import { api } from '../lib/api';
import type { Meeting } from '../types/api';

interface CreateMeetingDialogProps {
  open: boolean;
  initialMode: 'instant' | 'scheduled';
  onClose: () => void;
  onCreated: (meeting: Meeting, enterImmediately: boolean) => void;
}

export const CreateMeetingDialog: React.FC<CreateMeetingDialogProps> = ({
  open,
  initialMode,
  onClose,
  onCreated,
}) => {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [mode, setMode] = useState<'instant' | 'scheduled'>(initialMode);
  const [scheduledStart, setScheduledStart] = useState('');
  const [maxParticipants, setMaxParticipants] = useState(10);
  const [allowGuests, setAllowGuests] = useState(true);
  const [waitingRoomEnabled, setWaitingRoomEnabled] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdMeeting, setCreatedMeeting] = useState<Meeting | null>(null);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.createMeeting({
        title,
        description: description || undefined,
        instant: mode === 'instant',
        scheduledStartAt:
          mode === 'scheduled' && scheduledStart ? new Date(scheduledStart).toISOString() : null,
        maxParticipants,
        allowGuests,
        waitingRoomEnabled,
      });
      if (mode === 'instant') {
        onCreated(res.meeting, true);
        resetAndClose();
      } else {
        setCreatedMeeting(res.meeting);
        onCreated(res.meeting, false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create meeting.');
    } finally {
      setLoading(false);
    }
  }

  function resetAndClose() {
    setTitle('');
    setDescription('');
    setScheduledStart('');
    setCreatedMeeting(null);
    setError(null);
    onClose();
  }

  const shareUrl = createdMeeting
    ? `${window.location.origin}/?join=${encodeURIComponent(createdMeeting.meetingCode)}`
    : '';

  async function copyLink() {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="font-display text-base font-semibold text-slate-900">
            {createdMeeting ? 'Meeting Scheduled' : mode === 'instant' ? 'Start Instant Meeting' : 'Schedule Meeting'}
          </h2>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label="Close dialog"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {createdMeeting ? (
          <div className="p-6 space-y-5">
            <div>
              <p className="text-sm font-medium text-slate-900">{createdMeeting.title}</p>
              <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                Code: {createdMeeting.meetingCode} · Capacity: {createdMeeting.maxParticipants} participants
              </p>
            </div>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-md flex items-center justify-between gap-3">
              <span className="text-xs font-mono text-slate-700 truncate">{shareUrl}</span>
              <button
                type="button"
                onClick={copyLink}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy Link'}</span>
              </button>
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={resetAndClose}
                className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50"
              >
                Done
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = createdMeeting;
                  resetAndClose();
                  onCreated(target, true);
                }}
                className="px-4 py-2 text-sm font-medium text-white bg-[#155A96] hover:bg-[#114878] rounded-md"
              >
                Enter Pre-Join Room
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
              <button
                type="button"
                onClick={() => setMode('instant')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'instant' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                <Video className="w-3.5 h-3.5" />
                <span>Instant Meeting</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('scheduled')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'scheduled' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>Schedule for Later</span>
              </button>
            </div>

            {error && (
              <div className="px-3 py-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-md">
                {error}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Meeting Title</label>
              <input
                type="text"
                required
                minLength={2}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Weekly Engineering Sync"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#155A96]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Agenda / Notes (Optional)</label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Topics, links, or preparation notes"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#155A96]"
              />
            </div>

            {mode === 'scheduled' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Start Date & Time</label>
                <input
                  type="datetime-local"
                  required
                  value={scheduledStart}
                  onChange={(e) => setScheduledStart(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#155A96]"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Room Capacity (Max 10)
                </label>
                <select
                  value={maxParticipants}
                  onChange={(e) => setMaxParticipants(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#155A96]"
                >
                  {[2, 4, 6, 8, 10].map((num) => (
                    <option key={num} value={num}>
                      Up to {num} participants
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-2.5 pt-2">
                <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowGuests}
                    onChange={(e) => setAllowGuests(e.target.checked)}
                    className="rounded border-slate-300 text-[#155A96] focus:ring-[#155A96]"
                  />
                  <span>Allow controlled guest links</span>
                </label>
                <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={waitingRoomEnabled}
                    onChange={(e) => setWaitingRoomEnabled(e.target.checked)}
                    className="rounded border-slate-300 text-[#155A96] focus:ring-[#155A96]"
                  />
                  <span>Require host admission lobby</span>
                </label>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 flex justify-end gap-3">
              <button
                type="button"
                onClick={resetAndClose}
                className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading}
                className="px-5 py-2 text-sm font-medium text-white bg-[#155A96] hover:bg-[#114878] disabled:opacity-60 rounded-md whitespace-nowrap shrink-0"
              >
                {loading ? 'Creating...' : mode === 'instant' ? 'Create & Preview Devices' : 'Schedule Meeting'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
