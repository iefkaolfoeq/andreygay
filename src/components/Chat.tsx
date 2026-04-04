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
  LogOut,
  Smile,
  CheckCheck,
  Camera,
  X,
  Settings,
} from 'lucide-react';
import VideoCall from '@/components/VideoCall';

const ALL_USERS = ['Андрей', 'Влад', 'Эмиль'];

const USER_GRADIENTS: Record<string, string> = {
  'Андрей': 'from-blue-500 to-cyan-400',
  'Влад': 'from-purple-500 to-pink-400',
  'Эмиль': 'from-orange-500 to-yellow-400',
};

const USER_COLORS: Record<string, string> = {
  'Андрей': 'text-cyan-400',
  'Влад': 'text-pink-400',
  'Эмиль': 'text-yellow-400',
};

interface Message {
  id: string;
  text: string;
  sender: string;
  timestamp: number;
}

interface ChatProps {
  currentUser: string;
  onLogout: () => void;
}

export default function Chat({ currentUser, onLogout }: ChatProps) {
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
  const [showProfile, setShowProfile] = useState(false);
  const [showCallMenu, setShowCallMenu] = useState<'audio' | 'video' | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesAreaRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const typingTimeout = useRef<NodeJS.Timeout | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const otherUsers = ALL_USERS.filter((u) => u !== currentUser);

  // Handle mobile keyboard via visualViewport
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    const update = () => {
      const container = containerRef.current;
      if (!container) return;
      container.style.height = `${vv.height}px`;
      container.style.top = `${vv.offsetTop}px`;
    };

    const onResize = () => {
      update();
      requestAnimationFrame(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
      });
    };

    const onScroll = () => update();

    vv.addEventListener('resize', onResize);
    vv.addEventListener('scroll', onScroll);
    update();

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

  // Load avatars
  useEffect(() => {
    ALL_USERS.forEach(async (u) => {
      const snap = await get(ref(db, `profiles/${u}/avatar`));
      if (snap.exists()) {
        setAvatars((prev) => ({ ...prev, [u]: snap.val() }));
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

  // Listen for messages
  useEffect(() => {
    const messagesRef = ref(db, 'messages');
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
  }, []);

  // Listen for incoming calls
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

  // Auto-scroll
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const sendMessage = async () => {
    if (!newMessage.trim()) return;
    const messagesRef = ref(db, 'messages');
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

  const answerCall = () => {
    if (incomingCall) {
      setCallTarget(incomingCall.from);
      setCallType(incomingCall.type);
      setIsCallActive(true);
      setIncomingCall(null);
      fbSet(ref(db, `calls/${currentUser}`), null);
    }
  };

  const declineCall = () => {
    fbSet(ref(db, `calls/${currentUser}`), null);
    setIncomingCall(null);
  };

  const endCall = () => {
    setIsCallActive(false);
    fbSet(ref(db, `calls/${currentUser}`), null);
    fbSet(ref(db, `calls/${callTarget}`), null);
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Resize and compress
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    const img = new Image();

    img.onload = async () => {
      const size = 200;
      canvas.width = size;
      canvas.height = size;
      const min = Math.min(img.width, img.height);
      const sx = (img.width - min) / 2;
      const sy = (img.height - min) / 2;
      ctx.drawImage(img, sx, sy, min, min, 0, 0, size, size);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.7);
      await fbSet(ref(db, `profiles/${currentUser}/avatar`), dataUrl);
      setAvatars((prev) => ({ ...prev, [currentUser]: dataUrl }));
    };
    img.src = URL.createObjectURL(file);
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
  const typingText = typingUsers.length > 0
    ? typingUsers.join(' и ') + (typingUsers.length === 1 ? ' печатает...' : ' печатают...')
    : null;

  return (
    <div ref={containerRef} className="chat-container">
      {/* Incoming call overlay */}
      {incomingCall && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center">
          <div className="bg-[#1a1a2e] rounded-3xl p-8 text-center max-w-sm mx-4 border border-[#2a2a4a]">
            <div className="w-20 h-20 rounded-full bg-gradient-to-br from-[#6c63ff] to-[#4834d4] flex items-center justify-center mx-auto mb-4 overflow-hidden">
              {avatars[incomingCall.from] ? (
                <img src={avatars[incomingCall.from]} alt="" className="w-full h-full object-cover" />
              ) : (
                <span className="text-3xl font-bold text-white">{incomingCall.from[0]}</span>
              )}
            </div>
            <h3 className="text-xl font-semibold text-white mb-1">{incomingCall.from}</h3>
            <p className="text-[#a0a0b0] mb-8">
              {incomingCall.type === 'video' ? 'Видеозвонок...' : 'Аудиозвонок...'}
            </p>
            <div className="flex justify-center gap-6">
              <button onClick={declineCall} className="w-16 h-16 rounded-full bg-red-500 hover:bg-red-600 flex items-center justify-center transition-colors">
                <Phone className="w-7 h-7 text-white rotate-[135deg]" />
              </button>
              <button onClick={answerCall} className="w-16 h-16 rounded-full bg-green-500 hover:bg-green-600 flex items-center justify-center transition-colors animate-pulse">
                <Phone className="w-7 h-7 text-white" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Call target picker */}
      {showCallMenu && (
        <div className="fixed inset-0 z-40 bg-black/60 flex items-center justify-center" onClick={() => setShowCallMenu(null)}>
          <div className="bg-[#1a1a2e] rounded-2xl p-5 max-w-xs w-full mx-4 border border-[#2a2a4a]" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-white font-semibold mb-4 text-center">
              {showCallMenu === 'video' ? 'Видеозвонок' : 'Аудиозвонок'} — кому?
            </h3>
            <div className="space-y-2">
              {otherUsers.map((u) => (
                <button
                  key={u}
                  onClick={() => startCall(u, showCallMenu)}
                  className="w-full flex items-center gap-3 p-3 rounded-xl hover:bg-[#2a2a4a]/50 active:bg-[#2a2a4a] transition-colors"
                >
                  {renderAvatar(u, 'w-10 h-10')}
                  <div className="text-left">
                    <div className="text-white font-medium">{u}</div>
                    <div className="text-xs text-[#a0a0b0]">{onlineUsers[u] ? 'в сети' : 'не в сети'}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Profile / Avatar modal */}
      {showProfile && (
        <div className="fixed inset-0 z-40 bg-black/60 flex items-center justify-center" onClick={() => setShowProfile(false)}>
          <div className="bg-[#1a1a2e] rounded-2xl p-6 max-w-xs w-full mx-4 border border-[#2a2a4a]" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-5">
              <h3 className="text-white font-semibold">Профиль</h3>
              <button onClick={() => setShowProfile(false)} className="text-[#a0a0b0] hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="text-center">
              <div className="relative inline-block mb-4">
                {avatars[currentUser] ? (
                  <img src={avatars[currentUser]} alt="" className="w-24 h-24 rounded-2xl object-cover" />
                ) : (
                  <div className={`w-24 h-24 rounded-2xl bg-gradient-to-br ${USER_GRADIENTS[currentUser]} flex items-center justify-center text-white text-4xl font-bold`}>
                    {currentUser[0]}
                  </div>
                )}
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="absolute -bottom-2 -right-2 w-8 h-8 rounded-full bg-[#6c63ff] flex items-center justify-center text-white hover:bg-[#5a52d5] transition-colors"
                >
                  <Camera className="w-4 h-4" />
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleAvatarUpload}
                />
              </div>
              <h4 className="text-white text-lg font-semibold">{currentUser}</h4>
              <p className="text-[#a0a0b0] text-sm mt-1">Нажмите на камеру чтобы сменить аватар</p>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between px-3 sm:px-6 py-3 sm:py-4 bg-[#1a1a2e] border-b border-[#2a2a4a] safe-top shrink-0 z-10">
        <div className="flex items-center gap-3">
          <button onClick={() => setShowProfile(true)} className="relative">
            {renderAvatar(currentUser, 'w-10 h-10 sm:w-11 sm:h-11')}
          </button>
          <div>
            <h2 className="text-white font-semibold text-base">Чат</h2>
            <p className="text-xs text-[#a0a0b0]">
              {typingText ? (
                <span className="text-[#6c63ff]">{typingText}</span>
              ) : (
                `${onlineCount} из ${otherUsers.length} в сети`
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={() => setShowCallMenu('audio')}
            className="p-3 sm:p-2.5 rounded-xl text-[#a0a0b0] hover:text-[#6c63ff] active:text-[#6c63ff] hover:bg-[#6c63ff]/10 active:bg-[#6c63ff]/10 transition-all"
          >
            <Phone className="w-5 h-5" />
          </button>
          <button
            onClick={() => setShowCallMenu('video')}
            className="p-3 sm:p-2.5 rounded-xl text-[#a0a0b0] hover:text-[#6c63ff] active:text-[#6c63ff] hover:bg-[#6c63ff]/10 active:bg-[#6c63ff]/10 transition-all"
          >
            <Video className="w-5 h-5" />
          </button>
          <button
            onClick={onLogout}
            className="p-3 sm:p-2.5 rounded-xl text-[#a0a0b0] hover:text-red-400 active:text-red-400 hover:bg-red-400/10 active:bg-red-400/10 transition-all ml-0.5 sm:ml-1"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Messages */}
      <div
        ref={messagesAreaRef}
        className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 py-3 sm:py-4 space-y-2 sm:space-y-3"
        style={{ WebkitOverflowScrolling: 'touch' }}
      >
        {messages.length === 0 && (
          <div className="flex items-center justify-center h-full">
            <div className="text-center">
              <Smile className="w-16 h-16 text-[#2a2a4a] mx-auto mb-4" />
              <p className="text-[#555] text-sm">Начните общение — напишите первое сообщение!</p>
            </div>
          </div>
        )}

        {messages.map((msg, idx) => {
          const isMine = msg.sender === currentUser;
          const showSender = !isMine && (idx === 0 || messages[idx - 1].sender !== msg.sender);
          return (
            <div key={msg.id} className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
              {!isMine && (
                <div className="w-7 shrink-0 mr-2 self-end">
                  {(idx === messages.length - 1 || messages[idx + 1].sender !== msg.sender) && renderAvatar(msg.sender, 'w-7 h-7')}
                </div>
              )}
              <div
                className={`max-w-[75%] sm:max-w-[60%] rounded-2xl px-3 sm:px-4 py-2 sm:py-2.5 ${
                  isMine
                    ? 'bg-gradient-to-br from-[#6c63ff] to-[#5a52d5] text-white rounded-br-md'
                    : 'bg-[#1a1a2e] text-[#e0e0e0] border border-[#2a2a4a] rounded-bl-md'
                }`}
              >
                {showSender && (
                  <p className={`text-[11px] font-semibold mb-0.5 ${USER_COLORS[msg.sender] || 'text-[#6c63ff]'}`}>
                    {msg.sender}
                  </p>
                )}
                <p className="text-[14px] sm:text-[15px] leading-relaxed break-words">{msg.text}</p>
                <div className={`flex items-center gap-1 mt-1 ${isMine ? 'justify-end' : 'justify-start'}`}>
                  <span className={`text-[10px] ${isMine ? 'text-white/50' : 'text-[#555]'}`}>
                    {formatTime(msg.timestamp)}
                  </span>
                  {isMine && <CheckCheck className="w-3.5 h-3.5 text-white/50" />}
                </div>
              </div>
            </div>
          );
        })}
        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <div className="px-3 sm:px-6 py-2 sm:py-3 bg-[#1a1a2e] border-t border-[#2a2a4a] shrink-0 safe-bottom z-10">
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
            className="flex-1 bg-[#0f0f1a] border border-[#2a2a4a] rounded-xl px-3 sm:px-4 py-2.5 sm:py-3 text-white placeholder-[#555] focus:outline-none focus:border-[#6c63ff]/50 transition-colors text-[16px]"
            enterKeyHint="send"
            autoComplete="off"
          />
          <button
            onClick={sendMessage}
            disabled={!newMessage.trim()}
            className="p-2.5 sm:p-3 rounded-xl bg-gradient-to-br from-[#6c63ff] to-[#4834d4] text-white hover:shadow-lg hover:shadow-[#6c63ff]/20 active:scale-95 transition-all disabled:opacity-30 disabled:cursor-not-allowed shrink-0"
          >
            <Send className="w-5 h-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
