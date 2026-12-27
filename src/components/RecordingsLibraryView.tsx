import React, { useEffect, useState } from 'react';
import { Download, Film, Play, Trash2, X } from 'lucide-react';
import { api } from '../lib/api';
import type { RecordingItem, User } from '../types/api';

interface RecordingsLibraryViewProps {
  currentUser: User;
}

function formatBytes(bytes: number | null): string {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDuration(sec: number | null): string {
  if (!sec) return '—';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

export const RecordingsLibraryView: React.FC<RecordingsLibraryViewProps> = ({ currentUser }) => {
  const [recordings, setRecordings] = useState<RecordingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [playerUrl, setPlayerUrl] = useState<string | null>(null);
  const [playerTitle, setPlayerTitle] = useState<string>('');

  const loadRecordings = () => {
    setLoading(true);
    api
      .listRecordings()
      .then((res) => {
        setRecordings(res.recordings);
        setError(null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load recordings.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadRecordings();
  }, []);

  async function handlePlay(rec: RecordingItem) {
    try {
      const signed = await api.signRecordingUrl(rec.id);
      setPlayerTitle(rec.meetingTitle || rec.meetingCode || 'Meeting Recording');
      setPlayerUrl(signed.signedUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate playback URL.');
    }
  }

  async function handleDownload(rec: RecordingItem) {
    try {
      const signed = await api.signRecordingUrl(rec.id);
      const a = document.createElement('a');
      a.href = `${signed.signedUrl}&download=1`;
      a.download = `dmeetly-recording-${rec.id.slice(0, 8)}.webm`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download recording.');
    }
  }

  async function handleDelete(rec: RecordingItem) {
    try {
      await api.deleteRecording(rec.id);
      setRecordings((prev) => prev.filter((item) => item.id !== rec.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete recording.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">Recordings</h1>
          <p className="text-sm text-slate-500 mt-1">
            Watch or download recordings from meetings you hosted or attended.
          </p>
        </div>
      </div>

      {error && (
        <div className="px-4 py-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg">
          {error}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-sm text-slate-500">Loading authorized recordings...</div>
        ) : recordings.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Film className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-medium text-slate-800">No recordings available yet</p>
            <p className="text-xs text-slate-500">
              Start a recording inside an active meeting as the host to save recordings here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <th className="py-3 px-4">Meeting</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Recorded</th>
                  <th className="py-3 px-4 text-right">Duration</th>
                  <th className="py-3 px-4 text-right">Size</th>
                  <th className="py-3 px-4">Retention Until</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {recordings.map((rec) => (
                  <tr key={rec.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{rec.meetingTitle || 'Meeting'}</p>
                      <p className="text-xs text-slate-500 font-mono">{rec.meetingCode || rec.meetingId.slice(0, 8)}</p>
                    </td>
                    <td className="py-3 px-4 text-xs font-medium text-slate-700">{rec.status}</td>
                    <td className="py-3 px-4 text-xs text-slate-600 tabular-nums">
                      {new Date(rec.startedAt).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right text-xs font-mono tabular-nums text-slate-700">
                      {formatDuration(rec.durationSeconds)}
                    </td>
                    <td className="py-3 px-4 text-right text-xs font-mono tabular-nums text-slate-700">
                      {formatBytes(rec.fileSizeBytes)}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 tabular-nums">
                      {rec.retentionUntil ? new Date(rec.retentionUntil).toLocaleDateString() : '—'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        {rec.status === 'COMPLETED' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handlePlay(rec)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-[#155A96] hover:bg-[#114878] rounded"
                            >
                              <Play className="w-3 h-3" />
                              <span>Play</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDownload(rec)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded"
                            >
                              <Download className="w-3 h-3" />
                              <span>Download</span>
                            </button>
                          </>
                        )}
                        {(currentUser.role === 'ADMIN' || rec.startedById === currentUser.id) && (
                          <button
                            type="button"
                            onClick={() => handleDelete(rec)}
                            title="Delete recording"
                            className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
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

      {playerUrl && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-3xl bg-[#0F172A] border border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-white">{playerTitle}</h2>
              <button
                type="button"
                onClick={() => setPlayerUrl(null)}
                className="p-1 text-slate-400 hover:text-white rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-black aspect-video">
              <video src={playerUrl} controls autoPlay className="w-full h-full" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
