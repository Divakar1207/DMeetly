import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Camera,
  CameraOff,
  Clock,
  Mic,
  MicOff,
  Users,
} from 'lucide-react';
import { io } from 'socket.io-client';
import { api } from '../lib/api';
import type { JoinMeetingResponse, Meeting, User } from '../types/api';

interface PreJoinScreenProps {
  meetingCodeOrId: string;
  currentUser: User | null;
  onCancel: () => void;
  onAdmitted: (
    joinData: JoinMeetingResponse,
    devicePrefs: {
      audioEnabled: boolean;
      videoEnabled: boolean;
      audioDeviceId: string;
      videoDeviceId: string;
    },
  ) => void;
}

export const PreJoinScreen: React.FC<PreJoinScreenProps> = ({
  meetingCodeOrId,
  currentUser,
  onCancel,
  onAdmitted,
}) => {
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [guestName, setGuestName] = useState('');
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [videoEnabled, setVideoEnabled] = useState(true);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedAudioId, setSelectedAudioId] = useState('');
  const [selectedVideoId, setSelectedVideoId] = useState('');
  const [micLevel, setMicLevel] = useState(0);
  const [deviceWarning, setDeviceWarning] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [waitingState, setWaitingState] = useState<JoinMeetingResponse | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .getMeeting(meetingCodeOrId)
      .then((res) => {
        if (!active) return;
        setMeeting(res.meeting);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load meeting.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [meetingCodeOrId]);

  useEffect(() => {
    let cancelled = false;
    let audioCtx: AudioContext | null = null;
    let rafId = 0;

    async function setupPreview() {
      try {
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
        }
        const constraints: MediaStreamConstraints = {
          audio: audioEnabled
            ? selectedAudioId
              ? { deviceId: { exact: selectedAudioId } }
              : true
            : false,
          video: videoEnabled
            ? selectedVideoId
              ? { deviceId: { exact: selectedVideoId }, width: { ideal: 1280 }, height: { ideal: 720 } }
              : { width: { ideal: 1280 }, height: { ideal: 720 } }
            : false,
        };
        if (!constraints.audio && !constraints.video) {
          streamRef.current = null;
          if (videoRef.current) videoRef.current.srcObject = null;
          setMicLevel(0);
          return;
        }
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
        setDeviceWarning(null);

        const devices = await navigator.mediaDevices.enumerateDevices();
        setAudioDevices(devices.filter((d) => d.kind === 'audioinput'));
        setVideoDevices(devices.filter((d) => d.kind === 'videoinput'));

        if (audioEnabled && stream.getAudioTracks().length > 0) {
          audioCtx = new AudioContext();
          const source = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          const dataArray = new Uint8Array(analyser.frequencyBinCount);
          const tick = () => {
            analyser.getByteFrequencyData(dataArray);
            const avg = dataArray.reduce((a, b) => a + b, 0) / dataArray.length;
            setMicLevel(Math.min(100, Math.round((avg / 90) * 100)));
            rafId = requestAnimationFrame(tick);
          };
          tick();
        } else {
          setMicLevel(0);
        }
      } catch {
        setDeviceWarning('Camera or microphone permission unavailable. You can still join with audio/video muted.');
      }
    }

    setupPreview();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      audioCtx?.close().catch(() => undefined);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [audioEnabled, videoEnabled, selectedAudioId, selectedVideoId]);

  useEffect(() => {
    if (!waitingState) return;
    const socket = io({
      path: '/socket.io',
      auth: { participantToken: waitingState.participantSessionToken },
    });

    socket.on('participant:admitted', (payload: { livekitToken?: string | null }) => {
      const updated: JoinMeetingResponse = {
        ...waitingState,
        participant: { ...waitingState.participant, admissionStatus: 'ADMITTED' },
        media: {
          ...waitingState.media,
          livekitToken: payload.livekitToken ?? waitingState.media.livekitToken,
        },
      };
      socket.disconnect();
      onAdmitted(updated, {
        audioEnabled,
        videoEnabled,
        audioDeviceId: selectedAudioId,
        videoDeviceId: selectedVideoId,
      });
    });

    socket.on('participant:rejected', () => {
      socket.disconnect();
      setWaitingState(null);
      setError('The meeting host declined your request to join.');
    });

    return () => {
      socket.disconnect();
    };
  }, [waitingState, audioEnabled, videoEnabled, selectedAudioId, selectedVideoId, onAdmitted]);

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    if (!meeting) return;
    setError(null);
    setJoining(true);

    try {
      let clientSessionId = sessionStorage.getItem('meridian_client_session_id');
      if (!clientSessionId) {
        clientSessionId = crypto.randomUUID();
        sessionStorage.setItem('meridian_client_session_id', clientSessionId);
      }
      const res = await api.joinMeeting(meeting.id, {
        guestName: currentUser ? undefined : guestName.trim(),
        clientSessionId,
      });

      if (res.participant.admissionStatus === 'WAITING') {
        setWaitingState(res);
      } else {
        streamRef.current?.getTracks().forEach((t) => t.stop());
        onAdmitted(res, {
          audioEnabled,
          videoEnabled,
          audioDeviceId: selectedAudioId,
          videoDeviceId: selectedVideoId,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to enter meeting.');
    } finally {
      setJoining(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="border-b border-slate-200 bg-white px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
          <span className="text-slate-300">/</span>
          <div className="flex items-center gap-2">
            <img
              src="/dmeetly-logo.png"
              alt="DMeetly"
              className="w-6 h-6 rounded-md object-cover border border-slate-200 shrink-0"
            />
            <span className="font-display font-semibold text-slate-900">DMeetly</span>
          </div>
        </div>
        {meeting && (
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {meeting.meetingCode} · {meeting.activeParticipantCount ?? 0}/{meeting.maxParticipants} active
          </div>
        )}
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        {loading ? (
          <div className="w-full max-w-4xl bg-white border border-slate-200 rounded-xl p-8 text-sm text-slate-500">
            Verifying meeting room and device availability...
          </div>
        ) : error && !meeting ? (
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8 space-y-4">
            <div className="flex items-center gap-2 text-red-700 font-medium">
              <AlertCircle className="w-5 h-5" />
              <span>Meeting Unavailable</span>
            </div>
            <p className="text-sm text-slate-600">{error}</p>
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2 text-sm font-medium text-white bg-[#155A96] rounded-md"
            >
              Return to Dashboard
            </button>
          </div>
        ) : meeting ? (
          <div className="w-full max-w-4xl bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
            <div className="lg:col-span-7 bg-[#0B111A] p-6 flex flex-col justify-between">
              <div className="relative aspect-video bg-[#131C29] border border-slate-800 rounded-lg overflow-hidden flex items-center justify-center">
                {videoEnabled ? (
                  <video
                    ref={videoRef}
                    autoPlay
                    muted
                    playsInline
                    className="w-full h-full object-cover scale-x-[-1]"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-2 text-slate-400">
                    <CameraOff className="w-8 h-8" />
                    <span className="text-sm">Camera is turned off</span>
                  </div>
                )}
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAudioEnabled((v) => !v)}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border transition-colors ${
                      audioEnabled
                        ? 'bg-slate-800 text-white border-slate-700 hover:bg-slate-700'
                        : 'bg-red-600 text-white border-red-600 hover:bg-red-700'
                    }`}
                  >
                    {audioEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                    <span>{audioEnabled ? 'Mic On' : 'Mic Muted'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setVideoEnabled((v) => !v)}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border transition-colors ${
                      videoEnabled
                        ? 'bg-slate-800 text-white border-slate-700 hover:bg-slate-700'
                        : 'bg-red-600 text-white border-red-600 hover:bg-red-700'
                    }`}
                  >
                    {videoEnabled ? <Camera className="w-4 h-4" /> : <CameraOff className="w-4 h-4" />}
                    <span>{videoEnabled ? 'Camera On' : 'Camera Off'}</span>
                  </button>
                </div>

                <div className="flex items-center gap-2 text-xs text-slate-300">
                  <span>Mic Input</span>
                  <div className="w-24 h-2 bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#1D6FB8] transition-all duration-75"
                      style={{ width: `${micLevel}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 p-6 flex flex-col justify-between">
              <div>
                <h1 className="font-display text-xl font-semibold text-slate-900 mb-1">
                  {meeting.title}
                </h1>
                <p className="text-xs text-slate-500 mb-4">
                  Hosted by {meeting.hostName} ·{' '}
                  <span className="tabular-nums">
                    {meeting.activeParticipantCount ?? 0} of {meeting.maxParticipants} seats occupied
                  </span>
                </p>

                {deviceWarning && (
                  <div className="mb-4 px-3 py-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md">
                    {deviceWarning}
                  </div>
                )}

                {error && (
                  <div className="mb-4 px-3 py-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md">
                    {error}
                  </div>
                )}

                {waitingState ? (
                  <div className="p-4 bg-[#EEF4FA] border border-[#D8E6F4] rounded-lg space-y-2">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#155A96]">
                      <Clock className="w-4 h-4" />
                      <span>Waiting for Host Admission</span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      You are in the authorization lobby for this meeting. Once the host admits you, your browser will enter the room automatically.
                    </p>
                  </div>
                ) : (
                  <form id="prejoin-form" onSubmit={handleJoin} className="space-y-4">
                    {currentUser ? (
                      <div className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-md text-sm">
                        Joining as <span className="font-medium text-slate-900">{currentUser.fullName}</span>
                      </div>
                    ) : (
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Your Display Name
                        </label>
                        <input
                          type="text"
                          required
                          minLength={2}
                          value={guestName}
                          onChange={(e) => setGuestName(e.target.value)}
                          placeholder="Enter your name"
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#155A96]"
                        />
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Microphone</label>
                      <select
                        value={selectedAudioId}
                        onChange={(e) => setSelectedAudioId(e.target.value)}
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                      >
                        <option value="">System Default Microphone</option>
                        {audioDevices.map((d, idx) => (
                          <option key={d.deviceId || idx} value={d.deviceId}>
                            {d.label || `Microphone ${idx + 1}`}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Camera</label>
                      <select
                        value={selectedVideoId}
                        onChange={(e) => setSelectedVideoId(e.target.value)}
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                      >
                        <option value="">System Default Camera</option>
                        {videoDevices.map((d, idx) => (
                          <option key={d.deviceId || idx} value={d.deviceId}>
                            {d.label || `Camera ${idx + 1}`}
                          </option>
                        ))}
                      </select>
                    </div>
                  </form>
                )}
              </div>

              <div className="pt-6 border-t border-slate-200 mt-6 flex items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 text-xs text-slate-500">
                  <Users className="w-3.5 h-3.5" />
                  <span>Max 10 participants</span>
                </div>
                {!waitingState && (
                  <button
                    type="submit"
                    form="prejoin-form"
                    disabled={joining || meeting.status === 'ENDED' || meeting.status === 'CANCELLED'}
                    className="px-5 py-2.5 text-sm font-medium text-white bg-[#155A96] hover:bg-[#114878] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    {meeting.status === 'ENDED'
                      ? 'Meeting Ended'
                      : joining
                        ? 'Joining...'
                        : 'Join Meeting'}
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : null}
      </main>
    </div>
  );
};
