import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Check,
  Copy,
  Disc,
  LogOut,
  MessageSquare,
  Mic,
  MicOff,
  MonitorOff,
  MonitorUp,
  PhoneOff,
  Send,
  Settings2,
  ShieldAlert,
  UserCheck,
  UserMinus,
  Users,
  UserX,
  VolumeX,
  Wifi,
} from 'lucide-react';
import { Room, RoomEvent, Track, type RemoteParticipant, type RemoteTrack } from 'livekit-client';
import { io, type Socket } from 'socket.io-client';
import { api } from '../lib/api';
import type {
  ChatMessage,
  JoinMeetingResponse,
  MeetingParticipant,
  User,
} from '../types/api';

interface MeetingRoomProps {
  joinData: JoinMeetingResponse;
  currentUser: User | null;
  initialDevices: {
    audioEnabled: boolean;
    videoEnabled: boolean;
    audioDeviceId: string;
    videoDeviceId: string;
  };
  onLeave: () => void;
}

interface RemotePeerTile {
  id: string; // socketId or participant identity
  participantId: string;
  displayName: string;
  role: 'HOST' | 'PARTICIPANT' | 'GUEST';
  audioEnabled: boolean;
  videoEnabled: boolean;
  screenSharing: boolean;
  speaking: boolean;
  cameraStream: MediaStream | null;
  screenStream: MediaStream | null;
}

const VideoTile: React.FC<{
  stream: MediaStream | null;
  muted?: boolean;
  mirrored?: boolean;
  displayName: string;
  role: string;
  audioEnabled: boolean;
  videoEnabled: boolean;
  speaking: boolean;
  isLocal?: boolean;
  compact?: boolean;
}> = ({
  stream,
  muted = false,
  mirrored = false,
  displayName,
  role,
  audioEnabled,
  videoEnabled,
  speaking,
  isLocal = false,
  compact = false,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (stream && el.srcObject !== stream) {
      el.srcObject = stream;
    } else if (!stream) {
      el.srcObject = null;
    }
  }, [stream]);

  const initials = displayName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  const hasVideoTrack = Boolean(stream && stream.getVideoTracks().some((t) => t.readyState === 'live') && videoEnabled);

  return (
    <div
      className={`relative bg-[#131C29] rounded-lg overflow-hidden border transition-colors flex items-center justify-center ${
        speaking ? 'border-[#3B82F6] ring-2 ring-[#155A96]' : 'border-slate-800'
      } ${compact ? 'h-32 w-52 shrink-0' : 'w-full h-full min-h-[180px]'}`}
    >
      {hasVideoTrack ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted={muted}
          className={`w-full h-full object-cover ${mirrored ? 'scale-x-[-1]' : ''}`}
        />
      ) : (
        <div className="flex flex-col items-center justify-center gap-2">
          <div className="w-14 h-14 rounded-full bg-[#1E293B] border border-slate-700 flex items-center justify-center text-lg font-display font-semibold text-slate-200">
            {initials || '?'}
          </div>
          {!videoEnabled && (
            <span className="text-xs text-slate-400">Camera off</span>
          )}
        </div>
      )}

      {/* Audio-only playback element when camera is off for remote peers */}
      {!hasVideoTrack && stream && !muted && (
        <audio
          autoPlay
          ref={(el) => {
            if (el && el.srcObject !== stream) el.srcObject = stream;
          }}
        />
      )}

      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-3 py-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-medium text-white truncate">
            {displayName}
            {isLocal ? ' (You)' : ''}
          </span>
          {role === 'HOST' && (
            <span className="text-[11px] text-blue-300 shrink-0">· Host</span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {!audioEnabled && <MicOff className="w-3.5 h-3.5 text-red-400" />}
          <Wifi className="w-3.5 h-3.5 text-emerald-400" />
        </div>
      </div>
    </div>
  );
};

