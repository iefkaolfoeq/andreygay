'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { db } from '@/lib/firebase';
import {
  ref,
  push,
  get,
  onValue,
  set as fbSet,
  serverTimestamp,
  query,
  orderByChild,
  off,
} from 'firebase/database';
import {
  Send,
  Phone,
  Video,
  Smile,
  CheckCheck,
  ArrowLeft,
  Users,
  X,
} from 'lucide-react';
import VideoCall from '@/components/VideoCall';
import GroupCall from '@/components/GroupCall';

const ALL_USERS = ['Андрей', 'Влад', 'Эмиль', 'Эдик'];

const USER_GRADIENTS: Record<string, string> = {
  'Андрей': 'from-blue-500 to-cyan-400',
  'Влад': 'from-purple-500 to-pink-400',
  'Эмиль': 'from-orange-500 to-yellow-400',
  'Эдик': 'from-emerald-500 to-teal-400',
};

const USER_COLORS: Record<string, string> = {
  'Андрей': 'text-cyan-400',
  'Влад': 'text-pink-400',
  'Эмиль': 'text-yellow-400',
  'Эдик': 'text-teal-400',
};

interface Message {
  id: string;
  text: string;
  sender: string;
  timestamp: number;
}

interface ChatProps {
  currentUser: string;
  chatId: string;
  chatMode: 'group' | 'dm';
  dmUser?: string;
  onBack: () => void;
}

