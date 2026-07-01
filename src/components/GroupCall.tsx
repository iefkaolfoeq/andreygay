'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { db } from '@/lib/firebase';
import { ref, set, onValue, off, push, onChildAdded, remove, get, onDisconnect } from 'firebase/database';
import { PhoneOff, Mic, MicOff, Video, VideoOff, Users, Minimize2 } from 'lucide-react';

const ALL_USERS = ['Андрей', 'Влад', 'Эмиль', 'Эдик', 'Ангелина', 'Динара', 'Гузель', 'Хариза'];

const USER_GRADIENTS: Record<string, string> = {
  'Андрей': 'from-blue-500 to-cyan-400',
  'Влад': 'from-purple-500 to-pink-400',
  'Эмиль': 'from-orange-500 to-yellow-400',
  'Эдик': 'from-emerald-500 to-teal-400',
  'Ангелина': 'from-fuchsia-500 to-rose-400',
  'Динара': 'from-indigo-500 to-violet-400',
  'Гузель': 'from-teal-500 to-cyan-400',
  'Хариза': 'from-amber-500 to-orange-400',
};

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
  ],
};

interface GroupCallProps {
  currentUser: string;
  callType: 'audio' | 'video';
  roomId?: string;
  title?: string;
  onMinimize?: () => void;
  onEnd: (reason?: string) => void;
}

