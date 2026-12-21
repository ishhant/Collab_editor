import { useState, useEffect, useRef, useCallback } from 'react';
import type { ActiveUser } from '../pages/Room';

export type ConnectionQuality = 'idle' | 'good' | 'fair' | 'poor';

export interface VoiceSignalPayload {
  type: 'offer' | 'answer' | 'candidate';
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

interface PeerEntry {
  pc: RTCPeerConnection;
  audioEl: HTMLAudioElement;
  stream: MediaStream | null;
  analyser: AnalyserNode | null;
  source: MediaStreamAudioSourceNode | null;
  pendingCandidates: RTCIceCandidateInit[];
}

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' }
];

const computeRms = (analyser: AnalyserNode, buf: Uint8Array<ArrayBuffer>) => {
  analyser.getByteTimeDomainData(buf);
  let sum = 0;
  for (let i = 0; i < buf.length; i++) {
    const centered = buf[i] - 128;
    sum += centered * centered;
  }
  return Math.sqrt(sum / buf.length);
};

export const useVoiceChat = (
  socketRef: React.MutableRefObject<WebSocket | null>,
  selfId: string,
  activeUsers: ActiveUser[],
  onError: (msg: string) => void
) => {
  const [voiceJoined, setVoiceJoined] = useState(false);
  const [manualMuted, setManualMuted] = useState(true);
  const [pttActive, setPttActive] = useState(false);
  const [speakingUserIds, setSpeakingUserIds] = useState<Record<string, boolean>>({});
  const [connectionQuality, setConnectionQuality] = useState<ConnectionQuality>('idle');

  const localStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const localAnalyserRef = useRef<{ analyser: AnalyserNode; source: MediaStreamAudioSourceNode } | null>(null);
  const peersRef = useRef<Map<string, PeerEntry>>(new Map());
  const voiceJoinedRef = useRef(false);
  const effectiveMutedRef = useRef(true);
  const selfIdRef = useRef(selfId);

  selfIdRef.current = selfId;
  const effectiveMuted = manualMuted && !pttActive;
  effectiveMutedRef.current = effectiveMuted;
  voiceJoinedRef.current = voiceJoined;

  const sendVoiceState = useCallback((joined: boolean, muted: boolean) => {
    if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({
        type: 'voice_state',
        voiceJoined: joined,
        isMuted: muted
      }));
    }
  }, [socketRef]);

  const sendSignal = useCallback((targetId: string, signal: VoiceSignalPayload) => {
    if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({
        type: 'voice_signal',
        targetId,
        signal
      }));
    }
  }, [socketRef]);

  useEffect(() => {
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = voiceJoined && !effectiveMuted;
      });
    }
    if (voiceJoined) {
      sendVoiceState(true, effectiveMuted);
    }
  }, [voiceJoined, effectiveMuted, sendVoiceState]);

  const attachAnalyser = useCallback((stream: MediaStream) => {
    const ctx = audioCtxRef.current;
    if (!ctx) return { analyser: null, source: null };
    try {
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      return { analyser, source };
    } catch {
      return { analyser: null, source: null };
    }
  }, []);

  const cleanupPeer = useCallback((peerId: string) => {
    const entry = peersRef.current.get(peerId);
    if (!entry) return;
    try {
      entry.source?.disconnect();
    } catch {
    }
    entry.audioEl.srcObject = null;
    entry.audioEl.remove();
    entry.pc.close();
    peersRef.current.delete(peerId);
  }, []);

  const createPeer = useCallback((peerId: string) => {
    const existing = peersRef.current.get(peerId);
    if (existing) return existing;

    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const audioEl = document.createElement('audio');
    audioEl.autoplay = true;
    audioEl.setAttribute('playsinline', 'true');
    audioEl.style.display = 'none';
    document.body.appendChild(audioEl);

    const entry: PeerEntry = {
      pc,
      audioEl,
      stream: null,
      analyser: null,
      source: null,
      pendingCandidates: []
    };
    peersRef.current.set(peerId, entry);

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        pc.addTrack(track, localStreamRef.current!);
      });
    }

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        sendSignal(peerId, { type: 'candidate', candidate: e.candidate.toJSON() });
      }
    };

    pc.ontrack = (e) => {
      const stream = e.streams[0];
      if (!stream) return;
      entry.stream = stream;
      entry.audioEl.srcObject = stream;
      entry.audioEl.play().catch(() => {
      });
      if (!entry.analyser) {
        const { analyser, source } = attachAnalyser(stream);
        entry.analyser = analyser;
        entry.source = source;
      }
    };

    return entry;
  }, [attachAnalyser, sendSignal]);

  const handleSignal = useCallback(async (fromId: string, signal: VoiceSignalPayload) => {
    if (!voiceJoinedRef.current) return;
    const entry = createPeer(fromId);
    const { pc } = entry;

    try {
      if (signal.type === 'offer' && signal.sdp) {
        await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        for (const cand of entry.pendingCandidates) {
          await pc.addIceCandidate(new RTCIceCandidate(cand));
        }
        entry.pendingCandidates = [];
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendSignal(fromId, { type: 'answer', sdp: pc.localDescription!.toJSON() });
      } else if (signal.type === 'answer' && signal.sdp) {
        await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        for (const cand of entry.pendingCandidates) {
          await pc.addIceCandidate(new RTCIceCandidate(cand));
        }
        entry.pendingCandidates = [];
      } else if (signal.type === 'candidate' && signal.candidate) {
        if (pc.remoteDescription) {
          await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
        } else {
          entry.pendingCandidates.push(signal.candidate);
        }
      }
    } catch {
    }
  }, [createPeer, sendSignal]);

  const joinVoice = useCallback(async () => {
    if (voiceJoinedRef.current) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      onError('Microphone access requires HTTPS or localhost');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });

      stream.getAudioTracks().forEach((t) => {
        t.enabled = false;
      });
      localStreamRef.current = stream;

      const AudioContextCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!audioCtxRef.current && AudioContextCtor) {
        audioCtxRef.current = new AudioContextCtor();
      }
      if (audioCtxRef.current?.state === 'suspended') {
        await audioCtxRef.current.resume();
      }
      if (audioCtxRef.current) {
        const source = audioCtxRef.current.createMediaStreamSource(stream);
        const analyser = audioCtxRef.current.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        localAnalyserRef.current = { analyser, source };
      }

      setManualMuted(true);
      setPttActive(false);
      setVoiceJoined(true);
      setConnectionQuality('good');
      sendVoiceState(true, true);
    } catch {
      onError('Microphone permission denied');
    }
  }, [onError, sendVoiceState]);

  const leaveVoice = useCallback(() => {
    Array.from(peersRef.current.keys()).forEach(cleanupPeer);
    try {
      localAnalyserRef.current?.source.disconnect();
    } catch {
    }
    localAnalyserRef.current = null;
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    setVoiceJoined(false);
    setManualMuted(true);
    setPttActive(false);
    setSpeakingUserIds({});
    setConnectionQuality('idle');
    sendVoiceState(false, true);
  }, [cleanupPeer, sendVoiceState]);

  const toggleMute = useCallback(() => {
    setManualMuted((prev) => !prev);
  }, []);

  useEffect(() => {
    if (!voiceJoined || !selfId) return;

    const voicePeers = new Set(
      activeUsers.filter((u) => u.id !== selfId && u.voiceJoined).map((u) => u.id)
    );

    for (const existingId of Array.from(peersRef.current.keys())) {
      if (!voicePeers.has(existingId)) {
        cleanupPeer(existingId);
      }
    }

    for (const peerId of voicePeers) {
      if (!peersRef.current.has(peerId) && selfId < peerId) {
        const entry = createPeer(peerId);
        entry.pc.createOffer()
          .then((offer) => entry.pc.setLocalDescription(offer))
          .then(() => {
            if (entry.pc.localDescription) {
              sendSignal(peerId, { type: 'offer', sdp: entry.pc.localDescription.toJSON() });
            }
          })
          .catch(() => {
          });
      }
    }
  }, [voiceJoined, selfId, activeUsers, cleanupPeer, createPeer, sendSignal]);

  useEffect(() => {
    if (!voiceJoined) return;

    const buf = new Uint8Array(new ArrayBuffer(256));
    const interval = setInterval(() => {
      const nextSpeaking: Record<string, boolean> = {};
      const myId = selfIdRef.current;

      if (myId && !effectiveMutedRef.current && localAnalyserRef.current) {
        const rms = computeRms(localAnalyserRef.current.analyser, buf);
        if (rms > 6.5) nextSpeaking[myId] = true;
      }

      peersRef.current.forEach((entry, peerId) => {
        if (entry.analyser) {
          const rms = computeRms(entry.analyser, buf);
          if (rms > 6.5) nextSpeaking[peerId] = true;
        }
      });

      setSpeakingUserIds((prev) => {
        const prevKeys = Object.keys(prev);
        const nextKeys = Object.keys(nextSpeaking);
        if (prevKeys.length === nextKeys.length && nextKeys.every((k) => prev[k])) {
          return prev;
        }
        return nextSpeaking;
      });
    }, 120);

    return () => clearInterval(interval);
  }, [voiceJoined]);

  useEffect(() => {
    if (!voiceJoined) return;

    const statsInterval = setInterval(async () => {
      if (peersRef.current.size === 0) {
        setConnectionQuality('good');
        return;
      }

      let worst: ConnectionQuality = 'good';
      for (const entry of peersRef.current.values()) {
        if (entry.pc.connectionState === 'failed' || entry.pc.connectionState === 'disconnected') {
          worst = 'poor';
          continue;
        }
        try {
          const report = await entry.pc.getStats();
          report.forEach((stat) => {
            if (stat.type === 'candidate-pair' && stat.state === 'succeeded' && typeof stat.currentRoundTripTime === 'number') {
              if (stat.currentRoundTripTime > 0.35) worst = 'poor';
              else if (stat.currentRoundTripTime > 0.16 && worst === 'good') worst = 'fair';
            }
            if (stat.type === 'inbound-rtp' && stat.kind === 'audio') {
              const received = stat.packetsReceived || 0;
              const lost = stat.packetsLost || 0;
              const total = received + lost;
              if (total > 20) {
                const lossRate = lost / total;
                if (lossRate > 0.05) worst = 'poor';
                else if (lossRate > 0.015 && worst === 'good') worst = 'fair';
              }
            }
          });
        } catch {
        }
      }
      setConnectionQuality(worst);
    }, 2500);

    return () => clearInterval(statsInterval);
  }, [voiceJoined]);

  useEffect(() => {
    if (!voiceJoined) return;

    const isTextTarget = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      if (!el) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el.closest('.cm-editor'));
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !e.repeat) {
        if (e.altKey || !isTextTarget(e.target)) {
          if (e.altKey) e.preventDefault();
          else if (!isTextTarget(e.target) && (e.target as HTMLElement)?.tagName !== 'BUTTON') e.preventDefault();
          setPttActive(true);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setPttActive(false);
      }
    };

    const onBlur = () => setPttActive(false);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [voiceJoined]);

  useEffect(() => {
    return () => {
      Array.from(peersRef.current.keys()).forEach(cleanupPeer);
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, [cleanupPeer]);

  return {
    voiceJoined,
    isMuted: effectiveMuted,
    manualMuted,
    pttActive,
    speakingUserIds,
    connectionQuality,
    joinVoice,
    leaveVoice,
    toggleMute,
    handleSignal
  };
};
