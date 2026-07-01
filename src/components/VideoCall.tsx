'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { db } from '@/lib/firebase';
import { ref, set, onValue, off, push, onChildAdded, remove, onDisconnect } from 'firebase/database';
import { PhoneOff, Mic, MicOff, Video, VideoOff, Minimize2 } from 'lucide-react';

const USER_GRADIENTS: Record<string, string> = {
  'Андрей': 'from-blue-500 to-cyan-400',
  'Влад': 'from-purple-500 to-pink-400',
  'Эмиль': 'from-orange-500 to-yellow-400',
  'Эдик': 'from-emerald-500 to-teal-400',
};

interface VideoCallProps {
  currentUser: string;
  otherUser: string;
  callType: 'audio' | 'video';
  onEnd: () => void;
  onMinimize?: () => void;
}

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
    { urls: 'stun:stun4.l.google.com:19302' },
  ],
};

export default function VideoCall({ currentUser, otherUser, callType, onEnd, onMinimize }: VideoCallProps) {
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(callType === 'audio');
  const [hasVideo, setHasVideo] = useState(callType === 'video');
  const [callDuration, setCallDuration] = useState(0);
  const [connectionState, setConnectionState] = useState<string>('connecting');
  const [avatars, setAvatars] = useState<Record<string, string>>({});

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const remoteStream = useRef<MediaStream>(new MediaStream());
  const peerConnection = useRef<RTCPeerConnection | null>(null);
  const localStream = useRef<MediaStream | null>(null);
  const callStartTime = useRef<number>(Date.now());
  const candidateBuffer = useRef<RTCIceCandidateInit[]>([]);
  const iceRestartAttempts = useRef(0);
  const endHandled = useRef(false);

  const roomId = [currentUser, otherUser].sort().join('-');

  // Load avatars from cache
  useEffect(() => {
    try {
      const cached = localStorage.getItem('avatars');
      if (cached) setAvatars(JSON.parse(cached));
    } catch {}
  }, []);

  const cleanup = useCallback(() => {
    if (localStream.current) {
      localStream.current.getTracks().forEach(track => track.stop());
      localStream.current = null;
    }
    if (peerConnection.current) {
      peerConnection.current.close();
      peerConnection.current = null;
    }
    // Don't wipe the whole room here — the `ended` flag must survive long enough
    // for the other peer to read it. Stale room data is cleared before the next call.
    onDisconnect(ref(db, `rooms/${roomId}/ended`)).cancel().catch(() => {});
  }, [roomId]);

  useEffect(() => {
    const timer = setInterval(() => {
      setCallDuration(Math.floor((Date.now() - callStartTime.current) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let isActive = true;

    const flushCandidates = async (pc: RTCPeerConnection) => {
      while (candidateBuffer.current.length > 0) {
        const c = candidateBuffer.current.shift()!;
        try {
          await pc.addIceCandidate(new RTCIceCandidate(c));
        } catch (e) {
          console.warn('Failed to add buffered candidate:', e);
        }
      }
    };

    const startCall = async () => {
      try {
        // Try requested media, fallback to audio-only if camera denied
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: callType === 'video',
          });
        } catch (mediaErr: any) {
          console.warn('Camera denied or unavailable, falling back to audio:', mediaErr);
          stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          setHasVideo(false);
          setIsVideoOff(true);
        }

        if (!isActive) {
          stream.getTracks().forEach(t => t.stop());
          return;
        }

        localStream.current = stream;
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
        }

        const pc = new RTCPeerConnection(ICE_SERVERS);
        peerConnection.current = pc;

        // End-of-call signaling: if either peer hangs up (via the button) or the
        // tab closes / connection drops (onDisconnect), this flag flips to true and
        // the remaining peer closes the call too — so nobody is left hanging.
        const endedRef = ref(db, `rooms/${roomId}/ended`);
        onDisconnect(endedRef).set(true);
        onValue(endedRef, (snap) => {
          if (snap.val() && isActive && !endHandled.current) {
            endHandled.current = true;
            isActive = false;
            cleanup();
            onEnd();
          }
        });

        stream.getTracks().forEach(track => {
          pc.addTrack(track, stream);
        });

        // Use persistent remote stream — add tracks to it, never replace srcObject
        pc.ontrack = (event) => {
          const track = event.track;
          // Remove old track of same kind if exists
          remoteStream.current.getTracks().forEach(t => {
            if (t.kind === track.kind) remoteStream.current.removeTrack(t);
          });
          remoteStream.current.addTrack(track);

          if (remoteVideoRef.current && !remoteVideoRef.current.srcObject) {
            remoteVideoRef.current.srcObject = remoteStream.current;
          }
          if (remoteAudioRef.current) {
            if (!remoteAudioRef.current.srcObject) {
              remoteAudioRef.current.srcObject = remoteStream.current;
            }
            // Explicitly play to avoid autoplay blocks
            remoteAudioRef.current.play().catch(() => {});
          }
        };

        pc.oniceconnectionstatechange = () => {
          const state = pc.iceConnectionState;
          console.log('ICE state:', state);
          setConnectionState(state);
          if (state === 'disconnected') {
            // Try ICE restart instead of ending immediately
            if (iceRestartAttempts.current < 3) {
              iceRestartAttempts.current++;
              console.log('ICE restart attempt', iceRestartAttempts.current);
              pc.restartIce();
            }
          }
          if (state === 'failed') {
            handleEnd();
          }
          if (state === 'connected' || state === 'completed') {
            iceRestartAttempts.current = 0;
          }
        };

        // Send our ICE candidates to Firebase
        const candidatesRef = ref(db, `rooms/${roomId}/candidates/${currentUser}`);
        pc.onicecandidate = (event) => {
          if (event.candidate) {
            push(candidatesRef, event.candidate.toJSON());
          }
        };

        // Listen for remote ICE candidates — buffer if remote description not set yet
        const remoteCandidatesRef = ref(db, `rooms/${roomId}/candidates/${otherUser}`);
        onChildAdded(remoteCandidatesRef, (snapshot) => {
          const candidate = snapshot.val();
          if (!candidate) return;
          if (pc.remoteDescription) {
            pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(console.warn);
          } else {
            candidateBuffer.current.push(candidate);
          }
        });

        // Signaling
        const offerRef = ref(db, `rooms/${roomId}/offer`);
        const answerRef = ref(db, `rooms/${roomId}/answer`);
        const isInitiator = currentUser < otherUser;

        if (isInitiator) {
          // Wipe any leftover signaling from a previous call for this pair,
          // otherwise a stale offer/answer/candidate set keeps the connection
          // stuck on "connecting" forever.
          await remove(ref(db, `rooms/${roomId}/offer`));
          await remove(answerRef);
          await remove(ref(db, `rooms/${roomId}/candidates`));

          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          await set(offerRef, {
            type: offer.type,
            sdp: offer.sdp,
          });

          onValue(answerRef, async (snapshot) => {
            const data = snapshot.val();
            if (data && data.sdp && !pc.currentRemoteDescription) {
              try {
                await pc.setRemoteDescription(new RTCSessionDescription(data));
                await flushCandidates(pc);
              } catch (e) {
                console.error('Error setting remote description:', e);
              }
            }
          });
        } else {
          onValue(offerRef, async (snapshot) => {
            const data = snapshot.val();
            if (data && data.sdp && !pc.currentRemoteDescription) {
              try {
                await pc.setRemoteDescription(new RTCSessionDescription(data));
                await flushCandidates(pc);
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                await set(answerRef, {
                  type: answer.type,
                  sdp: answer.sdp,
                });
              } catch (e) {
                console.error('Error in answer flow:', e);
              }
            }
          });
        }
      } catch (err) {
        console.error('Call error:', err);
        setConnectionState('failed');
      }
    };

    startCall();

    return () => {
      isActive = false;
      cleanup();
      off(ref(db, `rooms/${roomId}`));
    };
  }, [roomId, currentUser, otherUser, callType, cleanup]);

  const handleEnd = () => {
    if (endHandled.current) return;
    endHandled.current = true;
    // Tell the other side the call is over before tearing everything down.
    set(ref(db, `rooms/${roomId}/ended`), true).catch(() => {});
    cleanup();
    onEnd();
  };

  const toggleMute = () => {
    if (localStream.current) {
      localStream.current.getAudioTracks().forEach(track => {
        track.enabled = !track.enabled;
      });
      setIsMuted(!isMuted);
    }
  };

  const toggleVideo = () => {
    if (localStream.current) {
      localStream.current.getVideoTracks().forEach(track => {
        track.enabled = !track.enabled;
      });
      setIsVideoOff(!isVideoOff);
    }
  };

  const formatDuration = (seconds: number) => {
    const m = Math.floor(seconds / 60).toString().padStart(2, '0');
    const s = (seconds % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  const stateLabel = () => {
    switch (connectionState) {
      case 'connecting':
      case 'new':
      case 'checking':
        return 'Подключение...';
      case 'connected':
      case 'completed':
        return formatDuration(callDuration);
      case 'disconnected':
        return 'Переподключение...';
      case 'failed':
        return 'Ошибка';
      default:
        return 'Подключение...';
    }
  };

  const renderAvatar = (name: string, size: number) => {
    const style = { width: size, height: size };
    if (avatars[name]) {
      return <img src={avatars[name]} alt={name} className="rounded-full object-cover" style={style} />;
    }
    return (
      <div className={`rounded-full bg-gradient-to-br ${USER_GRADIENTS[name] || 'from-gray-500 to-gray-600'} flex items-center justify-center text-white font-bold animate-gradient`} style={{ ...style, fontSize: size * 0.4 }}>
        {name[0]}
      </div>
    );
  };

  return (
    <div className="chat-container bg-[#0a0a14] safe-top animate-call-enter">
      {/* Hidden audio element — always plays remote audio */}
      <audio ref={remoteAudioRef} autoPlay playsInline />

      {onMinimize && (
        <div className="absolute top-3 left-3 sm:top-5 sm:left-5 z-20 safe-top">
          <button
            onClick={onMinimize}
            className="w-11 h-11 rounded-2xl bg-white/8 border border-white/10 text-[#c8d0ea] hover:text-white hover:bg-white/12 flex items-center justify-center transition-all active:scale-90"
            title="Свернуть звонок"
          >
            <Minimize2 className="w-5 h-5" />
          </button>
        </div>
      )}

      {/* Remote video (full screen) */}
      <div className="flex-1 relative min-h-0">
        {hasVideo ? (
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <div className="text-center">
              <div className="mx-auto mb-4 sm:mb-6">
                {renderAvatar(otherUser, 112)}
              </div>
              <h2 className="text-xl sm:text-2xl font-semibold text-white mb-2">{otherUser}</h2>
              <p className="text-[#a0a0b0]">{stateLabel()}</p>
            </div>
          </div>
        )}

        {/* Status overlay for video */}
        {hasVideo && (
          <div className="absolute top-4 sm:top-6 left-1/2 -translate-x-1/2 bg-black/50 backdrop-blur-sm rounded-full px-3 sm:px-4 py-1.5 sm:py-2 safe-top">
            <p className="text-white text-sm font-medium">{otherUser} • {stateLabel()}</p>
          </div>
        )}

        {/* Local video (PiP) */}
        {hasVideo && (
          <div className="absolute top-4 right-3 sm:top-6 sm:right-6 w-24 h-32 sm:w-36 sm:h-48 rounded-xl sm:rounded-2xl overflow-hidden border-2 border-[#2a2a4a] shadow-2xl">
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              muted
              className={`w-full h-full object-cover ${isVideoOff ? 'hidden' : ''}`}
            />
            {isVideoOff && (
              <div className="w-full h-full bg-[#1a1a2e] flex items-center justify-center">
                {renderAvatar(currentUser, 48)}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Controls */}
      <div className="absolute bottom-0 left-0 right-0 pb-8 sm:pb-10 pt-16 sm:pt-20 bg-gradient-to-t from-black/80 to-transparent safe-bottom">
        <div className="flex items-center justify-center gap-4 sm:gap-5">
          <button
            onClick={toggleMute}
            className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center transition-all active:scale-90 ${
              isMuted ? 'bg-red-500/20 text-red-400' : 'bg-white/10 text-white hover:bg-white/20 active:bg-white/20'
            }`}
          >
            {isMuted ? <MicOff className="w-5 h-5 sm:w-6 sm:h-6" /> : <Mic className="w-5 h-5 sm:w-6 sm:h-6" />}
          </button>

          {hasVideo && (
            <button
              onClick={toggleVideo}
              className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center transition-all active:scale-90 ${
                isVideoOff ? 'bg-red-500/20 text-red-400' : 'bg-white/10 text-white hover:bg-white/20 active:bg-white/20'
              }`}
            >
              {isVideoOff ? <VideoOff className="w-5 h-5 sm:w-6 sm:h-6" /> : <Video className="w-5 h-5 sm:w-6 sm:h-6" />}
            </button>
          )}

          <button
            onClick={handleEnd}
            className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-red-500 hover:bg-red-600 active:bg-red-600 flex items-center justify-center transition-colors active:scale-90 shadow-lg shadow-red-500/30"
          >
            <PhoneOff className="w-6 h-6 sm:w-7 sm:h-7 text-white" />
          </button>
        </div>
      </div>
    </div>
  );
}