export default function Chat({ currentUser, chatId, chatMode, dmUser, onBack }: ChatProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [isCallActive, setIsCallActive] = useState(false);
  const [callType, setCallType] = useState<'audio' | 'video'>('audio');
  const [callTarget, setCallTarget] = useState('');
  const [incomingCall, setIncomingCall] = useState<{
    from: string;
    type: 'audio' | 'video';
  } | null>(null);
  const [onlineUsers, setOnlineUsers] = useState<Record<string, boolean>>({});
  const [typingUsers, setTypingUsers] = useState<string[]>([]);
  const [avatars, setAvatars] = useState<Record<string, string>>({});
  const [showCallMenu, setShowCallMenu] = useState<'audio' | 'video' | null>(null);
  const [isGroupCall, setIsGroupCall] = useState(false);
  const [groupCallActive, setGroupCallActive] = useState(false);
  const [groupCallParticipants, setGroupCallParticipants] = useState<string[]>([]);
  const [groupCallType, setGroupCallType] = useState<'audio' | 'video'>('audio');
  const [soloEndMsg, setSoloEndMsg] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesAreaRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const typingTimeout = useRef<NodeJS.Timeout | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const otherUsers = ALL_USERS.filter((u) => u !== currentUser);

  // Handle mobile keyboard via visualViewport (only on mobile where chat-panel is position:fixed)
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const isMobile = () => window.innerWidth <= 768;

    const update = () => {
      const container = containerRef.current;
      if (!container || !isMobile()) return;
      container.style.height = `${vv.height}px`;
      container.style.top = `${vv.offsetTop}px`;
    };

    const reset = () => {
      const container = containerRef.current;
      if (!container) return;
      container.style.height = '';
      container.style.top = '';
    };

    const onResize = () => {
      if (!isMobile()) { reset(); return; }
      update();
      requestAnimationFrame(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
      });
    };

    const onScroll = () => { if (isMobile()) update(); };

    vv.addEventListener('resize', onResize);
    vv.addEventListener('scroll', onScroll);
    if (isMobile()) update();

    return () => {
      vv.removeEventListener('resize', onResize);
      vv.removeEventListener('scroll', onScroll);
    };
  }, []);

  // Scroll to input on focus (mobile)
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    const onFocus = () => {
      setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
      }, 300);
    };
    input.addEventListener('focus', onFocus);
    return () => input.removeEventListener('focus', onFocus);
  }, []);

  // Set online status + listen all users
  useEffect(() => {
    const userStatusRef = ref(db, `status/${currentUser}`);
    import('firebase/database').then(({ set, onDisconnect }) => {
      set(userStatusRef, { online: true, lastSeen: Date.now() });
      onDisconnect(userStatusRef).set({ online: false, lastSeen: Date.now() });
    });

    const unsubs: (() => void)[] = [];
    otherUsers.forEach((u) => {
      const r = ref(db, `status/${u}`);
      onValue(r, (snap) => {
        const data = snap.val();
        setOnlineUsers((prev) => ({ ...prev, [u]: data?.online || false }));
      });
      unsubs.push(() => off(r));
    });

    return () => {
      unsubs.forEach((fn) => fn());
      import('firebase/database').then(({ set }) => {
        set(userStatusRef, { online: false, lastSeen: Date.now() });
      });
    };
  }, [currentUser]);

  // Listen for typing from all other users
  useEffect(() => {
    const unsubs: (() => void)[] = [];
    otherUsers.forEach((u) => {
      const r = ref(db, `typing/${u}`);
      onValue(r, (snap) => {
        const data = snap.val();
        const isTyping = data && data.isTyping && Date.now() - data.timestamp < 5000;
        setTypingUsers((prev) => {
          const without = prev.filter((n) => n !== u);
          return isTyping ? [...without, u] : without;
        });
      });
      unsubs.push(() => off(r));
    });
    return () => unsubs.forEach((fn) => fn());
  }, [currentUser]);

  // Load avatars — instant from cache, then refresh from Firebase
  useEffect(() => {
    try {
      const cached = localStorage.getItem('avatars');
      if (cached) setAvatars(JSON.parse(cached));
    } catch {}
    ALL_USERS.forEach(async (u) => {
      const snap = await get(ref(db, `profiles/${u}/avatar`));
      if (snap.exists()) {
        setAvatars((prev) => {
          const next = { ...prev, [u]: snap.val() };
          try { localStorage.setItem('avatars', JSON.stringify(next)); } catch {}
          return next;
        });
      }
    });
  }, []);

  const handleTyping = useCallback(() => {
    const typingRef = ref(db, `typing/${currentUser}`);
    fbSet(typingRef, { isTyping: true, timestamp: Date.now() });
    if (typingTimeout.current) clearTimeout(typingTimeout.current);
    typingTimeout.current = setTimeout(() => {
      fbSet(typingRef, { isTyping: false, timestamp: Date.now() });
    }, 2000);
  }, [currentUser]);

  // Listen for messages — path depends on chatMode
  const msgPath = chatMode === 'group' ? 'messages' : `dm/${chatId}`;
  useEffect(() => {
    const messagesRef = ref(db, msgPath);
    const messagesQuery = query(messagesRef, orderByChild('timestamp'));

    onValue(messagesQuery, (snapshot) => {
      const data = snapshot.val();
      if (data) {
        const messageList: Message[] = Object.entries(data).map(
          ([id, msg]: [string, any]) => ({
            id,
            text: msg.text,
            sender: msg.sender,
            timestamp: msg.timestamp || 0,
          })
        );
        messageList.sort((a, b) => a.timestamp - b.timestamp);
        setMessages(messageList);
      } else {
        setMessages([]);
      }
    });

    return () => off(messagesRef);
  }, [msgPath]);

  // Listen for incoming calls (DM)
  useEffect(() => {
    const callRef = ref(db, `calls/${currentUser}`);
    onValue(callRef, (snapshot) => {
      const data = snapshot.val();
      if (data && data.status === 'ringing') {
        setIncomingCall({ from: data.from, type: data.type });
      } else {
        setIncomingCall(null);
      }
    });
    return () => off(callRef);
  }, [currentUser]);

  // Listen for active group call (show join banner in group chat)
  useEffect(() => {
    if (chatMode !== 'group') return;
    const gcRef = ref(db, 'groupCall');
    onValue(gcRef, (snap) => {
      const data = snap.val();
      if (data && data.participants) {
        const parts = Object.keys(data.participants);
        setGroupCallActive(true);
        setGroupCallParticipants(parts);
        setGroupCallType(data.type || 'audio');
      } else {
        setGroupCallActive(false);
        setGroupCallParticipants([]);
      }
    });
    return () => off(gcRef);
  }, [chatMode]);

  // Auto-scroll
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const sendMessage = async () => {
    if (!newMessage.trim()) return;
    const messagesRef = ref(db, msgPath);
    await push(messagesRef, {
      text: newMessage.trim(),
      sender: currentUser,
      timestamp: Date.now(),
    });
    setNewMessage('');
    fbSet(ref(db, `typing/${currentUser}`), { isTyping: false, timestamp: Date.now() });
    if (typingTimeout.current) clearTimeout(typingTimeout.current);
    inputRef.current?.focus();
  };

  const startCall = async (target: string, type: 'audio' | 'video') => {
    await fbSet(ref(db, `calls/${target}`), {
      from: currentUser,
      type,
      status: 'ringing',
      timestamp: Date.now(),
    });
    setCallTarget(target);
    setCallType(type);
    setIsCallActive(true);
    setShowCallMenu(null);
  };

  const answerCall = async () => {
    if (!incomingCall) return;
    fbSet(ref(db, `calls/${currentUser}`), null);
    // Check if this is a group call invite
    const gcSnap = await get(ref(db, 'groupCall/participants'));
    if (gcSnap.exists()) {
      // Group call is active — join it
      setCallType(incomingCall.type);
      setIsGroupCall(true);
      setIsCallActive(true);
      setIncomingCall(null);
    } else {
      // Regular DM call
      setCallTarget(incomingCall.from);
      setCallType(incomingCall.type);
      setIsCallActive(true);
      setIncomingCall(null);
    }
  };

  const declineCall = () => {
    fbSet(ref(db, `calls/${currentUser}`), null);
    setIncomingCall(null);
  };

  const endCall = () => {
    setIsCallActive(false);
    setIsGroupCall(false);
    fbSet(ref(db, `calls/${currentUser}`), null);
    fbSet(ref(db, `calls/${callTarget}`), null);
  };

  const startGroupCall = async (type: 'audio' | 'video') => {
    // Create group call in Firebase and notify all other users
    await fbSet(ref(db, 'groupCall/type'), type);
    await fbSet(ref(db, `groupCall/participants/${currentUser}`), true);
    await fbSet(ref(db, 'groupCall/startedAt'), Date.now());
    // Ring all other users
    for (const u of otherUsers) {
      await fbSet(ref(db, `calls/${u}`), {
        from: currentUser,
        type,
        status: 'ringing',
        isGroup: true,
        timestamp: Date.now(),
      });
    }
    setCallType(type);
    setIsGroupCall(true);
    setIsCallActive(true);
  };

  const joinGroupCall = () => {
    setCallType(groupCallType);
    setIsGroupCall(true);
    setIsCallActive(true);
  };

  const endGroupCall = (reason?: string) => {
    setIsCallActive(false);
    setIsGroupCall(false);
    if (reason) {
      setSoloEndMsg(reason);
      setTimeout(() => setSoloEndMsg(null), 5000);
    }
  };

  const formatTime = (timestamp: number) => {
    const date = new Date(timestamp);
    return date.toLocaleTimeString('ru-RU', {
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const renderAvatar = (name: string, size: string = 'w-8 h-8') => {
    if (avatars[name]) {
      return <img src={avatars[name]} alt={name} className={`${size} rounded-lg object-cover`} />;
    }
    return (
      <div className={`${size} rounded-lg bg-gradient-to-br ${USER_GRADIENTS[name] || 'from-gray-500 to-gray-600'} flex items-center justify-center text-white font-bold text-xs`}>
        {name[0]}
      </div>
    );
  };

  if (isCallActive) {
    if (isGroupCall) {
      return (
        <GroupCall
          currentUser={currentUser}
          callType={callType}
          onEnd={endGroupCall}
        />
      );
    }
    return (
      <VideoCall
        currentUser={currentUser}
        otherUser={callTarget}
        callType={callType}
        onEnd={endCall}
      />
    );
  }

  const onlineCount = otherUsers.filter((u) => onlineUsers[u]).length;
  const typingNames = typingUsers;

  const handleCall = (type: 'audio' | 'video') => {
    if (chatMode === 'dm' && dmUser) {
      startCall(dmUser, type);
    } else if (chatMode === 'group') {
      // In group chat: start group call (rings everyone)
      startGroupCall(type);
    } else {
      setShowCallMenu(type);
    }
  };

  // Header info
  const headerTitle = chatMode === 'dm' ? dmUser! : 'Общий чат';
  const headerSub = chatMode === 'dm'
    ? (typingNames.includes(dmUser!) ? null : (onlineUsers[dmUser!] ? 'в сети' : 'не в сети'))
    : null;
  const dmTyping = chatMode === 'dm' && dmUser && typingNames.includes(dmUser);
  const groupTyping = chatMode === 'group' && typingNames.length > 0;

  return (
    <div ref={containerRef} className="flex flex-col h-full">
      {/* Incoming call overlay */}
      {incomingCall && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center">
          <div className="glass-strong rounded-3xl p-8 text-center max-w-sm mx-4 animate-fade-in-scale">
            <div className="w-24 h-24 rounded-full bg-gradient-to-br from-[#7c6aff] to-[#ff6ab0] flex items-center justify-center mx-auto mb-5 overflow-hidden animate-pulse-glow animate-gradient">
              {avatars[incomingCall.from] ? (
                <img src={avatars[incomingCall.from]} alt="" className="w-full h-full object-cover" />
              ) : (
                <span className="text-3xl font-bold text-white">{incomingCall.from[0]}</span>
              )}
            </div>
            <h3 className="text-xl font-semibold text-white mb-1">{incomingCall.from}</h3>
            <p className="text-[#8888a0] mb-8">
              {incomingCall.type === 'video' ? '📹 Видеозвонок...' : '📞 Аудиозвонок...'}
            </p>
            <div className="flex justify-center gap-6">
              <button onClick={declineCall} className="w-16 h-16 rounded-full bg-gradient-to-br from-red-500 to-red-600 flex items-center justify-center transition-all hover:scale-105 active:scale-95 shadow-lg shadow-red-500/30">
                <Phone className="w-7 h-7 text-white rotate-[135deg]" />
              </button>
              <button onClick={answerCall} className="w-16 h-16 rounded-full bg-gradient-to-br from-green-400 to-emerald-500 flex items-center justify-center transition-all hover:scale-105 active:scale-95 animate-pulse-glow shadow-lg shadow-green-500/30">
                <Phone className="w-7 h-7 text-white" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Call target picker (group mode only) */}
      {showCallMenu && (
        <div className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm flex items-center justify-center" onClick={() => setShowCallMenu(null)}>
          <div className="glass-strong rounded-2xl p-5 max-w-xs w-full mx-4 animate-fade-in-scale" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-white font-semibold mb-4 text-center">
              {showCallMenu === 'video' ? '📹 Видеозвонок' : '📞 Аудиозвонок'}
            </h3>
            <div className="space-y-2">
              {otherUsers.map((u, i) => (
                <button
                  key={u}
                  onClick={() => startCall(u, showCallMenu)}
                  className="w-full flex items-center gap-3 p-3 rounded-xl hover:bg-white/5 active:bg-white/10 transition-all animate-fade-in-up"
                  style={{ animationDelay: `${i * 0.05}s` }}
                >
                  <div className="relative">
                    {renderAvatar(u, 'w-11 h-11')}
                    <div className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[#12121e] ${onlineUsers[u] ? 'bg-emerald-400 glow-green' : 'bg-gray-600'}`} />
                  </div>
                  <div className="text-left flex-1">
                    <div className="text-white font-medium">{u}</div>
                    <div className="text-xs text-[#8888a0]">{onlineUsers[u] ? 'в сети' : 'не в сети'}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between px-2 sm:px-6 py-3 sm:py-4 glass-strong border-b border-white/5 safe-top shrink-0 z-10">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button onClick={onBack} className="p-2 rounded-xl text-[#8888a0] hover:text-white hover:bg-white/5 active:bg-white/10 transition-all shrink-0">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="relative shrink-0">
            {chatMode === 'dm' && dmUser ? (
              <>
                {renderAvatar(dmUser, 'w-9 h-9 sm:w-10 sm:h-10')}
                <div className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[#12121e] ${onlineUsers[dmUser] ? 'bg-emerald-400 glow-green' : 'bg-gray-600'}`} />
              </>
            ) : (
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg bg-gradient-to-br from-[#7c6aff] to-[#ff6ab0] flex items-center justify-center animate-gradient">
                <Users className="w-5 h-5 text-white" />
              </div>
            )}
          </div>
          <div className="min-w-0">
            <h2 className="text-white font-semibold text-base truncate">{headerTitle}</h2>
            <p className="text-xs text-[#8888a0] flex items-center gap-1">
              {dmTyping || groupTyping ? (
                <>
                  <span className="text-[#7c6aff]">
                    {chatMode === 'dm' ? '' : typingNames.join(', ') + ' '}
                  </span>
                  <span className="text-[#7c6aff]">печатает</span>
                  <span className="inline-flex gap-0.5 ml-0.5">
                    <span className="typing-dot" /><span className="typing-dot" /><span className="typing-dot" />
                  </span>
                </>
              ) : chatMode === 'dm' ? (
                <>
                  <span className={`inline-block w-1.5 h-1.5 rounded-full ${onlineUsers[dmUser!] ? 'bg-emerald-400' : 'bg-gray-600'}`} />
                  {headerSub}
                </>
              ) : (
                <>
                  <span className={`inline-block w-1.5 h-1.5 rounded-full ${onlineCount > 0 ? 'bg-emerald-400' : 'bg-gray-600'}`} />
                  {onlineCount} из {otherUsers.length} в сети
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            onClick={() => handleCall('audio')}
            className="p-3 sm:p-2.5 rounded-xl text-[#8888a0] hover:text-[#7c6aff] active:text-[#7c6aff] hover:bg-[#7c6aff]/10 active:bg-[#7c6aff]/10 transition-all"
          >
            <Phone className="w-5 h-5" />
          </button>
          <button
            onClick={() => handleCall('video')}
            className="p-3 sm:p-2.5 rounded-xl text-[#8888a0] hover:text-[#7c6aff] active:text-[#7c6aff] hover:bg-[#7c6aff]/10 active:bg-[#7c6aff]/10 transition-all"
          >
            <Video className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Join group call banner */}
      {chatMode === 'group' && groupCallActive && !isCallActive && !groupCallParticipants.includes(currentUser) && (
        <div className="px-3 sm:px-6 py-2 shrink-0 z-10">
          <button
            onClick={joinGroupCall}
            className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-gradient-to-r from-[#7c6aff]/20 to-[#ff6ab0]/20 border border-[#7c6aff]/30 hover:border-[#7c6aff]/50 transition-all animate-fade-in-up"
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-gradient-to-br from-emerald-400 to-emerald-500 flex items-center justify-center animate-pulse-glow">
                <Phone className="w-5 h-5 text-white" />
              </div>
              <div className="text-left">
                <p className="text-white text-sm font-semibold">Групповой звонок</p>
                <p className="text-[#8888a0] text-xs">{groupCallParticipants.join(', ')} — {groupCallParticipants.length} чел.</p>
              </div>
            </div>
            <span className="text-emerald-400 text-sm font-semibold">Присоединиться</span>
          </button>
        </div>
      )}

      {/* Solo end message */}
      {soloEndMsg && (
        <div className="px-3 sm:px-6 py-2 shrink-0 z-10">
          <div className="px-4 py-3 rounded-xl bg-yellow-500/10 border border-yellow-500/20 animate-fade-in-up">
            <p className="text-yellow-400 text-sm">😴 {soloEndMsg}</p>
          </div>
        </div>
      )}

      {/* Messages */}
      <div
        ref={messagesAreaRef}
        className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 py-3 sm:py-4 space-y-1.5 sm:space-y-2"
        style={{ WebkitOverflowScrolling: 'touch' }}
      >
        {messages.length === 0 && (
          <div className="flex items-center justify-center h-full animate-fade-in-up">
            <div className="text-center">
              <div className="w-20 h-20 rounded-full bg-[#12121e] flex items-center justify-center mx-auto mb-4 animate-float">
                <Smile className="w-10 h-10 text-[#333]" />
              </div>
              <p className="text-[#444] text-sm">Начните общение — напишите первое сообщение!</p>
            </div>
          </div>
        )}

        {messages.map((msg, idx) => {
          const isMine = msg.sender === currentUser;
          const showSender = !isMine && (idx === 0 || messages[idx - 1].sender !== msg.sender);
          const showAvatar = !isMine && (idx === messages.length - 1 || messages[idx + 1].sender !== msg.sender);
          return (
            <div key={msg.id} className={`flex ${isMine ? 'justify-end' : 'justify-start'} ${isMine ? 'msg-mine' : 'msg-other'}`}>
              {!isMine && (
                <div className="w-7 shrink-0 mr-2 self-end">
                  {showAvatar && renderAvatar(msg.sender, 'w-7 h-7')}
                </div>
              )}
              <div
                className={`max-w-[75%] sm:max-w-[60%] rounded-2xl px-3.5 sm:px-4 py-2 sm:py-2.5 ${
                  isMine
                    ? 'bg-gradient-to-br from-[#7c6aff] to-[#6050dd] text-white rounded-br-sm shadow-lg shadow-[#7c6aff]/10'
                    : 'bg-[#12121e] text-[#eaeaef] border border-[#1e1e30] rounded-bl-sm'
                }`}
              >
                {showSender && (
                  <p className={`text-[11px] font-bold mb-0.5 ${USER_COLORS[msg.sender] || 'text-[#7c6aff]'}`}>
                    {msg.sender}
                  </p>
                )}
                <p className="text-[14px] sm:text-[15px] leading-relaxed break-words">{msg.text}</p>
                <div className={`flex items-center gap-1 mt-1 ${isMine ? 'justify-end' : 'justify-start'}`}>
                  <span className={`text-[10px] ${isMine ? 'text-white/40' : 'text-[#555]'}`}>
                    {formatTime(msg.timestamp)}
                  </span>
                  {isMine && <CheckCheck className="w-3.5 h-3.5 text-white/40" />}
                </div>
              </div>
            </div>
          );
        })}
        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <div className="px-3 sm:px-6 py-2.5 sm:py-3 glass-strong border-t border-white/5 shrink-0 safe-bottom z-10">
        <div className="flex items-center gap-2 sm:gap-3">
          <input
            ref={inputRef}
            type="text"
            value={newMessage}
            onChange={(e) => {
              setNewMessage(e.target.value);
              if (e.target.value.trim()) handleTyping();
            }}
            onKeyDown={(e) => e.key === 'Enter' && sendMessage()}
            placeholder="Сообщение..."
            className="flex-1 bg-[#0a0a12] border border-[#1e1e30] rounded-xl px-3.5 sm:px-4 py-2.5 sm:py-3 text-white placeholder-[#444] focus:outline-none focus:border-[#7c6aff]/40 focus:shadow-[0_0_0_3px_rgba(124,106,255,0.08)] transition-all text-[16px]"
            enterKeyHint="send"
            autoComplete="off"
          />
          <button
            onMouseDown={(e) => e.preventDefault()}
            onClick={sendMessage}
            disabled={!newMessage.trim()}
            className="p-2.5 sm:p-3 rounded-xl bg-gradient-to-br from-[#7c6aff] to-[#6050dd] text-white hover:shadow-lg hover:shadow-[#7c6aff]/25 active:scale-90 transition-all disabled:opacity-20 disabled:cursor-not-allowed shrink-0 glow-accent"
          >
            <Send className="w-5 h-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
