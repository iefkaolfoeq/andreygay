'use client';

import React, { useState, useEffect, useRef } from 'react';
import { db } from '@/lib/firebase';
import { ref, get, onValue, off, query, orderByChild, limitToLast, set as fbSet } from 'firebase/database';
import { LogOut, Users, Camera, X, Sparkles, Bell, Settings2, Save, Type, Monitor, Smartphone, ImagePlus } from 'lucide-react';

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

function getDmId(a: string, b: string) {
  return [a, b].sort().join('_');
}

interface ChatListProps {
  currentUser: string;
  onLogout: () => void;
  onOpenUpdates: () => void;
  hasUnseenUpdate: boolean;
  onOpenChat: (chatId: string, chatMode: 'group' | 'dm', dmUser?: string) => void;
  activeChatId?: string | null;
}

interface LastMsg {
  text: string;
  sender: string;
  timestamp: number;
}

interface UserProfile {
  nickname?: string;
  description?: string;
  avatar?: string;
  badgeType?: 'image' | 'video' | null;
  badgeSrc?: string;
  notifMobileEnabled?: boolean;
  notifDesktopEnabled?: boolean;
  notifDesktopPosition?: 'right' | 'left';
}

interface DesktopToast {
  id: string;
  title: string;
  body: string;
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

export default function ChatList({ currentUser, onLogout, onOpenUpdates, hasUnseenUpdate, onOpenChat, activeChatId }: ChatListProps) {
  const [onlineUsers, setOnlineUsers] = useState<Record<string, boolean>>({});
  const [avatars, setAvatars] = useState<Record<string, string>>({});
  const [profiles, setProfiles] = useState<Record<string, UserProfile>>({});
  const [lastMessages, setLastMessages] = useState<Record<string, LastMsg | null>>({});
  const [showProfile, setShowProfile] = useState(false);
  const [typingUsers, setTypingUsers] = useState<Record<string, boolean>>({});
  const [unreadCounts, setUnreadCounts] = useState<Record<string, number>>({});
  const [notifBanner, setNotifBanner] = useState(false);
  const [desktopToasts, setDesktopToasts] = useState<DesktopToast[]>([]);
  const [draftNickname, setDraftNickname] = useState(currentUser);
  const [draftDescription, setDraftDescription] = useState('');
  const [notifMobileEnabled, setNotifMobileEnabled] = useState(true);
  const [notifDesktopEnabled, setNotifDesktopEnabled] = useState(true);
  const [notifDesktopPosition, setNotifDesktopPosition] = useState<'right' | 'left'>('right');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const badgeInputRef = useRef<HTMLInputElement>(null);
  const prevLastMsgsRef = useRef<Record<string, LastMsg | null>>({});
  const initializedChats = useRef<Set<string>>(new Set());

  const otherUsers = ALL_USERS.filter((u) => u !== currentUser);
  const currentProfile = profiles[currentUser] || {};

  const isDesktop = () => typeof window !== 'undefined' && window.innerWidth > 768;

  const getDisplayName = (name: string) => profiles[name]?.nickname?.trim() || name;

  const pushDesktopToast = (title: string, body: string) => {
    const id = `${Date.now()}_${Math.random()}`;
    setDesktopToasts((prev) => [...prev, { id, title, body }].slice(-3));
    window.setTimeout(() => {
      setDesktopToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  };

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
    setDraftNickname(currentProfile.nickname?.trim() || currentUser);
    setDraftDescription(currentProfile.description || '');
    setNotifMobileEnabled(currentProfile.notifMobileEnabled ?? true);
    setNotifDesktopEnabled(currentProfile.notifDesktopEnabled ?? true);
    setNotifDesktopPosition(currentProfile.notifDesktopPosition || 'right');
  }, [currentProfile.nickname, currentProfile.description, currentProfile.notifMobileEnabled, currentProfile.notifDesktopEnabled, currentProfile.notifDesktopPosition, currentUser]);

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
          const title = key === 'group' ? `${getDisplayName(msg.sender)} в Общий чат` : getDisplayName(msg.sender);
          const body = msg.text || ((msg as any).audio ? '🎤 Голосовое' : '📷 Медиа');
          if (isDesktop()) {
            if (currentProfile.notifDesktopEnabled ?? true) {
              pushDesktopToast(title, body);
            }
          } else if ((currentProfile.notifMobileEnabled ?? true) && 'Notification' in window && Notification.permission === 'granted') {
            try { new Notification(title, { body, tag: `msg_${chatId}` } as any); } catch {}
          }
          playNotifSound();
        }
      }
    });
    prevLastMsgsRef.current = { ...lastMessages };
  }, [lastMessages, activeChatId, currentUser, currentProfile.notifDesktopEnabled, currentProfile.notifMobileEnabled]);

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
    try {
      const cachedProfiles = localStorage.getItem('profiles_cache');
      if (cachedProfiles) setProfiles(JSON.parse(cachedProfiles));
    } catch {}
    ALL_USERS.forEach(async (u) => {
      const snap = await get(ref(db, `profiles/${u}`));
      if (!snap.exists()) return;
      const profile = snap.val() || {};
      setProfiles((prev) => {
        const next = { ...prev, [u]: profile };
        try { localStorage.setItem('profiles_cache', JSON.stringify(next)); } catch {}
        return next;
      });
      if (profile.avatar) {
        setAvatars((prev) => {
          const next = { ...prev, [u]: profile.avatar };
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
      setProfiles((prev) => {
        const next = { ...prev, [currentUser]: { ...(prev[currentUser] || {}), avatar: dataUrl } };
        try { localStorage.setItem('profiles_cache', JSON.stringify(next)); } catch {}
        return next;
      });
    };
    img.src = URL.createObjectURL(file);
  };

  const handleBadgeUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isVideo = file.type.startsWith('video/');
    if (isVideo) {
      const url = URL.createObjectURL(file);
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.onloadedmetadata = async () => {
        if (video.duration > 5) {
          alert('Видео-стикер должен быть до 5 секунд');
          URL.revokeObjectURL(url);
          return;
        }
        const reader = new FileReader();
        reader.onloadend = async () => {
          const src = reader.result as string;
          const nextProfile = { ...(profiles[currentUser] || {}), badgeType: 'video' as const, badgeSrc: src };
          await fbSet(ref(db, `profiles/${currentUser}`), { ...(profiles[currentUser] || {}), avatar: avatars[currentUser] || '', ...nextProfile });
          setProfiles((prev) => {
            const next = { ...prev, [currentUser]: nextProfile };
            try { localStorage.setItem('profiles_cache', JSON.stringify(next)); } catch {}
            return next;
          });
        };
        reader.readAsDataURL(file);
        URL.revokeObjectURL(url);
      };
      video.src = url;
      return;
    }
    const reader = new FileReader();
    reader.onloadend = async () => {
      const src = reader.result as string;
      const nextProfile = { ...(profiles[currentUser] || {}), badgeType: 'image' as const, badgeSrc: src };
      await fbSet(ref(db, `profiles/${currentUser}`), { ...(profiles[currentUser] || {}), avatar: avatars[currentUser] || '', ...nextProfile });
      setProfiles((prev) => {
        const next = { ...prev, [currentUser]: nextProfile };
        try { localStorage.setItem('profiles_cache', JSON.stringify(next)); } catch {}
        return next;
      });
    };
    reader.readAsDataURL(file);
  };

  const saveSettings = async () => {
    const nextProfile: UserProfile = {
      ...(profiles[currentUser] || {}),
      avatar: avatars[currentUser] || profiles[currentUser]?.avatar,
      nickname: draftNickname.trim() || currentUser,
      description: draftDescription.trim(),
      notifMobileEnabled,
      notifDesktopEnabled,
      notifDesktopPosition,
    };
    await fbSet(ref(db, `profiles/${currentUser}`), nextProfile);
    setProfiles((prev) => {
      const next = { ...prev, [currentUser]: nextProfile };
      try { localStorage.setItem('profiles_cache', JSON.stringify(next)); } catch {}
      return next;
    });
    setShowProfile(false);
  };

  const renderBadge = (name: string) => {
    const profile = profiles[name];
    if (!profile?.badgeSrc) return null;
    if (profile.badgeType === 'video') {
      return <video src={profile.badgeSrc} autoPlay muted loop playsInline className="w-5 h-5 rounded-md object-cover border border-white/10" />;
    }
    return <img src={profile.badgeSrc} alt="" className="w-5 h-5 rounded-md object-cover border border-white/10" />;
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
          <div className="glass-strong rounded-[28px] p-6 max-w-md w-full mx-4 animate-fade-in-scale shadow-2xl shadow-[#7c6aff]/10" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-5">
              <h3 className="text-white font-semibold text-lg">Настройки</h3>
              <button onClick={() => setShowProfile(false)} className="text-[#8888a0] hover:text-white transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-5">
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
                <h4 className="text-white text-xl font-semibold flex items-center justify-center gap-2">{draftNickname || currentUser} {renderBadge(currentUser)}</h4>
                <p className="text-[#8888a0] text-sm mt-1">Нажмите 📷 чтобы сменить аватар</p>
              </div>

              <div className="grid gap-3">
                <label className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                  <span className="text-xs text-[#8888a0] flex items-center gap-2 mb-2"><Type className="w-4 h-4" /> Никнейм</span>
                  <input value={draftNickname} onChange={(e) => setDraftNickname(e.target.value.slice(0, 24))} className="w-full bg-transparent text-white outline-none" placeholder="Ваш никнейм" />
                </label>
                <label className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                  <span className="text-xs text-[#8888a0] flex items-center gap-2 mb-2"><Type className="w-4 h-4" /> Описание</span>
                  <textarea value={draftDescription} onChange={(e) => setDraftDescription(e.target.value.slice(0, 120))} rows={3} className="w-full bg-transparent text-white outline-none resize-none" placeholder="Напишите о себе" />
                </label>
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs text-[#8888a0] flex items-center gap-2"><ImagePlus className="w-4 h-4" /> Стикер возле ника</p>
                      <p className="text-[11px] text-[#666] mt-1">Фото или видео до 5 сек</p>
                    </div>
                    <button onClick={() => badgeInputRef.current?.click()} className="px-3 py-2 rounded-xl bg-[#7c6aff]/15 text-[#c7c0ff] hover:bg-[#7c6aff]/25 transition-all text-sm">
                      Загрузить
                    </button>
                    <input ref={badgeInputRef} type="file" accept="image/*,video/*" className="hidden" onChange={handleBadgeUpload} />
                  </div>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3 space-y-3">
                  <p className="text-xs text-[#8888a0] flex items-center gap-2"><Bell className="w-4 h-4" /> Уведомления</p>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-white text-sm"><Smartphone className="w-4 h-4 text-[#7c6aff]" /> На телефоне</div>
                    <button onClick={() => setNotifMobileEnabled(v => !v)} className={`w-12 h-7 rounded-full transition-all ${notifMobileEnabled ? 'bg-[#7c6aff]' : 'bg-white/10'}`}><div className={`w-5 h-5 bg-white rounded-full mt-1 transition-all ${notifMobileEnabled ? 'ml-6' : 'ml-1'}`} /></button>
                  </div>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-white text-sm"><Monitor className="w-4 h-4 text-[#7c6aff]" /> На ПК</div>
                    <button onClick={() => setNotifDesktopEnabled(v => !v)} className={`w-12 h-7 rounded-full transition-all ${notifDesktopEnabled ? 'bg-[#7c6aff]' : 'bg-white/10'}`}><div className={`w-5 h-5 bg-white rounded-full mt-1 transition-all ${notifDesktopEnabled ? 'ml-6' : 'ml-1'}`} /></button>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => setNotifDesktopPosition('left')} className={`flex-1 px-3 py-2 rounded-xl text-sm transition-all ${notifDesktopPosition === 'left' ? 'bg-[#7c6aff] text-white' : 'bg-white/5 text-[#8888a0]'}`}>Слева</button>
                    <button onClick={() => setNotifDesktopPosition('right')} className={`flex-1 px-3 py-2 rounded-xl text-sm transition-all ${notifDesktopPosition === 'right' ? 'bg-[#7c6aff] text-white' : 'bg-white/5 text-[#8888a0]'}`}>Справа</button>
                  </div>
                </div>
              </div>

              <button onClick={saveSettings} className="w-full rounded-2xl bg-gradient-to-r from-[#7c6aff] to-[#ff6ab0] py-3 text-white font-semibold hover:shadow-lg hover:shadow-[#7c6aff]/20 transition-all active:scale-[0.98] flex items-center justify-center gap-2">
                <Save className="w-4 h-4" /> Сохранить
              </button>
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
            <p className="text-xs text-[#8888a0] flex items-center gap-1.5">{getDisplayName(currentUser)} {renderBadge(currentUser)}</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            onClick={onOpenUpdates}
            className="relative p-3 sm:p-2.5 rounded-xl text-[#8888a0] hover:text-[#7c6aff] active:text-[#7c6aff] hover:bg-[#7c6aff]/10 active:bg-[#7c6aff]/10 transition-all"
            title="Что нового"
          >
            <Bell className="w-5 h-5" />
            {hasUnseenUpdate && (
              <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            )}
          </button>
          <button
            onClick={() => setShowProfile(true)}
            className={`p-3 sm:p-2.5 rounded-xl text-[#8888a0] hover:text-[#7c6aff] active:text-[#7c6aff] hover:bg-[#7c6aff]/10 active:bg-[#7c6aff]/10 transition-all ${showProfile ? 'rotate-[120deg]' : 'rotate-0'}`}
          >
            <Settings2 className="w-5 h-5 transition-transform duration-500" />
          </button>
          <button
            onClick={onLogout}
            className="p-3 sm:p-2.5 rounded-xl text-[#8888a0] hover:text-red-400 active:text-red-400 hover:bg-red-400/10 active:bg-red-400/10 transition-all"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </div>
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
                  <h3 className="text-white font-semibold text-[15px] flex items-center gap-1.5">{getDisplayName(user)} {renderBadge(user)}</h3>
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

      {desktopToasts.length > 0 && (
        <div className={`fixed bottom-4 z-[60] flex flex-col gap-2 pointer-events-none ${notifDesktopPosition === 'left' ? 'left-4' : 'right-4'}`}>
          {desktopToasts.map((toast) => (
            <div key={toast.id} className={`w-[280px] rounded-2xl border border-white/10 bg-[#12121e]/95 backdrop-blur-xl px-4 py-3 shadow-2xl ${notifDesktopPosition === 'left' ? 'animate-slide-in-left' : 'animate-slide-in-right'}`}>
              <p className="text-white text-sm font-semibold">{toast.title}</p>
              <p className="text-[#8888a0] text-xs mt-1 line-clamp-2">{toast.body}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

