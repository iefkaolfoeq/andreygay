'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { db } from '@/lib/firebase';
import { ref, set, onValue, off, push, onChildAdded, remove } from 'firebase/database';
import { PhoneOff, Mic, MicOff, Video, VideoOff, Monitor } from 'lucide-react';

interface VideoCallProps {
  currentUser: string;
  otherUser: string;
  callType: 'audio' | 'video';
  onEnd: () => void;
}

const ICE_SERVERS = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
  ],
};

export default function VideoCall({ currentUser, otherUser, callType, onEnd }: VideoCallProps) {
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(callType === 'audio');
  const [callDuration, setCallDuration] = useState(0);
  const [connectionState, setConnectionState] = useState<string>('connecting');

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const peerConnection = useRef<RTCPeerConnection | null>(null);
  const localStream = useRef<MediaStream | null>(null);
  const callStartTime = useRef<number>(Date.now());

  const roomId = [currentUser, otherUser].sort().join('-');

  const cleanup = useCallback(() => {
    if (localStream.current) {
      localStream.current.getTracks().forEach(track => track.stop());
      localStream.current = null;
    }
    if (peerConnection.current) {
      peerConnection.current.close();
      peerConnection.current = null;
    }
    remove(ref(db, `rooms/${roomId}`));
  }, [roomId]);

  useEffect(() => {
    const timer = setInterval(() => {
      setCallDuration(Math.floor((Date.now() - callStartTime.current) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let isActive = true;

    const startCall = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: callType === 'video',
        });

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

        stream.getTracks().forEach(track => {
          pc.addTrack(track, stream);
        });

        pc.ontrack = (event) => {
          if (remoteVideoRef.current && event.streams[0]) {
            remoteVideoRef.current.srcObject = event.streams[0];
          }
        };

        pc.oniceconnectionstatechange = () => {
          setConnectionState(pc.iceConnectionState);
          if (pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed') {
            handleEnd();
          }
        };

        // ICE candidates
        const candidatesRef = ref(db, `rooms/${roomId}/candidates/${currentUser}`);
        pc.onicecandidate = (event) => {
          if (event.candidate) {
            push(candidatesRef, event.candidate.toJSON());
          }
        };

        // Listen for remote candidates
        const remoteCandidatesRef = ref(db, `rooms/${roomId}/candidates/${otherUser}`);
        onChildAdded(remoteCandidatesRef, (snapshot) => {
          const candidate = snapshot.val();
          if (candidate && pc.remoteDescription) {
            pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(console.error);
          }
        });

        // Signaling
        const offerRef = ref(db, `rooms/${roomId}/offer`);
        const answerRef = ref(db, `rooms/${roomId}/answer`);

        // Check if we should create offer or wait for one
        const isInitiator = currentUser < otherUser;

        if (isInitiator) {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          await set(offerRef, {
            type: offer.type,
            sdp: offer.sdp,
            from: currentUser,
          });

          onValue(answerRef, async (snapshot) => {
            const data = snapshot.val();
            if (data && data.sdp && !pc.currentRemoteDescription) {
              await pc.setRemoteDescription(new RTCSessionDescription(data));
              // Add buffered candidates
              const remoteCandSnap = ref(db, `rooms/${roomId}/candidates/${otherUser}`);
              onValue(remoteCandSnap, () => {}, { onlyOnce: true });
            }
          });
        } else {
          onValue(offerRef, async (snapshot) => {
            const data = snapshot.val();
            if (data && data.sdp && !pc.currentRemoteDescription) {
              await pc.setRemoteDescription(new RTCSessionDescription(data));
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              await set(answerRef, {
                type: answer.type,
                sdp: answer.sdp,
                from: currentUser,
              });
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
        return 'Отключено';
      case 'failed':
        return 'Ошибка';
      default:
        return 'Подключение...';
    }
  };

  return (
    <div className="h-screen-safe bg-[#0a0a14] flex flex-col relative overflow-hidden safe-top">
      {/* Remote video (full screen) */}
      <div className="flex-1 relative min-h-0">
        {callType === 'video' ? (
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <div className="text-center">
              <div className={`w-24 h-24 sm:w-28 sm:h-28 rounded-full mx-auto mb-4 sm:mb-6 flex items-center justify-center text-4xl sm:text-5xl font-bold text-white ${
                otherUser === 'Андрей'
                  ? 'bg-gradient-to-br from-blue-500 to-cyan-400'
                  : 'bg-gradient-to-br from-purple-500 to-pink-400'
              }`}>
                {otherUser[0]}
              </div>
              <h2 className="text-xl sm:text-2xl font-semibold text-white mb-2">{otherUser}</h2>
              <p className="text-[#a0a0b0]">{stateLabel()}</p>
            </div>
          </div>
        )}

        {/* Status overlay for video */}
        {callType === 'video' && (
          <div className="absolute top-4 sm:top-6 left-1/2 -translate-x-1/2 bg-black/50 backdrop-blur-sm rounded-full px-3 sm:px-4 py-1.5 sm:py-2 safe-top">
            <p className="text-white text-sm font-medium">{otherUser} • {stateLabel()}</p>
          </div>
        )}

        {/* Local video (PiP) */}
        {callType === 'video' && (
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
                <div className={`w-12 h-12 rounded-full flex items-center justify-center text-xl font-bold text-white ${
                  currentUser === 'Андрей'
                    ? 'bg-gradient-to-br from-blue-500 to-cyan-400'
                    : 'bg-gradient-to-br from-purple-500 to-pink-400'
                }`}>
                  {currentUser[0]}
                </div>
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

          {callType === 'video' && (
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
