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
  makingOffer: boolean;
  ignoreOffer: boolean;
  iceFailedNotified: boolean;
}

const DEFAULT_STUN_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' }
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

const describeMicError = (err: unknown): string => {
  if (err instanceof DOMException) {
    if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
      return 'No microphone detected on this device';
    }
    if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
      return 'Microphone is busy or blocked by another application';
    }
    if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
      return 'Microphone permission denied in browser settings';
    }
    if (err.name === 'SecurityError') {
      return 'Microphone access requires HTTPS or localhost';
    }
  }
  return 'Unable to access microphone';
};

export const useVoiceChat = (
  socketRef: React.MutableRefObject<WebSocket | null>,
  selfId: string,
  activeUsers: ActiveUser[],
  onError: (msg: string) => void,
  options?: { apiUrl?: string; token?: string | null }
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
  const prevSelfIdRef = useRef(selfId);
  const onErrorRef = useRef(onError);
  const autoplayBlockedRef = useRef(false);
  const iceServersRef = useRef<RTCIceServer[]>(DEFAULT_STUN_SERVERS);
  const hasTurnRef = useRef(false);
  const apiUrl = options?.apiUrl || '';
  const authToken = options?.token || null;

  const effectiveMuted = manualMuted && !pttActive;

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  const fetchIceServers = useCallback(async () => {
    if (!apiUrl || !authToken) {
      iceServersRef.current = DEFAULT_STUN_SERVERS;
      hasTurnRef.current = false;
      return;
    }

    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 3000);
    try {
      const res = await fetch(`${apiUrl}/api/voice/ice-servers`, {
        headers: { Authorization: `Bearer ${authToken}` },
        signal: controller.signal
      });
      if (!res.ok) return;
      const data = await res.json() as { iceServers?: RTCIceServer[]; hasTurn?: boolean };
      if (Array.isArray(data.iceServers) && data.iceServers.length > 0) {
        iceServersRef.current = data.iceServers;
        hasTurnRef.current = Boolean(data.hasTurn);
      }
    } catch {
      // Fall back to default STUN servers if TURN endpoint is unreachable
    } finally {
      window.clearTimeout(timeout);
    }
  }, [apiUrl, authToken]);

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
    voiceJoinedRef.current = voiceJoined;
    effectiveMutedRef.current = effectiveMuted;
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
      // Ignore WebAudio disconnect errors on torn-down streams
    }
    entry.pc.onicecandidate = null;
    entry.pc.ontrack = null;
    entry.pc.oniceconnectionstatechange = null;
    entry.pc.onconnectionstatechange = null;
    entry.audioEl.srcObject = null;
    entry.audioEl.remove();
    entry.pc.close();
    peersRef.current.delete(peerId);
  }, []);

  const retryBlockedPlayback = useCallback(() => {
    if (!autoplayBlockedRef.current) return;
    autoplayBlockedRef.current = false;
    peersRef.current.forEach((entry) => {
      if (entry.audioEl.srcObject && entry.audioEl.paused) {
        entry.audioEl.play().catch(() => {
          autoplayBlockedRef.current = true;
        });
      }
    });
  }, []);

  useEffect(() => {
    if (!voiceJoined) return;
    const onGesture = () => retryBlockedPlayback();
    window.addEventListener('pointerdown', onGesture);
    window.addEventListener('keydown', onGesture);
    return () => {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('keydown', onGesture);
    };
  }, [voiceJoined, retryBlockedPlayback]);

  const createPeer = useCallback((peerId: string) => {
    const existing = peersRef.current.get(peerId);
    if (existing) return existing;

    const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });
    const audioEl = document.createElement('audio');
    audioEl.autoplay = true;
    audioEl.muted = false;
    audioEl.volume = 1;
    audioEl.setAttribute('playsinline', 'true');
    audioEl.style.display = 'none';
    document.body.appendChild(audioEl);

    const entry: PeerEntry = {
      pc,
      audioEl,
      stream: null,
      analyser: null,
      source: null,
      pendingCandidates: [],
      makingOffer: false,
      ignoreOffer: false,
      iceFailedNotified: false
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

    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
        entry.iceFailedNotified = false;
        return;
      }
      if (pc.iceConnectionState === 'failed') {
        if (selfIdRef.current && selfIdRef.current < peerId) {
          try {
            pc.restartIce();
          } catch {
            // Ignore if browser does not allow restartIce in current state
          }
        }
        if (!entry.iceFailedNotified) {
          entry.iceFailedNotified = true;
          onErrorRef.current(
            hasTurnRef.current
              ? 'Voice connection blocked on this network — try rejoining voice'
              : 'Voice blocked across networks — add a TURN server on the backend'
          );
        }
      }
    };

    pc.ontrack = (e) => {
      const stream = e.streams?.[0] ?? new MediaStream([e.track]);
      entry.stream = stream;
      entry.audioEl.srcObject = stream;

      const attemptPlay = () => {
        entry.audioEl.play().catch((err) => {
          if (err instanceof DOMException && err.name === 'NotAllowedError') {
            if (!autoplayBlockedRef.current) {
              autoplayBlockedRef.current = true;
              onErrorRef.current('Tap or click anywhere to enable voice audio');
            }
          }
        });
      };

      attemptPlay();
      e.track.onunmute = attemptPlay;

      if (!entry.analyser) {
        const { analyser, source } = attachAnalyser(stream);
        entry.analyser = analyser;
        entry.source = source;
      }
    };

    return entry;
  }, [attachAnalyser, sendSignal]);

  const sendOfferToPeer = useCallback(async (peerId: string) => {
    const entry = createPeer(peerId);
    if (entry.makingOffer || entry.pc.signalingState !== 'stable') return;
    entry.makingOffer = true;
    try {
      const offer = await entry.pc.createOffer();
      if (entry.pc.signalingState !== 'stable') return;
      await entry.pc.setLocalDescription(offer);
      if (entry.pc.localDescription) {
        sendSignal(peerId, { type: 'offer', sdp: entry.pc.localDescription.toJSON() });
      }
    } catch (err) {
      console.warn('Voice offer failed:', err);
    } finally {
      entry.makingOffer = false;
    }
  }, [createPeer, sendSignal]);

  const handleSignal = useCallback(async (fromId: string, signal: VoiceSignalPayload) => {
    if (!voiceJoinedRef.current || !fromId) return;
    const entry = createPeer(fromId);
    const { pc } = entry;
    const polite = Boolean(selfIdRef.current && selfIdRef.current > fromId);

    try {
      if (signal.type === 'offer' && signal.sdp) {
        const offerCollision = entry.makingOffer || pc.signalingState !== 'stable';
        entry.ignoreOffer = !polite && offerCollision;
        if (entry.ignoreOffer) return;

        if (offerCollision && polite) {
          await pc.setLocalDescription({ type: 'rollback' });
        }
        await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        for (const cand of entry.pendingCandidates) {
          await pc.addIceCandidate(new RTCIceCandidate(cand));
        }
        entry.pendingCandidates = [];
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        if (pc.localDescription) {
          sendSignal(fromId, { type: 'answer', sdp: pc.localDescription.toJSON() });
        }
      } else if (signal.type === 'answer' && signal.sdp) {
        if (pc.signalingState === 'have-local-offer') {
          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          for (const cand of entry.pendingCandidates) {
            await pc.addIceCandidate(new RTCIceCandidate(cand));
          }
          entry.pendingCandidates = [];
        }
      } else if (signal.type === 'candidate' && signal.candidate) {
        if (pc.remoteDescription) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
          } catch (err) {
            if (!entry.ignoreOffer) throw err;
          }
        } else {
          entry.pendingCandidates.push(signal.candidate);
        }
      }
    } catch (err) {
      console.warn('Voice signaling error:', err);
    }
  }, [createPeer, sendSignal]);

  const joinVoice = useCallback(async () => {
    if (voiceJoinedRef.current) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      onError('Microphone access requires HTTPS or localhost');
      return;
    }

    let stream: MediaStream;
    try {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          }
        });
      } catch (constraintErr) {
        if (constraintErr instanceof DOMException && constraintErr.name === 'OverconstrainedError') {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } else {
          throw constraintErr;
        }
      }
    } catch (err) {
      onError(describeMicError(err));
      return;
    }

    stream.getAudioTracks().forEach((t) => {
      t.enabled = false;
    });
    localStreamRef.current = stream;

    try {
      const AudioContextCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!audioCtxRef.current && AudioContextCtor) {
        audioCtxRef.current = new AudioContextCtor();
      }
      if (audioCtxRef.current?.state === 'suspended') {
        await audioCtxRef.current.resume();
      }
      if (audioCtxRef.current) {
        // Play a 1-sample silent buffer inside the tap gesture to unlock audio output on iOS/mobile Safari
        const silentBuf = audioCtxRef.current.createBuffer(1, 1, 22050);
        const silentSrc = audioCtxRef.current.createBufferSource();
        silentSrc.buffer = silentBuf;
        silentSrc.connect(audioCtxRef.current.destination);
        silentSrc.start(0);

        const source = audioCtxRef.current.createMediaStreamSource(stream);
        const analyser = audioCtxRef.current.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        localAnalyserRef.current = { analyser, source };
      }
    } catch {
      // Speaking-level metering is optional; voice playback/transmission still works
    }

    await fetchIceServers();

    voiceJoinedRef.current = true;
    effectiveMutedRef.current = true;
    setManualMuted(true);
    setPttActive(false);
    setVoiceJoined(true);
    setConnectionQuality('good');
    sendVoiceState(true, true);
  }, [fetchIceServers, onError, sendVoiceState]);

  const leaveVoice = useCallback(() => {
    voiceJoinedRef.current = false;
    effectiveMutedRef.current = true;
    autoplayBlockedRef.current = false;
    Array.from(peersRef.current.keys()).forEach(cleanupPeer);
    try {
      localAnalyserRef.current?.source.disconnect();
    } catch {
      // Ignore disconnect errors on cleanup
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
    retryBlockedPlayback();
    setManualMuted((prev) => !prev);
  }, [retryBlockedPlayback]);

  // Re-announce voice state and clear stale peers whenever a WebSocket reconnect issues a new selfId
  useEffect(() => {
    selfIdRef.current = selfId;
    if (prevSelfIdRef.current !== selfId) {
      prevSelfIdRef.current = selfId;
      if (voiceJoinedRef.current) {
        Array.from(peersRef.current.keys()).forEach(cleanupPeer);
        if (selfId) {
          sendVoiceState(true, effectiveMutedRef.current);
        }
      }
    }
  }, [selfId, cleanupPeer, sendVoiceState]);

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
        sendOfferToPeer(peerId);
      }
    }
  }, [voiceJoined, selfId, activeUsers, cleanupPeer, sendOfferToPeer]);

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
        if (
          entry.pc.connectionState === 'failed' ||
          entry.pc.connectionState === 'disconnected' ||
          entry.pc.iceConnectionState === 'failed' ||
          entry.pc.iceConnectionState === 'disconnected'
        ) {
          worst = 'poor';
          continue;
        }
        if (entry.pc.iceConnectionState === 'checking' && worst === 'good') {
          worst = 'fair';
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
          // Ignore transient WebRTC getStats errors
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
      } else if (e.altKey && e.code === 'KeyV' && !e.repeat) {
        e.preventDefault();
        setPttActive(true);
      } else if (e.altKey && e.code === 'KeyM' && !e.repeat) {
        e.preventDefault();
        setManualMuted((prev) => !prev);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'KeyV') {
        setPttActive((prev) => (prev ? false : prev));
      }
    };

    const onBlur = () => setPttActive((prev) => (prev ? false : prev));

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
    const peers = peersRef.current;
    return () => {
      Array.from(peers.keys()).forEach(cleanupPeer);
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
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