export const MeetingRoom: React.FC<MeetingRoomProps> = ({
  joinData,
  currentUser,
  initialDevices,
  onLeave,
}) => {
  const { meeting, participant, participantSessionToken, media } = joinData;
  const isHost = participant.role === 'HOST' || currentUser?.role === 'ADMIN';

  const [audioEnabled, setAudioEnabled] = useState(initialDevices.audioEnabled);
  const [videoEnabled, setVideoEnabled] = useState(initialDevices.videoEnabled);
  const [screenSharing, setScreenSharing] = useState(false);
  const [localSpeaking, setLocalSpeaking] = useState(false);

  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);
  const [remotePeers, setRemotePeers] = useState<Record<string, RemotePeerTile>>({});
  const [dbParticipants, setDbParticipants] = useState<MeetingParticipant[]>([]);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [sidePanel, setSidePanel] = useState<'chat' | 'participants' | null>('chat');
  const [unreadChat, setUnreadChat] = useState(0);

  const [isRecording, setIsRecording] = useState(meeting.isRecordingActive);
  const [activeRecordingId, setActiveRecordingId] = useState<string | null>(null);
  const [recordingBusy, setRecordingBusy] = useState(false);

  const [elapsedSec, setElapsedSec] = useState(0);
  const [copiedLink, setCopiedLink] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<'connecting' | 'connected' | 'reconnecting'>('connecting');
  const [showDeviceMenu, setShowDeviceMenu] = useState(false);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedAudioId, setSelectedAudioId] = useState(initialDevices.audioDeviceId);
  const [selectedVideoId, setSelectedVideoId] = useState(initialDevices.videoDeviceId);

  const socketRef = useRef<Socket | null>(null);
  const pcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const localStreamRef = useRef<MediaStream | null>(null);
  const localScreenRef = useRef<MediaStream | null>(null);
  const livekitRoomRef = useRef<Room | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const chatBottomRef = useRef<HTMLDivElement | null>(null);

  // Duration timer
  useEffect(() => {
    const startMs = meeting.startedAt ? new Date(meeting.startedAt).getTime() : Date.now();
    const update = () => setElapsedSec(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [meeting.startedAt]);

  const formattedTime = useMemo(() => {
    const hrs = Math.floor(elapsedSec / 3600);
    const mins = Math.floor((elapsedSec % 3600) / 60);
    const secs = elapsedSec % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
  }, [elapsedSec]);

  const refreshParticipants = useCallback(async () => {
    try {
      const res = await api.getParticipants(meeting.id, participantSessionToken);
      setDbParticipants(res.participants);
    } catch {
      // ignore transient poll error
    }
  }, [meeting.id, participantSessionToken]);

  // Initial chat & participant history load
  useEffect(() => {
    api
      .getMessages(meeting.id, participantSessionToken)
      .then((res) => setMessages(res.messages))
      .catch(() => undefined);
    refreshParticipants();
  }, [meeting.id, participantSessionToken, refreshParticipants]);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sidePanel]);

  // Acquire local camera/microphone + active speaker monitor
  useEffect(() => {
    let cancelled = false;
    let audioCtx: AudioContext | null = null;
    let rafId = 0;

    async function initMedia() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: selectedAudioId ? { deviceId: { exact: selectedAudioId } } : true,
          video: selectedVideoId
            ? { deviceId: { exact: selectedVideoId }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        stream.getAudioTracks().forEach((t) => {
          t.enabled = audioEnabled;
        });
        stream.getVideoTracks().forEach((t) => {
          t.enabled = videoEnabled;
        });
        localStreamRef.current = stream;
        setLocalStream(stream);

        const devices = await navigator.mediaDevices.enumerateDevices();
        setAudioDevices(devices.filter((d) => d.kind === 'audioinput'));
        setVideoDevices(devices.filter((d) => d.kind === 'videoinput'));

        if (stream.getAudioTracks().length > 0) {
          audioCtx = new AudioContext();
          const source = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          const buf = new Uint8Array(analyser.frequencyBinCount);
          let lastSpeaking = false;
          const loop = () => {
            analyser.getByteFrequencyData(buf);
            const avg = buf.reduce((a, b) => a + b, 0) / buf.length;
            const isNowSpeaking = avg > 20 && stream.getAudioTracks().some((t) => t.enabled);
            if (isNowSpeaking !== lastSpeaking) {
              lastSpeaking = isNowSpeaking;
              setLocalSpeaking(isNowSpeaking);
              socketRef.current?.emit('speaker:active', { speaking: isNowSpeaking, level: avg });
            }
            rafId = requestAnimationFrame(loop);
          };
          loop();
        }
      } catch {
        setBannerError('Unable to access camera/microphone. Check browser permissions.');
      }
    }

    initMedia();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      audioCtx?.close().catch(() => undefined);
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    };
  }, [selectedAudioId, selectedVideoId]);

  // Attach tracks to existing peer connections when local stream becomes ready
  useEffect(() => {
    if (!localStream) return;
    for (const pc of pcsRef.current.values()) {
      const senders = pc.getSenders();
      for (const track of localStream.getTracks()) {
        const existing = senders.find((s) => s.track?.kind === track.kind);
        if (existing) {
          existing.replaceTrack(track).catch(() => undefined);
        } else {
          pc.addTrack(track, localStream);
        }
      }
    }
  }, [localStream]);

  // Socket.IO connection + WebRTC Mesh Signaling (when LiveKit SFU isn't configured)
  useEffect(() => {
    const socket = io({
      path: '/socket.io',
      auth: { participantToken: participantSessionToken },
      reconnectionAttempts: 10,
    });
    socketRef.current = socket;

    const createPeerConnection = (targetSocketId: string, initiator: boolean) => {
      let pc = pcsRef.current.get(targetSocketId);
      if (pc) return pc;

      pc = new RTCPeerConnection({ iceServers: media.iceServers });
      pcsRef.current.set(targetSocketId, pc);

      if (localStreamRef.current) {
        for (const track of localStreamRef.current.getTracks()) {
          pc.addTrack(track, localStreamRef.current);
        }
      }

      pc.onicecandidate = (evt) => {
        if (evt.candidate) {
          socket.emit('rtc:ice-candidate', { targetSocketId, candidate: evt.candidate });
        }
      };

      pc.ontrack = (evt) => {
        const incomingStream = evt.streams[0] || new MediaStream([evt.track]);
        setRemotePeers((prev) => {
          const existing = prev[targetSocketId];
          if (!existing) return prev;
          const isScreen = incomingStream.id !== existing.cameraStream?.id && existing.screenSharing;
          return {
            ...prev,
            [targetSocketId]: {
              ...existing,
              cameraStream: isScreen ? existing.cameraStream : incomingStream,
              screenStream: isScreen ? incomingStream : existing.screenStream,
            },
          };
        });
      };

      pc.onnegotiationneeded = async () => {
        if (!initiator) return;
        try {
          const offer = await pc!.createOffer();
          await pc!.setLocalDescription(offer);
          socket.emit('rtc:offer', { targetSocketId, sdp: pc!.localDescription });
        } catch {
          // ignore negotiation race
        }
      };

      return pc;
    };

    socket.on('connect', () => {
      setConnectionStatus('connected');
      socket.emit('media:state', {
        audioEnabled,
        videoEnabled,
        screenSharing: false,
      });
    });

    socket.on('disconnect', () => {
      setConnectionStatus('reconnecting');
    });

    socket.on('presence:snapshot', async (data: { peers: Array<{
      socketId: string;
      participantId: string;
      displayName: string;
      role: 'HOST' | 'PARTICIPANT' | 'GUEST';
      audioEnabled: boolean;
      videoEnabled: boolean;
      screenSharing: boolean;
    }> }) => {
      if (media.mode === 'livekit-sfu') return;
      const next: Record<string, RemotePeerTile> = {};
      for (const p of data.peers) {
        next[p.socketId] = {
          id: p.socketId,
          participantId: p.participantId,
          displayName: p.displayName,
          role: p.role,
          audioEnabled: p.audioEnabled,
          videoEnabled: p.videoEnabled,
          screenSharing: p.screenSharing,
          speaking: false,
          cameraStream: null,
          screenStream: null,
        };
      }
      setRemotePeers(next);
      refreshParticipants();

      for (const p of data.peers) {
        const pc = createPeerConnection(p.socketId, true);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit('rtc:offer', { targetSocketId: p.socketId, sdp: pc.localDescription });
      }
    });

    socket.on('presence:joined', (peer: {
      socketId: string;
      participantId: string;
      displayName: string;
      role: 'HOST' | 'PARTICIPANT' | 'GUEST';
      audioEnabled: boolean;
      videoEnabled: boolean;
      screenSharing: boolean;
    }) => {
      refreshParticipants();
      if (media.mode === 'livekit-sfu') return;
      setRemotePeers((prev) => ({
        ...prev,
        [peer.socketId]: {
          id: peer.socketId,
          participantId: peer.participantId,
          displayName: peer.displayName,
          role: peer.role,
          audioEnabled: peer.audioEnabled,
          videoEnabled: peer.videoEnabled,
          screenSharing: peer.screenSharing,
          speaking: false,
          cameraStream: null,
          screenStream: null,
        },
      }));
      createPeerConnection(peer.socketId, false);
    });

    socket.on('presence:updated', (update: {
      socketId: string;
      audioEnabled: boolean;
      videoEnabled: boolean;
      screenSharing: boolean;
    }) => {
      setRemotePeers((prev) => {
        const existing = prev[update.socketId];
        if (!existing) return prev;
        return {
          ...prev,
          [update.socketId]: {
            ...existing,
            audioEnabled: update.audioEnabled,
            videoEnabled: update.videoEnabled,
            screenSharing: update.screenSharing,
          },
        };
      });
    });

    socket.on('presence:left', (data: { socketId: string }) => {
      const pc = pcsRef.current.get(data.socketId);
      pc?.close();
      pcsRef.current.delete(data.socketId);
      setRemotePeers((prev) => {
        const copy = { ...prev };
        delete copy[data.socketId];
        return copy;
      });
      refreshParticipants();
    });

    socket.on('speaker:updated', (data: { socketId: string; speaking: boolean }) => {
      setRemotePeers((prev) => {
        const existing = prev[data.socketId];
        if (!existing) return prev;
        return { ...prev, [data.socketId]: { ...existing, speaking: data.speaking } };
      });
    });

    socket.on('rtc:offer', async (data: { fromSocketId: string; sdp: RTCSessionDescriptionInit }) => {
      if (media.mode === 'livekit-sfu') return;
      const pc = createPeerConnection(data.fromSocketId, false);
      await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      socket.emit('rtc:answer', { targetSocketId: data.fromSocketId, sdp: pc.localDescription });
    });

    socket.on('rtc:answer', async (data: { fromSocketId: string; sdp: RTCSessionDescriptionInit }) => {
      const pc = pcsRef.current.get(data.fromSocketId);
      if (pc) {
        await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
      }
    });

    socket.on('rtc:ice-candidate', async (data: { fromSocketId: string; candidate: RTCIceCandidateInit }) => {
      const pc = pcsRef.current.get(data.fromSocketId);
      if (pc && data.candidate) {
        await pc.addIceCandidate(new RTCIceCandidate(data.candidate)).catch(() => undefined);
      }
    });

    socket.on('chat:message', (msg: ChatMessage) => {
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
      setSidePanel((current) => {
        if (current !== 'chat') {
          setUnreadChat((c) => c + 1);
        }
        return current;
      });
    });

    socket.on('participant:waiting', () => {
      refreshParticipants();
    });

    socket.on('participants:changed', () => {
      refreshParticipants();
    });

    socket.on('host:mute-participant', (payload: { participantId: string }) => {
      if (payload.participantId === participant.id) {
        localStreamRef.current?.getAudioTracks().forEach((t) => {
          t.enabled = false;
        });
        setAudioEnabled(false);
        socket.emit('media:state', { audioEnabled: false });
        setBannerError('You were muted by the meeting host.');
      }
    });

    socket.on('participant:removed', () => {
      setBannerError('You have been removed from the meeting by the host.');
      setTimeout(() => onLeave(), 1500);
    });

    socket.on('recording:status', (payload: { isRecordingActive: boolean }) => {
      setIsRecording(payload.isRecordingActive);
      api
        .getMessages(meeting.id, participantSessionToken)
        .then((res) => setMessages(res.messages))
        .catch(() => undefined);
    });

    socket.on('meeting:ended', () => {
      setBannerError('The host has ended this meeting.');
      setTimeout(() => onLeave(), 1200);
    });

    return () => {
      socket.disconnect();
      for (const pc of pcsRef.current.values()) {
        pc.close();
      }
      pcsRef.current.clear();
    };
  }, [meeting.id, media.iceServers, media.mode, participant.id, participantSessionToken, onLeave, refreshParticipants]);

  // Self-hosted LiveKit SFU room connection (active when LIVEKIT_URL + key/secret are configured)
  useEffect(() => {
    if (media.mode !== 'livekit-sfu' || !media.livekitUrl || !media.livekitToken) {
      return;
    }

    const room = new Room({ adaptiveStream: true, dynacast: true });
    livekitRoomRef.current = room;

    const syncLiveKitParticipants = () => {
      const next: Record<string, RemotePeerTile> = {};
      room.remoteParticipants.forEach((rp: RemoteParticipant) => {
        const camPub = rp.getTrackPublication(Track.Source.Camera);
        const micPub = rp.getTrackPublication(Track.Source.Microphone);
        const screenPub = rp.getTrackPublication(Track.Source.ScreenShare);
        const camStream = new MediaStream();
        if (camPub?.track?.mediaStreamTrack) camStream.addTrack(camPub.track.mediaStreamTrack);
        if (micPub?.track?.mediaStreamTrack) camStream.addTrack(micPub.track.mediaStreamTrack);

        const scrStream = screenPub?.track?.mediaStreamTrack
          ? new MediaStream([screenPub.track.mediaStreamTrack])
          : null;

        next[rp.identity] = {
          id: rp.identity,
          participantId: rp.identity,
          displayName: rp.name || rp.identity,
          role: 'PARTICIPANT',
          audioEnabled: !micPub?.isMuted,
          videoEnabled: Boolean(camPub?.isSubscribed && !camPub?.isMuted),
          screenSharing: Boolean(scrStream),
          speaking: rp.isSpeaking,
          cameraStream: camStream.getTracks().length > 0 ? camStream : null,
          screenStream: scrStream,
        };
      });
      setRemotePeers(next);
    };

    room
      .on(RoomEvent.ParticipantConnected, syncLiveKitParticipants)
      .on(RoomEvent.ParticipantDisconnected, syncLiveKitParticipants)
      .on(RoomEvent.TrackSubscribed, (_track: RemoteTrack) => syncLiveKitParticipants())
      .on(RoomEvent.TrackUnsubscribed, syncLiveKitParticipants)
      .on(RoomEvent.TrackMuted, syncLiveKitParticipants)
      .on(RoomEvent.TrackUnmuted, syncLiveKitParticipants)
      .on(RoomEvent.ActiveSpeakersChanged, syncLiveKitParticipants);

    room
      .connect(media.livekitUrl, media.livekitToken)
      .then(async () => {
        await room.localParticipant.setCameraEnabled(videoEnabled);
        await room.localParticipant.setMicrophoneEnabled(audioEnabled);
        syncLiveKitParticipants();
      })
      .catch((err) => {
        setBannerError(err instanceof Error ? err.message : 'Failed to connect to self-hosted LiveKit SFU.');
      });

    return () => {
      room.disconnect();
      livekitRoomRef.current = null;
    };
  }, [media.mode, media.livekitUrl, media.livekitToken]);

  function toggleAudio() {
    const next = !audioEnabled;
    setAudioEnabled(next);
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    livekitRoomRef.current?.localParticipant.setMicrophoneEnabled(next).catch(() => undefined);
    socketRef.current?.emit('media:state', { audioEnabled: next });
  }

  function toggleVideo() {
    const next = !videoEnabled;
    setVideoEnabled(next);
    localStreamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = next;
    });
    livekitRoomRef.current?.localParticipant.setCameraEnabled(next).catch(() => undefined);
    socketRef.current?.emit('media:state', { videoEnabled: next });
  }

  async function toggleScreenShare() {
    if (screenSharing) {
      localScreenRef.current?.getTracks().forEach((t) => t.stop());
      localScreenRef.current = null;
      setLocalScreenStream(null);
      setScreenSharing(false);
      livekitRoomRef.current?.localParticipant.setScreenShareEnabled(false).catch(() => undefined);
      socketRef.current?.emit('media:state', { screenSharing: false });

      // Restore camera track on peer connections
      const camTrack = localStreamRef.current?.getVideoTracks()[0];
      if (camTrack) {
        for (const pc of pcsRef.current.values()) {
          const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
          sender?.replaceTrack(camTrack).catch(() => undefined);
        }
      }
      return;
    }

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      const screenTrack = displayStream.getVideoTracks()[0];
      localScreenRef.current = displayStream;
      setLocalScreenStream(displayStream);
      setScreenSharing(true);
      socketRef.current?.emit('media:state', { screenSharing: true });

      if (media.mode === 'livekit-sfu' && livekitRoomRef.current) {
        await livekitRoomRef.current.localParticipant.setScreenShareEnabled(true);
      } else if (screenTrack) {
        for (const pc of pcsRef.current.values()) {
          const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
          if (sender) {
            await sender.replaceTrack(screenTrack);
          } else {
            pc.addTrack(screenTrack, displayStream);
          }
        }
      }

      screenTrack.onended = () => {
        localScreenRef.current = null;
        setLocalScreenStream(null);
        setScreenSharing(false);
        socketRef.current?.emit('media:state', { screenSharing: false });
        const camTrack = localStreamRef.current?.getVideoTracks()[0];
        if (camTrack) {
          for (const pc of pcsRef.current.values()) {
            const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
            sender?.replaceTrack(camTrack).catch(() => undefined);
          }
        }
      };
    } catch {
      // User cancelled screen picker
    }
  }

  async function handleToggleRecording() {
    if (!isHost || recordingBusy) return;
    setRecordingBusy(true);
    setBannerError(null);
    try {
      if (!isRecording) {
        const res = await api.startRecording(meeting.id);
        setActiveRecordingId(res.recording.id);
        setIsRecording(true);

        // When running without external LiveKit Egress container, capture local composite stream via MediaRecorder
        if (media.mode !== 'livekit-sfu') {
          const recStream = new MediaStream();
          const sourceStream = localScreenRef.current || localStreamRef.current;
          sourceStream?.getVideoTracks().forEach((t) => recStream.addTrack(t));
          localStreamRef.current?.getAudioTracks().forEach((t) => recStream.addTrack(t));
          if (recStream.getTracks().length > 0) {
            recordedChunksRef.current = [];
            const recorder = new MediaRecorder(recStream, { mimeType: 'video/webm' });
            recorder.ondataavailable = (evt) => {
              if (evt.data.size > 0) recordedChunksRef.current.push(evt.data);
            };
            recorder.start(1000);
            mediaRecorderRef.current = recorder;
          }
        }
      } else {
        const stopRes = await api.stopRecording(meeting.id);
        const recId = activeRecordingId || stopRes.recording.id;
        setIsRecording(false);

        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          await new Promise<void>((resolve) => {
            mediaRecorderRef.current!.onstop = () => resolve();
            mediaRecorderRef.current!.stop();
          });
          const blob = new Blob(recordedChunksRef.current, { type: 'video/webm' });
          if (blob.size > 0 && recId) {
            await api.uploadRecordingBlob(meeting.id, recId, blob);
          }
          mediaRecorderRef.current = null;
          recordedChunksRef.current = [];
        }
        setActiveRecordingId(null);
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Recording operation failed.');
    } finally {
      setRecordingBusy(false);
    }
  }

  function handleSendChat(e: React.FormEvent) {
    e.preventDefault();
    const content = chatInput.trim();
    if (!content) return;
    setChatInput('');
    socketRef.current?.emit('chat:send', { content }, (ack: { ok: boolean; error?: string }) => {
      if (!ack?.ok) {
        setBannerError(ack?.error || 'Failed to deliver message.');
      }
    });
  }

  async function handleLeave() {
    await api.leaveMeeting(meeting.id, participant.id, participantSessionToken).catch(() => undefined);
    onLeave();
  }

  async function handleEndForAll() {
    if (!isHost) return;
    try {
      await api.endMeeting(meeting.id);
      onLeave();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to end meeting.');
    }
  }

  async function copyInvite() {
    const url = `${window.location.origin}/?join=${encodeURIComponent(meeting.meetingCode)}`;
    await navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  }

  const remoteList = Object.values(remotePeers);
  const remoteScreenPeer = remoteList.find((p) => p.screenSharing && (p.screenStream || p.cameraStream));
  const activeScreenStream = localScreenStream || remoteScreenPeer?.screenStream || remoteScreenPeer?.cameraStream || null;
  const activeScreenOwner = localScreenStream ? `${participant.displayName} (You)` : remoteScreenPeer?.displayName || null;

  useEffect(() => {
    if (screenVideoRef.current && activeScreenStream) {
      screenVideoRef.current.srcObject = activeScreenStream;
    }
  }, [activeScreenStream]);

  const totalTiles = 1 + remoteList.length;
  const gridColsClass =
    totalTiles === 1
      ? 'grid-cols-1 max-w-4xl mx-auto'
      : totalTiles === 2
        ? 'grid-cols-1 md:grid-cols-2'
        : totalTiles <= 4
          ? 'grid-cols-2'
          : totalTiles <= 6
            ? 'grid-cols-2 lg:grid-cols-3'
            : 'grid-cols-2 lg:grid-cols-4';

  const waitingParticipants = dbParticipants.filter((p) => p.admissionStatus === 'WAITING');
  const admittedParticipants = dbParticipants.filter((p) => p.admissionStatus === 'ADMITTED');

  return (
    <div className="h-screen bg-[#0B111A] text-slate-100 flex flex-col overflow-hidden">
      {/* Header */}
      <header className="h-14 px-4 sm:px-6 border-b border-slate-800 bg-[#0F172A] flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src="/dmeetly-logo.png"
            alt="DMeetly"
            className="w-7 h-7 rounded-md object-cover border border-slate-700 shrink-0"
          />
          <h1 className="font-display text-sm sm:text-base font-semibold text-white truncate">
            {meeting.title}
          </h1>
          <span className="hidden md:inline text-xs text-slate-400 font-mono tabular-nums whitespace-nowrap">
            {meeting.meetingCode} · {formattedTime} · {totalTiles}/{meeting.maxParticipants}
          </span>
          {isRecording && (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-red-950/80 border border-red-700/60 rounded text-xs font-medium text-red-200 whitespace-nowrap shrink-0">
              <Disc className="w-3.5 h-3.5 text-red-400" />
              <span>Recording</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {connectionStatus !== 'connected' && (
            <span className="hidden sm:inline text-xs text-amber-300 mr-2">
              Reconnecting...
            </span>
          )}
          <button
            type="button"
            onClick={copyInvite}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md whitespace-nowrap shrink-0"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedLink ? 'Invite Copied' : 'Copy Invite'}</span>
          </button>
          {isHost && (
            <button
              type="button"
              onClick={handleEndForAll}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-red-700 hover:bg-red-800 rounded-md whitespace-nowrap shrink-0"
            >
              <PhoneOff className="w-3.5 h-3.5" />
              <span>End for All</span>
            </button>
          )}
        </div>
      </header>

      {bannerError && (
        <div className="px-6 py-2 bg-amber-950/90 border-b border-amber-700/60 text-xs text-amber-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
            <span>{bannerError}</span>
          </div>
          <button type="button" onClick={() => setBannerError(null)} className="text-amber-300 hover:text-white">
            Dismiss
          </button>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Video Stage */}
        <main className="flex-1 p-4 flex flex-col gap-4 min-w-0 overflow-hidden">
          {activeScreenStream ? (
            <div className="flex-1 flex flex-col gap-3 min-h-0">
              <div className="flex-1 relative bg-black border border-slate-800 rounded-lg overflow-hidden flex items-center justify-center min-h-0">
                <video ref={screenVideoRef} autoPlay playsInline className="w-full h-full object-contain" />
                <div className="absolute top-3 left-3 px-3 py-1.5 bg-slate-900/90 border border-slate-700 rounded text-xs font-medium text-white flex items-center gap-2">
                  <MonitorUp className="w-3.5 h-3.5 text-[#3B82F6]" />
                  <span>{activeScreenOwner} is sharing screen</span>
                  {localScreenStream && (
                    <button
                      type="button"
                      onClick={toggleScreenShare}
                      className="ml-2 px-2 py-0.5 bg-red-600 hover:bg-red-700 rounded text-[11px] text-white"
                    >
                      Stop Sharing
                    </button>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-3 overflow-x-auto pb-1 shrink-0">
                <VideoTile
                  stream={localStream}
                  muted
                  mirrored
                  displayName={participant.displayName}
                  role={participant.role}
                  audioEnabled={audioEnabled}
                  videoEnabled={videoEnabled}
                  speaking={localSpeaking}
                  isLocal
                  compact
                />
                {remoteList.map((peer) => (
                  <VideoTile
                    key={peer.id}
                    stream={peer.cameraStream}
                    displayName={peer.displayName}
                    role={peer.role}
                    audioEnabled={peer.audioEnabled}
                    videoEnabled={peer.videoEnabled}
                    speaking={peer.speaking}
                    compact
                  />
                ))}
              </div>
            </div>
          ) : (
            <div className={`flex-1 grid ${gridColsClass} gap-3 auto-rows-fr min-h-0 w-full`}>
              <VideoTile
                stream={localStream}
                muted
                mirrored
                displayName={participant.displayName}
                role={participant.role}
                audioEnabled={audioEnabled}
                videoEnabled={videoEnabled}
                speaking={localSpeaking}
                isLocal
              />
              {remoteList.map((peer) => (
                <VideoTile
                  key={peer.id}
                  stream={peer.cameraStream}
                  displayName={peer.displayName}
                  role={peer.role}
                  audioEnabled={peer.audioEnabled}
                  videoEnabled={peer.videoEnabled}
                  speaking={peer.speaking}
                />
              ))}
            </div>
          )}
        </main>

        {/* Right Side Panel (Chat or Participants) */}
        {sidePanel && (
          <aside className="fixed inset-y-14 right-0 z-30 w-full sm:static sm:w-80 lg:w-96 border-l border-slate-800 bg-[#0F172A] flex flex-col shrink-0">
            <div className="h-12 px-4 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-1 p-1 bg-slate-900 rounded-md">
                <button
                  type="button"
                  onClick={() => {
                    setSidePanel('chat');
                    setUnreadChat(0);
                  }}
                  className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                    sidePanel === 'chat' ? 'bg-[#155A96] text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Meeting Chat
                </button>
                <button
                  type="button"
                  onClick={() => setSidePanel('participants')}
                  className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                    sidePanel === 'participants' ? 'bg-[#155A96] text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  People ({admittedParticipants.length || totalTiles})
                </button>
              </div>
              <button
                type="button"
                onClick={() => setSidePanel(null)}
                className="text-xs text-slate-400 hover:text-white"
              >
                Close
              </button>
            </div>

            {sidePanel === 'chat' ? (
              <>
                <div className="flex-1 overflow-y-auto p-4 space-y-3">
                  {messages.length === 0 ? (
                    <p className="text-xs text-slate-400 text-center py-8">
                      No messages yet. Start a conversation with participants in this meeting.
                    </p>
                  ) : (
                    messages.map((msg) =>
                      msg.messageType === 'SYSTEM' ? (
                        <div
                          key={msg.id}
                          className="px-3 py-2 bg-slate-900/90 border border-slate-800 rounded text-xs text-slate-300"
                        >
                          {msg.content}
                        </div>
                      ) : (
                        <div key={msg.id} className="space-y-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-200">{msg.senderName}</span>
                            <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                              {new Date(msg.createdAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                          <p className="text-sm text-slate-200 bg-slate-800/70 border border-slate-700/60 rounded-md px-3 py-2 break-words">
                            {msg.content}
                          </p>
                        </div>
                      ),
                    )
                  )}
                  <div ref={chatBottomRef} />
                </div>
                <form onSubmit={handleSendChat} className="p-3 border-t border-slate-800 flex items-center gap-2">
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Send a message to everyone..."
                    maxLength={2000}
                    className="flex-1 px-3 py-2 text-sm bg-slate-900 border border-slate-700 rounded-md text-white placeholder:text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#155A96]"
                  />
                  <button
                    type="submit"
                    aria-label="Send message"
                    className="p-2 bg-[#155A96] hover:bg-[#114878] text-white rounded-md shrink-0"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </>
            ) : (
              <div className="flex-1 overflow-y-auto p-4 space-y-5">
                {isHost && waitingParticipants.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold text-amber-300">
                      Waiting Room ({waitingParticipants.length})
                    </h3>
                    <div className="space-y-2">
                      {waitingParticipants.map((wp) => (
                        <div
                          key={wp.id}
                          className="p-2.5 bg-slate-900 border border-slate-800 rounded-md flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-white truncate">{wp.displayName}</p>
                            <p className="text-[11px] text-slate-400">{wp.role}</p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => api.admitParticipant(meeting.id, wp.id).then(refreshParticipants)}
                              title="Admit"
                              className="p-1.5 bg-[#155A96] hover:bg-[#114878] text-white rounded"
                            >
                              <UserCheck className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => api.rejectParticipant(meeting.id, wp.id).then(refreshParticipants)}
                              title="Decline"
                              className="p-1.5 bg-slate-800 hover:bg-red-700 text-slate-200 rounded"
                            >
                              <UserX className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-slate-400">
                    In Meeting ({admittedParticipants.length} / {meeting.maxParticipants})
                  </h3>
                  <div className="divide-y divide-slate-800 border border-slate-800 rounded-md bg-slate-900/50">
                    {admittedParticipants.map((ap) => {
                      const isSelf = ap.id === participant.id;
                      return (
                        <div key={ap.id} className="px-3 py-2.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-100 truncate">
                              {ap.displayName} {isSelf ? '(You)' : ''}
                            </p>
                            <p className="text-[11px] text-slate-400">
                              {ap.role} {ap.isMutedByHost ? '· Muted by host' : ''}
                            </p>
                          </div>
                          {isHost && !isSelf && ap.userId !== meeting.hostId && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => api.muteParticipant(meeting.id, ap.id).then(refreshParticipants)}
                                title="Mute participant"
                                className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded"
                              >
                                <VolumeX className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => api.removeParticipant(meeting.id, ap.id).then(refreshParticipants)}
                                title="Remove participant"
                                className="p-1.5 text-red-400 hover:text-red-200 hover:bg-red-950 rounded"
                              >
                                <UserMinus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Bottom Controls Toolbar */}
      <footer className="relative min-h-16 py-2 px-3 sm:px-6 border-t border-slate-800 bg-[#0F172A] flex flex-wrap items-center justify-between gap-2 sm:gap-4 shrink-0">
        {showDeviceMenu && (
          <div className="absolute bottom-20 left-3 sm:left-6 z-40 w-[calc(100vw-1.5rem)] max-w-80 bg-[#131C29] border border-slate-700 rounded-lg p-4 space-y-3 shadow-xl">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white">Audio & Video Devices</span>
              <button type="button" onClick={() => setShowDeviceMenu(false)} className="text-xs text-slate-400">
                Close
              </button>
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Microphone</label>
              <select
                value={selectedAudioId}
                onChange={(e) => setSelectedAudioId(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-700 rounded text-slate-100"
              >
                <option value="">System Default</option>
                {audioDevices.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `Mic ${i + 1}`}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Camera</label>
              <select
                value={selectedVideoId}
                onChange={(e) => setSelectedVideoId(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-700 rounded text-slate-100"
              >
                <option value="">System Default</option>
                {videoDevices.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `Camera ${i + 1}`}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowDeviceMenu((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white bg-slate-800/80 border border-slate-700 rounded-md whitespace-nowrap shrink-0"
          >
            <Settings2 className="w-4 h-4" />
            <span className="hidden md:inline">Devices</span>
          </button>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={toggleAudio}
            className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              audioEnabled
                ? 'bg-slate-800 text-white border-slate-700 hover:bg-slate-700'
                : 'bg-red-600 text-white border-red-600 hover:bg-red-700'
            }`}
          >
            {audioEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
            <span className="hidden sm:inline">{audioEnabled ? 'Mute' : 'Unmute'}</span>
          </button>

          <button
            type="button"
            onClick={toggleVideo}
            className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              videoEnabled
                ? 'bg-slate-800 text-white border-slate-700 hover:bg-slate-700'
                : 'bg-red-600 text-white border-red-600 hover:bg-red-700'
            }`}
          >
            {videoEnabled ? <Camera className="w-4 h-4" /> : <CameraOff className="w-4 h-4" />}
            <span className="hidden sm:inline">{videoEnabled ? 'Stop Video' : 'Start Video'}</span>
          </button>

          <button
            type="button"
            onClick={toggleScreenShare}
            className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              screenSharing
                ? 'bg-[#155A96] text-white border-[#1D6FB8]'
                : 'bg-slate-800 text-white border-slate-700 hover:bg-slate-700'
            }`}
          >
            {screenSharing ? <MonitorOff className="w-4 h-4" /> : <MonitorUp className="w-4 h-4" />}
            <span className="hidden sm:inline">{screenSharing ? 'Stop Share' : 'Share Screen'}</span>
          </button>

          {isHost && (
            <button
              type="button"
              disabled={recordingBusy}
              onClick={handleToggleRecording}
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                isRecording
                  ? 'bg-red-700 text-white border-red-600 hover:bg-red-800'
                  : 'bg-slate-800 text-white border-slate-700 hover:bg-slate-700'
              }`}
            >
              <Disc className="w-4 h-4" />
              <span className="hidden sm:inline">{isRecording ? 'Stop Recording' : 'Record'}</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setSidePanel((curr) => (curr === 'chat' ? null : 'chat'));
              setUnreadChat(0);
            }}
            className={`relative inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 ${
              sidePanel === 'chat'
                ? 'bg-[#155A96] text-white border-[#1D6FB8]'
                : 'bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700'
            }`}
          >
            <MessageSquare className="w-4 h-4" />
            <span className="hidden md:inline">Chat</span>
            {unreadChat > 0 && (
              <span className="ml-1 px-1.5 py-0.5 text-[10px] bg-blue-500 text-white rounded tabular-nums">
                {unreadChat}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSidePanel((curr) => (curr === 'participants' ? null : 'participants'))}
            className={`relative inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 ${
              sidePanel === 'participants'
                ? 'bg-[#155A96] text-white border-[#1D6FB8]'
                : 'bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700'
            }`}
          >
            <Users className="w-4 h-4" />
            <span className="hidden md:inline">People</span>
            {isHost && waitingParticipants.length > 0 && (
              <span className="ml-1 px-1.5 py-0.5 text-[10px] bg-amber-500 text-slate-950 rounded font-semibold tabular-nums">
                {waitingParticipants.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={handleLeave}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-md whitespace-nowrap shrink-0"
          >
            <LogOut className="w-4 h-4" />
            <span>Leave</span>
          </button>
        </div>
      </footer>
    </div>
  );
};
