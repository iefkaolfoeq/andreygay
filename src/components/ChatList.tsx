'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { db } from '@/lib/firebase';
import { ref, get, onValue, off, query, orderByChild, limitToLast, set as fbSet } from 'firebase/database';
import { LogOut, Users, Camera, X, Sparkles, Bell } from 'lucide-react';

const ALL_USERS = ['Андрей', 'Влад', 'Эмиль', 'Эдик'];

const USER_GRADIENTS: Record<string, string> = {
  'Андрей': 'from-blue-500 to-cyan-400',
  'Влад': 'from-purple-500 to-pink-400',
  'Эмиль': 'from-orange-500 to-yellow-400',
  'Эдик': 'from-emerald-500 to-teal-400',
};

function getDmId(a: string, b: string) {
  return [a, b].sort().join('_');
}

interface ChatListProps {
  currentUser: string;
  onLogout: () => void;
  onOpenChat: (chatId: string, chatMode: 'group' | 'dm', dmUser?: string) => void;
  activeChatId?: string | null;
}

interface LastMsg {
  text: string;
  sender: string;
  timestamp: number;
}

function playNotifSound() {
  try {
    const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.value = 880;
    osc.type = 'sine';
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.18);
    setTimeout(() => ctx.close(), 300);
  } catch {}
}