export default function GroupCall({ currentUser, callType, roomId = 'legacy', title = 'Голосовой канал', onMinimize, onEnd }: GroupCallProps) {
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(callType === 'audio');
  const [callDuration, setCallDuration] = useState(0);
  const [participants, setParticipants] = useState<string[]>([]);
  const [soloWarning, setSoloWarning] = useState(false);
  const [avatars, setAvatars] = useState<Record<string, string>>({});
  const [mediaReady, setMediaReady] = useState(false);

  const localStream = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const peerConnections = useRef<Map<string, RTCPeerConnection>>(new Map());
  const audioElements = useRef<Map<string, HTMLAudioElement>>(new Map());
  const latestParticipants = useRef<string[]>([]);
  const reconnectTimers = useRef<Map<string, NodeJS.Timeout>>(new Map());
  const callStartTime = useRef<number>(Date.now());
  const soloTimer = useRef<NodeJS.Timeout | null>(null);
  const isCleanedUp = useRef(false);
  const callPath = `voiceRooms/${roomId.replace(/[.#$\[\]\/]/g, '_')}`;

  // Load avatars from cache
  useEffect(() => {
    try {
      const cached = localStorage.getItem('avatars');
      if (cached) setAvatars(JSON.parse(cached));
    } catch {}
  }, []);

  // Duration timer
  useEffect(() => {
    const timer = setInterval(() => {
      setCallDuration(Math.floor((Date.now() - callStartTime.current) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Join group call + cleanup on unmount
  useEffect(() => {
    // Mark self as participant
    set(ref(db, `${callPath}/type`), callType);
    set(ref(db, `${callPath}/title`), title);
    const meRef = ref(db, `${callPath}/participants/${currentUser}`);
    set(meRef, true);
    // Auto-remove presence if the tab closes / crashes / network drops so the
    // user never stays "stuck in voice" after leaving without a clean unmount.
    onDisconnect(meRef).remove();

    return () => {
      onDisconnect(meRef).cancel();
      leaveCall();
    };
  }, [currentUser, callPath, callType, title]);

  // Listen to participants
  useEffect(() => {
    const participantsRef = ref(db, `${callPath}/participants`);
    onValue(participantsRef, (snap) => {
      const data = snap.val();
      if (data) {
        const list = Object.keys(data);
        setParticipants(list);
      } else {
        // Call ended by someone else
        if (!isCleanedUp.current) {
          onEnd();
        }
      }
    });
    return () => off(participantsRef);
  }, [callPath]);

  // Solo timeout: if alone for 5 min → kick
  useEffect(() => {
    const othersInCall = participants.filter((p) => p !== currentUser);
    if (participants.includes(currentUser) && othersInCall.length === 0) {
      // Start solo timer
      setSoloWarning(false);
      soloTimer.current = setTimeout(() => {
        setSoloWarning(true);
        // Give 3 sec to see the message then end
        setTimeout(() => {
          onEnd('Слишком долго ты сидишь соло иди поспи или посмотри тикток)))');
        }, 3000);
      }, 5 * 60 * 1000); // 5 minutes
    } else {
      // Others joined, clear timer
      if (soloTimer.current) {
        clearTimeout(soloTimer.current);
        soloTimer.current = null;
      }
      setSoloWarning(false);
    }

    return () => {
      if (soloTimer.current) {
        clearTimeout(soloTimer.current);
        soloTimer.current = null;
      }
    };
  }, [participants, currentUser]);

  // WebRTC mesh: create connections with each other participant
  useEffect(() => {
    latestParticipants.current = participants;
    if (!localStream.current || !mediaReady) return;

    const otherParticipants = participants.filter((p) => p !== currentUser);
    const currentPeers = new Set(peerConnections.current.keys());

    // Remove connections for participants who left
    currentPeers.forEach((peer) => {
      if (!otherParticipants.includes(peer)) {
        const pc = peerConnections.current.get(peer);
        if (pc) pc.close();
        peerConnections.current.delete(peer);
        const audio = audioElements.current.get(peer);
        if (audio) {
          audio.srcObject = null;
          audio.remove();
          audioElements.current.delete(peer);
        }
        const timer = reconnectTimers.current.get(peer);
        if (timer) {
          clearTimeout(timer);
          reconnectTimers.current.delete(peer);
        }
      }
    });

    // Create connections for new participants
    otherParticipants.forEach((peer) => {
      if (!peerConnections.current.has(peer)) {
        createPeerConnection(peer);
      }
    });
  }, [participants, currentUser, mediaReady]);

  // Get media stream on mount
  useEffect(() => {
    let active = true;

    const getMedia = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: callType === 'video',
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        localStream.current = stream;
        setMediaReady(true);
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
        }
      } catch (err) {
        console.error('Media error:', err);
        setMediaReady(false);
      }
    };

    getMedia();

    return () => {
      active = false;
      setMediaReady(false);
    };
  }, [callType]);

  const createPeerConnection = (peer: string) => {
    const stream = localStream.current;
    if (!stream) return;

    const roomId = [currentUser, peer].sort().join('-');
    const isInitiator = currentUser < peer;

    const pc = new RTCPeerConnection(ICE_SERVERS);
    peerConnections.current.set(peer, pc);

    // Add local tracks
    stream.getTracks().forEach((track) => {
      pc.addTrack(track, stream);
    });

    // Handle remote tracks
    pc.ontrack = (event) => {
      const remoteStream = event.streams[0];
      if (!remoteStream) return;

      let audio = audioElements.current.get(peer);
      if (!audio) {
        audio = document.createElement('audio');
        audio.autoplay = true;
        (audio as any).playsInline = true;
        audio.preload = 'auto';
        audio.volume = 1;
        audio.muted = false;
        audio.style.display = 'none';
        document.body.appendChild(audio);
        audioElements.current.set(peer, audio);
      }
      audio.srcObject = remoteStream;
      audio.play().catch(() => {});
    };

    pc.oniceconnectionstatechange = () => {
      const state = pc.iceConnectionState;
      console.log(`ICE ${peer}:`, state);
      if (state === 'disconnected' || state === 'failed') {
        pc.close();
        peerConnections.current.delete(peer);
        const audio = audioElements.current.get(peer);
        if (audio) {
          audio.srcObject = null;
          audio.remove();
          audioElements.current.delete(peer);
        }
        if (!reconnectTimers.current.has(peer)) {
          const timer = setTimeout(() => {
            reconnectTimers.current.delete(peer);
            if (
              !isCleanedUp.current &&
              mediaReady &&
              localStream.current &&
              latestParticipants.current.includes(peer) &&
              !peerConnections.current.has(peer)
            ) {
              createPeerConnection(peer);
            }
          }, state === 'failed' ? 800 : 2000);
          reconnectTimers.current.set(peer, timer);
        }
      }
    };

    // ICE candidates
    const candidatesRef = ref(db, `${callPath}/rooms/${roomId}/candidates/${currentUser}`);
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        push(candidatesRef, event.candidate.toJSON());
      }
    };

    // Listen for remote ICE candidates
    const remoteCandidatesRef = ref(db, `${callPath}/rooms/${roomId}/candidates/${peer}`);
    const candidateBuffer: RTCIceCandidateInit[] = [];

    onChildAdded(remoteCandidatesRef, (snapshot) => {
      const candidate = snapshot.val();
      if (!candidate) return;
      if (pc.remoteDescription) {
        pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(console.warn);
      } else {
        candidateBuffer.push(candidate);
      }
    });

    const flushCandidates = async () => {
      while (candidateBuffer.length > 0) {
        const c = candidateBuffer.shift()!;
        try {
          await pc.addIceCandidate(new RTCIceCandidate(c));
        } catch (e) {
          console.warn('Flush candidate error:', e);
        }
      }
    };

    // Signaling
    const offerRef = ref(db, `${callPath}/rooms/${roomId}/offer`);
    const answerRef = ref(db, `${callPath}/rooms/${roomId}/answer`);

    if (isInitiator) {
      (async () => {
        try {
          await remove(answerRef);
          await remove(ref(db, `${callPath}/rooms/${roomId}/candidates`));
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          await set(offerRef, { type: offer.type, sdp: offer.sdp });

          onValue(answerRef, async (snapshot) => {
            const data = snapshot.val();
            if (data && data.sdp && !pc.currentRemoteDescription) {
              try {
                await pc.setRemoteDescription(new RTCSessionDescription(data));
                await flushCandidates();
              } catch (e) {
                console.error('Remote desc error:', e);
              }
            }
          });
        } catch (e) {
          console.error('Offer error:', e);
        }
      })();
    } else {
      onValue(offerRef, async (snapshot) => {
        const data = snapshot.val();
        if (data && data.sdp && !pc.currentRemoteDescription) {
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(data));
            await flushCandidates();
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await set(answerRef, { type: answer.type, sdp: answer.sdp });
          } catch (e) {
            console.error('Answer error:', e);
          }
        }
      });
    }
  };

  const leaveCall = () => {
    if (isCleanedUp.current) return;
    isCleanedUp.current = true;
    setMediaReady(false);

    // Stop local media
    if (localStream.current) {
      localStream.current.getTracks().forEach((t) => t.stop());
      localStream.current = null;
    }

    // Close all peer connections
    peerConnections.current.forEach((pc) => pc.close());
    peerConnections.current.clear();

    reconnectTimers.current.forEach((timer) => clearTimeout(timer));
    reconnectTimers.current.clear();

    // Remove audio elements
    audioElements.current.forEach((audio) => {
      audio.srcObject = null;
      audio.remove();
    });
    audioElements.current.clear();

    // Remove self from participants
    remove(ref(db, `${callPath}/participants/${currentUser}`));

    // Check if we're the last one — if so, clean up the whole call
    get(ref(db, `${callPath}/participants`)).then((snap) => {
      const data = snap.val();
      if (!data || Object.keys(data).length === 0) {
        remove(ref(db, callPath));
      }
    });
  };

  const handleEnd = () => {
    leaveCall();
    onEnd();
  };

  const toggleMute = () => {
    if (localStream.current) {
      localStream.current.getAudioTracks().forEach((track) => {
        track.enabled = !track.enabled;
      });
      setIsMuted(!isMuted);
    }
  };

  const toggleVideo = () => {
    if (localStream.current) {
      localStream.current.getVideoTracks().forEach((track) => {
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

  const othersInCall = participants.filter((p) => p !== currentUser);

  const renderAvatar = (name: string, size: string) => {
    if (avatars[name]) {
      return <img src={avatars[name]} alt={name} className={`${size} rounded-full object-cover`} />;
    }
    return (
      <div className={`${size} rounded-full bg-gradient-to-br ${USER_GRADIENTS[name] || 'from-gray-500 to-gray-600'} flex items-center justify-center text-white font-bold animate-gradient`}>
        {name?.[0]}
      </div>
    );
  };

  return (
    <div className="chat-container bg-[#070912] safe-top animate-call-enter">
      <div className="absolute top-3 right-3 sm:top-5 sm:right-5 z-20 safe-top">
        <button
          onClick={onMinimize}
          className="w-11 h-11 rounded-2xl bg-white/8 border border-white/10 text-[#c8d0ea] hover:text-white hover:bg-white/12 flex items-center justify-center transition-all"
          title="Свернуть звонок"
        >
          <Minimize2 className="w-5 h-5" />
        </button>
      </div>
      <div className="flex-1 relative min-h-0 flex items-center justify-center">
        <div className="text-center w-full px-4">
          {/* Group icon + info */}
          <div className="mb-5 sm:mb-6">
            <div className="w-[72px] h-[72px] sm:w-20 sm:h-20 rounded-[28px] bg-[#5865f2] flex items-center justify-center mx-auto mb-4 shadow-2xl shadow-[#5865f2]/25">
              <Users className="w-9 h-9 text-white" />
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-white mb-1">{title}</h2>
            <p className="text-[#8888a0]">{formatDuration(callDuration)}</p>
          </div>

          {/* Participants grid */}
          <div className="flex flex-wrap justify-center gap-4 mb-6 max-w-sm mx-auto">
            {/* Self */}
            <div className="flex flex-col items-center gap-1.5 animate-fade-in-scale">
              <div className="relative">
                {renderAvatar(currentUser, 'w-16 h-16')}
                {isMuted && (
                  <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-red-500 flex items-center justify-center">
                    <MicOff className="w-3 h-3 text-white" />
                  </div>
                )}
              </div>
              <span className="text-xs text-[#8888a0]">Вы</span>
            </div>

            {/* Other participants */}
            {othersInCall.map((p, i) => (
              <div key={p} className="flex flex-col items-center gap-1.5 animate-fade-in-scale" style={{ animationDelay: `${i * 0.1}s` }}>
                <div className="relative">
                  {renderAvatar(p, 'w-16 h-16')}
                  <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-emerald-500 flex items-center justify-center glow-green">
                    <Mic className="w-3 h-3 text-white" />
                  </div>
                </div>
                <span className="text-xs text-white">{p}</span>
              </div>
            ))}

            {/* Waiting for others */}
            {othersInCall.length === 0 && (
              <div className="flex flex-col items-center gap-1.5 animate-fade-in-up">
                <div className="w-16 h-16 rounded-full border-2 border-dashed border-[#333] flex items-center justify-center">
                  <span className="text-[#555] text-2xl">?</span>
                </div>
                <span className="text-xs text-[#555]">Ждём...</span>
              </div>
            )}
          </div>

          {/* Participant count */}
          <p className="text-sm text-[#8888a0] mb-2">
            {participants.length} {participants.length === 1 ? 'участник' : participants.length < 5 ? 'участника' : 'участников'}
          </p>

          {/* Solo warning */}
          {soloWarning && (
            <div className="animate-fade-in-scale glass rounded-xl px-4 py-3 max-w-xs mx-auto mt-4">
              <p className="text-yellow-400 text-sm font-medium">
                😴 Слишком долго ты сидишь соло иди поспи или посмотри тикток)))
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Controls */}
      <div className="absolute bottom-0 left-0 right-0 pb-6 sm:pb-10 pt-14 sm:pt-20 bg-gradient-to-t from-black/80 to-transparent safe-bottom">
        <div className="flex items-center justify-center gap-4 sm:gap-5">
          <button
            onClick={toggleMute}
            className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center transition-all active:scale-90 ${
              isMuted ? 'bg-red-500/20 text-red-400' : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            {isMuted ? <MicOff className="w-5 h-5 sm:w-6 sm:h-6" /> : <Mic className="w-5 h-5 sm:w-6 sm:h-6" />}
          </button>

          {callType === 'video' && (
            <button
              onClick={toggleVideo}
              className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center transition-all active:scale-90 ${
                isVideoOff ? 'bg-red-500/20 text-red-400' : 'bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              {isVideoOff ? <VideoOff className="w-5 h-5 sm:w-6 sm:h-6" /> : <Video className="w-5 h-5 sm:w-6 sm:h-6" />}
            </button>
          )}

          <button
            onClick={handleEnd}
            className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-gradient-to-br from-red-500 to-red-600 flex items-center justify-center transition-all active:scale-90 shadow-lg shadow-red-500/30"
          >
            <PhoneOff className="w-6 h-6 sm:w-7 sm:h-7 text-white" />
          </button>
        </div>
      </div>

      {/* Hidden video for local preview if needed */}
      {callType === 'video' && (
        <div className="absolute top-4 right-3 sm:top-6 sm:right-6 w-24 h-32 sm:w-36 sm:h-48 rounded-xl overflow-hidden border-2 border-[#2a2a4a] shadow-2xl z-10">
          <video ref={localVideoRef} autoPlay playsInline muted className={`w-full h-full object-cover ${isVideoOff ? 'hidden' : ''}`} />
          {isVideoOff && (
            <div className="w-full h-full bg-[#12121e] flex items-center justify-center">
              {renderAvatar(currentUser, 'w-12 h-12')}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