export default function ChatList({ currentUser, onLogout, onOpenChat, activeChatId }: ChatListProps) {
  const [onlineUsers, setOnlineUsers] = useState<Record<string, boolean>>({});
  const [avatars, setAvatars] = useState<Record<string, string>>({});
  const [lastMessages, setLastMessages] = useState<Record<string, LastMsg | null>>({});
  const [showProfile, setShowProfile] = useState(false);
  const [typingUsers, setTypingUsers] = useState<Record<string, boolean>>({});
  const [unreadCounts, setUnreadCounts] = useState<Record<string, number>>({});
  const [notifBanner, setNotifBanner] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const prevLastMsgsRef = useRef<Record<string, LastMsg | null>>({});
  const initializedChats = useRef<Set<string>>(new Set());

  const otherUsers = ALL_USERS.filter((u) => u !== currentUser);

  // Show notification banner if permission not yet granted
  useEffect(() => {
    if ('Notification' in window && Notification.permission === 'default') {
      const dismissed = localStorage.getItem(`notif_dismissed_${currentUser}`);
      if (!dismissed) setNotifBanner(true);
    }
  }, [currentUser]);

  const handleEnableNotifs = async () => {
    if ('Notification' in window) {
      await Notification.requestPermission();
    }
    setNotifBanner(false);
  };

  const handleDismissNotifs = () => {
    setNotifBanner(false);
    try { localStorage.setItem(`notif_dismissed_${currentUser}`, '1'); } catch {}
  };

  // Listen to unread counts from Firebase
  useEffect(() => {
    const unreadRef = ref(db, `unread/${currentUser}`);
    onValue(unreadRef, (snap) => {
      setUnreadCounts(snap.val() || {});
    });
    return () => off(unreadRef);
  }, [currentUser]);

  // Clear unread when active chat changes
  useEffect(() => {
    if (activeChatId) {
      fbSet(ref(db, `unread/${currentUser}/${activeChatId}`), null);
    }
  }, [activeChatId, currentUser]);

  // Detect new messages -> browser notifications + sound
  useEffect(() => {
    Object.entries(lastMessages).forEach(([key, msg]) => {
      if (!msg) return;
      if (!initializedChats.current.has(key)) {
        initializedChats.current.add(key);
        prevLastMsgsRef.current[key] = msg;
        return;
      }
      const prevTs = prevLastMsgsRef.current[key]?.timestamp || 0;
      if (msg.timestamp > prevTs && msg.sender !== currentUser) {
        const chatId = key === 'group' ? 'messages' : key;
        if (chatId !== activeChatId) {
          if ('Notification' in window && Notification.permission === 'granted') {
            const title = key === 'group' ? `${msg.sender} в Общий чат` : msg.sender;
            const body = msg.text || (msg as any).audio ? '🎤 Голосовое' : '📷 Медиа';
            try { new Notification(title, { body: msg.text || body, tag: `msg_${chatId}` } as any); } catch {}
          }
          playNotifSound();
        }
      }
    });
    prevLastMsgsRef.current = { ...lastMessages };
  }, [lastMessages, activeChatId, currentUser]);

  // Set online status
  useEffect(() => {
    const userStatusRef = ref(db, `status/${currentUser}`);
    import('firebase/database').then(({ set, onDisconnect }) => {
      set(userStatusRef, { online: true, lastSeen: Date.now() });
      onDisconnect(userStatusRef).set({ online: false, lastSeen: Date.now() });
    });

    return () => {
      import('firebase/database').then(({ set }) => {
        set(ref(db, `status/${currentUser}`), { online: false, lastSeen: Date.now() });
      });
    };
  }, [currentUser]);

  // Listen online status
  useEffect(() => {
    const unsubs: (() => void)[] = [];
    otherUsers.forEach((u) => {
      const r = ref(db, `status/${u}`);
      onValue(r, (snap) => {
        const data = snap.val();
        setOnlineUsers((prev) => ({ ...prev, [u]: data?.online || false }));
      });
      unsubs.push(() => off(r));
    });
    return () => unsubs.forEach((fn) => fn());
  }, [currentUser]);

  // Listen typing
  useEffect(() => {
    const unsubs: (() => void)[] = [];
    otherUsers.forEach((u) => {
      const r = ref(db, `typing/${u}`);
      onValue(r, (snap) => {
        const data = snap.val();
        const isTyping = data && data.isTyping && Date.now() - data.timestamp < 5000;
        setTypingUsers((prev) => ({ ...prev, [u]: isTyping }));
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

  // Listen for last messages - group chat
  useEffect(() => {
    const messagesRef = ref(db, 'messages');
    const q = query(messagesRef, orderByChild('timestamp'), limitToLast(1));
    onValue(q, (snap) => {
      const data = snap.val();
      if (data) {
        const entries = Object.values(data) as any[];
        const last = entries[0];
        setLastMessages((prev) => ({ ...prev, group: { text: last.text, sender: last.sender, timestamp: last.timestamp } }));
      }
    });
    return () => off(messagesRef);
  }, []);

  // Listen for AI last message
  useEffect(() => {
    const aiId = `ai_${currentUser}`;
    const aiRef = ref(db, `dm/${aiId}`);
    const q2 = query(aiRef, orderByChild('timestamp'), limitToLast(1));
    onValue(q2, (snap) => {
      const data = snap.val();
      if (data) {
        const entries = Object.values(data) as any[];
        const last = entries[0];
        setLastMessages((prev) => ({ ...prev, [aiId]: { text: last.text || (last.audio ? '🎤 Голосовое' : ''), sender: last.sender, timestamp: last.timestamp } }));
      }
    });
    return () => off(aiRef);
  }, [currentUser]);

  // Listen for last messages - DMs
  useEffect(() => {
    const unsubs: (() => void)[] = [];
    otherUsers.forEach((u) => {
      const dmId = getDmId(currentUser, u);
      const dmRef = ref(db, `dm/${dmId}`);
      const q = query(dmRef, orderByChild('timestamp'), limitToLast(1));
      onValue(q, (snap) => {
        const data = snap.val();
        if (data) {
          const entries = Object.values(data) as any[];
          const last = entries[0];
          setLastMessages((prev) => ({ ...prev, [dmId]: { text: last.text, sender: last.sender, timestamp: last.timestamp } }));
        }
      });
      unsubs.push(() => off(dmRef));
    });
    return () => unsubs.forEach((fn) => fn());
  }, [currentUser]);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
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
      setAvatars((prev) => {
        const next = { ...prev, [currentUser]: dataUrl };
        try { localStorage.setItem('avatars', JSON.stringify(next)); } catch {}
        return next;
      });
    };
    img.src = URL.createObjectURL(file);
  };

  const renderAvatar = (name: string, px: number = 48) => {
    const style = { width: px, height: px, minWidth: px, minHeight: px };
    if (avatars[name]) {
      return <img src={avatars[name]} alt={name} className="rounded-xl object-cover" style={style} />;
    }
    return (
      <div className={`rounded-xl bg-gradient-to-br ${USER_GRADIENTS[name] || 'from-gray-500 to-gray-600'} flex items-center justify-center text-white font-bold animate-gradient`} style={style}>
        {name[0]}
      </div>
    );
  };

  const formatTime = (timestamp: number) => {
    const now = new Date();
    const date = new Date(timestamp);
    const isToday = now.toDateString() === date.toDateString();
    if (isToday) {
      return date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    }
    return date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
  };

  const groupLast = lastMessages['group'];
  const anyTyping = otherUsers.some((u) => typingUsers[u]);

  return (
    <div className="flex flex-col h-full">
      {/* Profile modal */}
      {showProfile && (
        <div className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm flex items-center justify-center" onClick={() => setShowProfile(false)}>
          <div className="glass-strong rounded-2xl p-6 max-w-xs w-full mx-4 animate-fade-in-scale" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-5">
              <h3 className="text-white font-semibold text-lg">Профиль</h3>
              <button onClick={() => setShowProfile(false)} className="text-[#8888a0] hover:text-white transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="text-center">
              <div className="relative inline-block mb-4">
                {avatars[currentUser] ? (
                  <img src={avatars[currentUser]} alt="" className="rounded-2xl object-cover ring-2 ring-[#7c6aff]/30 ring-offset-2 ring-offset-[#12121e]" style={{ width: 112, height: 112 }} />
                ) : (
                  <div className={`w-28 h-28 rounded-2xl bg-gradient-to-br ${USER_GRADIENTS[currentUser]} flex items-center justify-center text-white text-5xl font-bold glow-accent animate-gradient`}>
                    {currentUser[0]}
                  </div>
                )}
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="absolute -bottom-2 -right-2 w-9 h-9 rounded-full bg-gradient-to-br from-[#7c6aff] to-[#ff6ab0] flex items-center justify-center text-white hover:scale-110 active:scale-95 transition-transform shadow-lg shadow-[#7c6aff]/30"
                >
                  <Camera className="w-4 h-4" />
                </button>
                <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleAvatarUpload} />
              </div>
              <h4 className="text-white text-xl font-semibold">{currentUser}</h4>
              <p className="text-[#8888a0] text-sm mt-1">Нажмите 📷 чтобы сменить аватар</p>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between px-4 sm:px-6 py-3 sm:py-4 glass-strong border-b border-white/5 safe-top shrink-0 z-10">
        <div className="flex items-center gap-3">
          <button onClick={() => setShowProfile(true)} className="relative group">
            {renderAvatar(currentUser, 40)}
            <div className="absolute inset-0 rounded-xl ring-2 ring-transparent group-hover:ring-[#7c6aff]/40 transition-all" />
          </button>
          <div>
            <h1 className="text-white font-bold text-lg">Чаты</h1>
            <p className="text-xs text-[#8888a0]">{currentUser}</p>
          </div>
        </div>
        <button
          onClick={onLogout}
          className="p-3 sm:p-2.5 rounded-xl text-[#8888a0] hover:text-red-400 active:text-red-400 hover:bg-red-400/10 active:bg-red-400/10 transition-all"
        >
          <LogOut className="w-5 h-5" />
        </button>
      </div>

      {/* Notification banner */}
      {notifBanner && (
        <div className="mx-3 mt-2 mb-1 p-3 rounded-xl bg-gradient-to-r from-[#7c6aff]/20 to-[#ff6ab0]/20 border border-[#7c6aff]/20 animate-fade-in-up">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#7c6aff]/20 flex items-center justify-center shrink-0 mt-0.5">
              <Bell className="w-4.5 h-4.5 text-[#7c6aff]" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-white text-sm font-medium">Включите уведомления</p>
              <p className="text-[#8888a0] text-xs mt-0.5">Чтобы не пропускать новые сообщения</p>
              <div className="flex gap-2 mt-2">
                <button
                  onClick={handleEnableNotifs}
                  className="px-3 py-1.5 rounded-lg bg-[#7c6aff] text-white text-xs font-semibold hover:bg-[#6b5ce6] active:scale-95 transition-all"
                >
                  Включить
                </button>
                <button
                  onClick={handleDismissNotifs}
                  className="px-3 py-1.5 rounded-lg bg-white/5 text-[#8888a0] text-xs font-medium hover:bg-white/10 active:scale-95 transition-all"
                >
                  Позже
                </button>
              </div>
            </div>
            <button onClick={handleDismissNotifs} className="text-[#8888a0] hover:text-white transition-colors shrink-0 p-0.5">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Chat list */}
      <div className="flex-1 min-h-0 overflow-y-auto" style={{ WebkitOverflowScrolling: 'touch' as any }}>
        {/* Group chat */}
        <button
          onClick={() => onOpenChat('messages', 'group')}
          className={`w-full flex items-center gap-3 px-4 sm:px-6 py-3.5 hover:bg-white/[0.03] active:bg-white/[0.06] transition-all border-b border-white/5 animate-fade-in-up ${activeChatId === 'messages' ? 'bg-[#7c6aff]/10' : ''}`}
        >
          <div className="relative shrink-0">
            <div className="rounded-xl bg-gradient-to-br from-[#7c6aff] to-[#ff6ab0] flex items-center justify-center glow-accent animate-gradient" style={{ width: 50, height: 50, minWidth: 50, minHeight: 50 }}>
              <Users className="w-6 h-6 text-white" />
            </div>
          </div>
          <div className="flex-1 min-w-0 text-left">
            <div className="flex items-center justify-between">
              <h3 className="text-white font-semibold text-[15px]">Общий чат</h3>
              <div className="flex items-center gap-2">
                {unreadCounts['messages'] > 0 && (
                  <div className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#7c6aff] flex items-center justify-center animate-fade-in-scale">
                    <span className="text-[11px] text-white font-bold">{unreadCounts['messages']}</span>
                  </div>
                )}
                {groupLast && (
                  <span className="text-[11px] text-[#8888a0]">{formatTime(groupLast.timestamp)}</span>
                )}
              </div>
            </div>
            <p className="text-sm text-[#8888a0] truncate mt-0.5">
              {anyTyping ? (
                <span className="text-[#7c6aff] flex items-center gap-1">
                  печатает
                  <span className="inline-flex gap-0.5">
                    <span className="typing-dot" /><span className="typing-dot" /><span className="typing-dot" />
                  </span>
                </span>
              ) : groupLast ? (
                <><span className="text-[#aaa]">{groupLast.sender}:</span> {groupLast.text}</>
              ) : (
                'Нет сообщений'
              )}
            </p>
          </div>
        </button>

        {/* AI Assistant */}
        {(() => {
          const aiId = `ai_${currentUser}`;
          const aiLast = lastMessages[aiId];
          return (
            <button
              onClick={() => onOpenChat(aiId, 'dm', 'ИИ Помощник')}
              className={`w-full flex items-center gap-3 px-4 sm:px-6 py-3.5 hover:bg-white/[0.03] active:bg-white/[0.06] transition-all border-b border-white/5 animate-fade-in-up ${activeChatId === aiId ? 'bg-[#7c6aff]/10' : ''}`}
              style={{ animationDelay: '0.05s' }}
            >
              <div className="relative shrink-0">
                <div className="rounded-xl bg-gradient-to-br from-violet-500 to-fuchsia-500 flex items-center justify-center animate-gradient" style={{ width: 50, height: 50, minWidth: 50, minHeight: 50 }}>
                  <Sparkles className="w-6 h-6 text-white" />
                </div>
                <div className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-[#0a0a12] bg-emerald-400 glow-green" />
              </div>
              <div className="flex-1 min-w-0 text-left">
                <div className="flex items-center justify-between">
                  <h3 className="text-white font-semibold text-[15px]">ИИ Помощник ✨</h3>
                  <div className="flex items-center gap-2">
                    {unreadCounts[aiId] > 0 && (
                      <div className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#7c6aff] flex items-center justify-center animate-fade-in-scale">
                        <span className="text-[11px] text-white font-bold">{unreadCounts[aiId]}</span>
                      </div>
                    )}
                    {aiLast && <span className="text-[11px] text-[#8888a0]">{formatTime(aiLast.timestamp)}</span>}
                  </div>
                </div>
                <p className="text-sm text-[#8888a0] truncate mt-0.5">
                  {aiLast ? (
                    <>{aiLast.sender === currentUser ? 'Вы: ' : ''}{aiLast.text}</>
                  ) : (
                    'Спроси меня что-нибудь! 🤖'
                  )}
                </p>
              </div>
            </button>
          );
        })()}

        {/* DM chats */}
        {otherUsers.map((user, i) => {
          const dmId = getDmId(currentUser, user);
          const last = lastMessages[dmId];
          const isOnline = onlineUsers[user];
          const isTyping = typingUsers[user];

          return (
            <button
              key={user}
              onClick={() => onOpenChat(dmId, 'dm', user)}
              className={`w-full flex items-center gap-3 px-4 sm:px-6 py-3.5 hover:bg-white/[0.03] active:bg-white/[0.06] transition-all border-b border-white/5 animate-fade-in-up ${activeChatId === dmId ? 'bg-[#7c6aff]/10' : ''}`}
              style={{ animationDelay: `${(i + 1) * 0.05}s` }}
            >
              <div className="relative shrink-0">
                {renderAvatar(user, 50)}
                <div className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-[#0a0a12] ${isOnline ? 'bg-emerald-400 glow-green' : 'bg-gray-600'}`} />
              </div>
              <div className="flex-1 min-w-0 text-left">
                <div className="flex items-center justify-between">
                  <h3 className="text-white font-semibold text-[15px]">{user}</h3>
                  <div className="flex items-center gap-2">
                    {unreadCounts[dmId] > 0 && (
                      <div className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#7c6aff] flex items-center justify-center animate-fade-in-scale">
                        <span className="text-[11px] text-white font-bold">{unreadCounts[dmId]}</span>
                      </div>
                    )}
                    {last && (
                      <span className="text-[11px] text-[#8888a0]">{formatTime(last.timestamp)}</span>
                    )}
                  </div>
                </div>
                <p className="text-sm text-[#8888a0] truncate mt-0.5">
                  {isTyping ? (
                    <span className="text-[#7c6aff] flex items-center gap-1">
                      печатает
                      <span className="inline-flex gap-0.5">
                        <span className="typing-dot" /><span className="typing-dot" /><span className="typing-dot" />
                      </span>
                    </span>
                  ) : last ? (
                    last.sender === currentUser ? <>Вы: {last.text}</> : last.text
                  ) : (
                    'Нет сообщений'
                  )}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

