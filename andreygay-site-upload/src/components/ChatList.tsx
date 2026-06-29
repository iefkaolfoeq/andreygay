'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { db } from '@/lib/firebase';
import { ref, get, onValue, off, query, orderByChild, limitToLast, set as fbSet } from 'firebase/database';
import {
  Bell,
  Bot,
  Camera,
  Hash,
  ImagePlus,
  LogOut,
  MessageCircle,
  Plus,
  Save,
  Search,
  Settings2,
  Shield,
  Sparkles,
  Type,
  Users,
  X,
} from 'lucide-react';

const ALL_USERS = ['Андрей', 'Влад', 'Эмиль', 'Эдик', 'Ангелина', 'Динара', 'Гузель', 'Хариза'];

const USER_GRADIENTS: Record<string, string> = {
  Андрей: 'from-blue-500 to-cyan-400',
  Влад: 'from-purple-500 to-pink-400',
  Эмиль: 'from-orange-500 to-yellow-400',
  Эдик: 'from-emerald-500 to-teal-400',
  Ангелина: 'from-fuchsia-500 to-rose-400',
  Динара: 'from-indigo-500 to-violet-400',
  Гузель: 'from-teal-500 to-cyan-400',
  Хариза: 'from-amber-500 to-orange-400',
};

const AI_NAME = 'ИИ Помощник';

const SERVERS = [
  {
    id: 'home',
    name: 'Личные',
    short: 'DM',
    accent: 'from-[#5865f2] to-[#8ea1ff]',
    description: 'друзья, общий чат и помощник',
  },
  {
    id: 'codeyard',
    name: 'Codeyard',
    short: 'CY',
    accent: 'from-[#20c997] to-[#4dabf7]',
    description: 'фиксы, идеи и разработка',
    channels: [
      { id: 'codeyard/general', name: 'главная', topic: 'чат сервера' },
      { id: 'codeyard/bugs', name: 'баги-и-фиксы', topic: 'что чинить дальше' },
      { id: 'codeyard/ideas', name: 'идеи', topic: 'новые фичи' },
    ],
  },
  {
    id: 'afterdark',
    name: 'Afterdark',
    short: 'AD',
    accent: 'from-[#ff6b6b] to-[#f06595]',
    description: 'вечерний сервер для движухи',
    channels: [
      { id: 'afterdark/lounge', name: 'лаунж', topic: 'болталка' },
      { id: 'afterdark/media', name: 'медиа', topic: 'фото, войсы, мемы' },
    ],
  },
  {
    id: 'schoolyard',
    name: 'Schoolyard',
    short: 'SY',
    accent: 'from-[#fab005] to-[#fd7e14]',
    description: 'учеба и быстрые созвоны',
    channels: [
      { id: 'schoolyard/homework', name: 'домашка', topic: 'разобрать задачи' },
      { id: 'schoolyard/voice', name: 'созвон', topic: 'место для звонков' },
    ],
  },
];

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
}

export default function ChatList({ currentUser, onLogout, onOpenUpdates, hasUnseenUpdate, onOpenChat, activeChatId }: ChatListProps) {
  const [selectedServer, setSelectedServer] = useState('home');
  const [onlineUsers, setOnlineUsers] = useState<Record<string, boolean>>({});
  const [avatars, setAvatars] = useState<Record<string, string>>({});
  const [profiles, setProfiles] = useState<Record<string, UserProfile>>({});
  const [lastMessages, setLastMessages] = useState<Record<string, LastMsg | null>>({});
  const [typingUsers, setTypingUsers] = useState<Record<string, boolean>>({});
  const [unreadCounts, setUnreadCounts] = useState<Record<string, number>>({});
  const [showProfile, setShowProfile] = useState(false);
  const [queryText, setQueryText] = useState('');
  const [draftNickname, setDraftNickname] = useState(currentUser);
  const [draftDescription, setDraftDescription] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const badgeInputRef = useRef<HTMLInputElement>(null);

  const otherUsers = useMemo(() => ALL_USERS.filter((u) => u !== currentUser), [currentUser]);
  const currentProfile = profiles[currentUser] || {};
  const activeServer = SERVERS.find((s) => s.id === selectedServer) || SERVERS[0];
  const displayName = (name: string) => profiles[name]?.nickname?.trim() || name;

  useEffect(() => {
    const unreadRef = ref(db, `unread/${currentUser}`);
    onValue(unreadRef, (snap) => setUnreadCounts(snap.val() || {}));
    return () => off(unreadRef);
  }, [currentUser]);

  useEffect(() => {
    if (activeChatId) fbSet(ref(db, `unread/${currentUser}/${activeChatId}`), null);
  }, [activeChatId, currentUser]);

  useEffect(() => {
    const userStatusRef = ref(db, `status/${currentUser}`);
    import('firebase/database').then(({ set, onDisconnect }) => {
      set(userStatusRef, { online: true, lastSeen: Date.now() });
      onDisconnect(userStatusRef).set({ online: false, lastSeen: Date.now() });
    });
    return () => {
      import('firebase/database').then(({ set }) => set(userStatusRef, { online: false, lastSeen: Date.now() }));
    };
  }, [currentUser]);

  useEffect(() => {
    const unsubs: (() => void)[] = [];
    otherUsers.forEach((u) => {
      const statusRef = ref(db, `status/${u}`);
      onValue(statusRef, (snap) => {
        const data = snap.val();
        setOnlineUsers((prev) => ({ ...prev, [u]: data?.online || false }));
      });
      unsubs.push(() => off(statusRef));

      const typingRef = ref(db, `typing/${u}`);
      onValue(typingRef, (snap) => {
        const data = snap.val();
        setTypingUsers((prev) => ({ ...prev, [u]: !!(data?.isTyping && Date.now() - data.timestamp < 5000) }));
      });
      unsubs.push(() => off(typingRef));
    });
    return () => unsubs.forEach((fn) => fn());
  }, [otherUsers]);

  useEffect(() => {
    try {
      const cached = localStorage.getItem('profiles_cache');
      if (cached) setProfiles(JSON.parse(cached));
      const cachedAvatars = localStorage.getItem('avatars');
      if (cachedAvatars) setAvatars(JSON.parse(cachedAvatars));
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

  useEffect(() => {
    setDraftNickname(currentProfile.nickname?.trim() || currentUser);
    setDraftDescription(currentProfile.description || '');
  }, [currentProfile.nickname, currentProfile.description, currentUser]);

  useEffect(() => {
    const unsubs: (() => void)[] = [];

    const watchLast = (key: string, path: string) => {
      const r = ref(db, path);
      const q = query(r, orderByChild('timestamp'), limitToLast(1));
      onValue(q, (snap) => {
        const data = snap.val();
        if (!data) return;
        const last = Object.values(data)[0] as any;
        setLastMessages((prev) => ({
          ...prev,
          [key]: {
            text: last.text || (last.audio ? 'Голосовое' : last.image ? 'Фото' : ''),
            sender: last.sender,
            timestamp: last.timestamp,
          },
        }));
      });
      unsubs.push(() => off(r));
    };

    watchLast('messages', 'messages');
    SERVERS.flatMap((s) => s.channels || []).forEach((ch) => watchLast(ch.id, `serverMessages/${ch.id}`));
    watchLast(`ai_${currentUser}`, `dm/ai_${currentUser}`);
    otherUsers.forEach((u) => {
      const id = getDmId(currentUser, u);
      watchLast(id, `dm/${id}`);
    });

    return () => unsubs.forEach((fn) => fn());
  }, [currentUser, otherUsers]);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const img = new Image();
    if (!ctx) return;
    img.onload = async () => {
      const size = 220;
      canvas.width = size;
      canvas.height = size;
      const min = Math.min(img.width, img.height);
      ctx.drawImage(img, (img.width - min) / 2, (img.height - min) / 2, min, min, 0, 0, size, size);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
      const nextProfile = { ...(profiles[currentUser] || {}), avatar: dataUrl };
      await fbSet(ref(db, `profiles/${currentUser}`), nextProfile);
      setAvatars((prev) => ({ ...prev, [currentUser]: dataUrl }));
      setProfiles((prev) => ({ ...prev, [currentUser]: nextProfile }));
    };
    img.src = URL.createObjectURL(file);
  };

  const handleBadgeUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = async () => {
      const isVideo = file.type.startsWith('video/');
      const nextProfile = {
        ...(profiles[currentUser] || {}),
        badgeType: isVideo ? 'video' as const : 'image' as const,
        badgeSrc: reader.result as string,
      };
      await fbSet(ref(db, `profiles/${currentUser}`), nextProfile);
      setProfiles((prev) => ({ ...prev, [currentUser]: nextProfile }));
    };
    reader.readAsDataURL(file);
  };

  const saveSettings = async () => {
    const nextProfile = {
      ...(profiles[currentUser] || {}),
      nickname: draftNickname.trim() || currentUser,
      description: draftDescription.trim(),
      avatar: avatars[currentUser] || profiles[currentUser]?.avatar,
    };
    await fbSet(ref(db, `profiles/${currentUser}`), nextProfile);
    setProfiles((prev) => {
      const next = { ...prev, [currentUser]: nextProfile };
      try { localStorage.setItem('profiles_cache', JSON.stringify(next)); } catch {}
      return next;
    });
    setShowProfile(false);
  };

  const renderAvatar = (name: string, size = 42) => {
    const style = { width: size, height: size, minWidth: size, minHeight: size };
    if (avatars[name]) return <img src={avatars[name]} alt="" className="rounded-2xl object-cover" style={style} />;
    return (
      <div className={`rounded-2xl bg-gradient-to-br ${USER_GRADIENTS[name] || 'from-slate-500 to-slate-700'} flex items-center justify-center text-white font-bold`} style={style}>
        {displayName(name)[0] || '?'}
      </div>
    );
  };

  const renderBadge = (name: string) => {
    const profile = profiles[name];
    if (!profile?.badgeSrc) return null;
    if (profile.badgeType === 'video') return <video src={profile.badgeSrc} autoPlay muted loop playsInline className="w-5 h-5 rounded-md object-cover border border-white/10" />;
    return <img src={profile.badgeSrc} alt="" className="w-5 h-5 rounded-md object-cover border border-white/10" />;
  };

  const formatLast = (key: string) => {
    const msg = lastMessages[key];
    if (!msg) return 'Пока тихо';
    const mine = msg.sender === currentUser ? 'Вы: ' : '';
    return `${mine}${msg.text || 'Медиа'}`;
  };

  const openServer = (serverId: string) => {
    setSelectedServer(serverId);
    const server = SERVERS.find((s) => s.id === serverId);
    if (serverId !== 'home' && server?.channels?.[0] && !activeChatId) {
      onOpenChat(server.channels[0].id, 'group');
    }
  };

  const filteredUsers = otherUsers.filter((u) => displayName(u).toLowerCase().includes(queryText.toLowerCase().trim()));

  return (
    <div className="nova-shell">
      {showProfile && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-start sm:items-center justify-center p-3 overflow-y-auto" onClick={() => setShowProfile(false)}>
          <div className="w-full max-w-md rounded-3xl border border-white/10 bg-[#10121c]/95 shadow-2xl overflow-hidden animate-fade-in-scale" onClick={(e) => e.stopPropagation()}>
            <div className="p-5 border-b border-white/10 flex items-center justify-between">
              <div>
                <p className="text-xs uppercase tracking-[0.18em] text-[#7dd3fc]">Nova profile</p>
                <h3 className="text-white text-xl font-bold">Профиль</h3>
              </div>
              <button onClick={() => setShowProfile(false)} className="w-10 h-10 rounded-2xl bg-white/5 text-[#a6adc8] hover:text-white hover:bg-white/10 flex items-center justify-center">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="flex items-center gap-4">
                <div className="relative">
                  {renderAvatar(currentUser, 78)}
                  <button onClick={() => fileInputRef.current?.click()} className="absolute -bottom-2 -right-2 w-9 h-9 rounded-2xl bg-[#5865f2] text-white flex items-center justify-center shadow-lg">
                    <Camera className="w-4 h-4" />
                  </button>
                  <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleAvatarUpload} />
                </div>
                <div className="min-w-0">
                  <p className="text-white font-bold text-lg truncate flex items-center gap-2">{displayName(currentUser)} {renderBadge(currentUser)}</p>
                  <p className="text-[#8b93ad] text-sm">серверный профиль</p>
                </div>
              </div>

              <label className="block rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                <span className="text-xs text-[#8b93ad] flex items-center gap-2 mb-2"><Type className="w-4 h-4" /> Ник</span>
                <input value={draftNickname} onChange={(e) => setDraftNickname(e.target.value.slice(0, 24))} className="w-full bg-transparent text-white outline-none" />
              </label>
              <label className="block rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                <span className="text-xs text-[#8b93ad] flex items-center gap-2 mb-2"><Shield className="w-4 h-4" /> Описание</span>
                <textarea value={draftDescription} onChange={(e) => setDraftDescription(e.target.value.slice(0, 120))} rows={3} className="w-full bg-transparent text-white outline-none resize-none" placeholder="Коротко о себе" />
              </label>
              <button onClick={() => badgeInputRef.current?.click()} className="w-full rounded-2xl border border-white/10 bg-white/[0.04] py-3 text-[#d6dcff] font-semibold flex items-center justify-center gap-2">
                <ImagePlus className="w-4 h-4" /> Стикер возле ника
              </button>
              <input ref={badgeInputRef} type="file" accept="image/*,video/*" className="hidden" onChange={handleBadgeUpload} />
              <button onClick={saveSettings} className="w-full rounded-2xl bg-[#5865f2] py-3 text-white font-bold flex items-center justify-center gap-2">
                <Save className="w-4 h-4" /> Сохранить
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="nova-server-rail">
        <button onClick={() => setShowProfile(true)} className="nova-user-orb mb-2">
          {renderAvatar(currentUser, 46)}
        </button>
        <div className="nova-rail-separator" />
        {SERVERS.map((server) => (
          <button
            key={server.id}
            onClick={() => openServer(server.id)}
            className={`nova-server-button ${selectedServer === server.id ? 'nova-server-active' : ''}`}
            title={server.name}
          >
            <span className={`nova-server-icon bg-gradient-to-br ${server.accent}`}>{server.short}</span>
          </button>
        ))}
        <button className="nova-server-button" title="Скоро можно будет создавать серверы">
          <span className="nova-server-icon bg-white/[0.06] text-[#8be9c7]"><Plus className="w-5 h-5" /></span>
        </button>
      </div>

      <div className="nova-channel-panel">
        <div className="nova-panel-header">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#7dd3fc]">Nova</p>
            <h1 className="text-white text-xl font-black leading-tight">{activeServer.name}</h1>
            <p className="text-[#7f869d] text-xs mt-1">{activeServer.description}</p>
          </div>
          <div className="flex gap-1">
            <button onClick={onOpenUpdates} className="relative nova-icon-button">
              <Bell className="w-5 h-5" />
              {hasUnseenUpdate && <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-[#20c997]" />}
            </button>
            <button onClick={() => setShowProfile(true)} className="nova-icon-button">
              <Settings2 className="w-5 h-5" />
            </button>
            <button onClick={onLogout} className="nova-icon-button hover:text-red-300">
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="px-3 pb-3">
          <label className="nova-search">
            <Search className="w-4 h-4 text-[#687086]" />
            <input value={queryText} onChange={(e) => setQueryText(e.target.value)} placeholder={selectedServer === 'home' ? 'Поиск друзей' : 'Поиск каналов'} />
          </label>
        </div>

        <div className="nova-scroll">
          {selectedServer === 'home' ? (
            <>
              <div className="nova-section-title">Основное</div>
              <ChannelButton
                active={activeChatId === 'messages'}
                icon={<Users className="w-5 h-5" />}
                title="Общий чат"
                subtitle={formatLast('messages')}
                unread={unreadCounts.messages}
                onClick={() => onOpenChat('messages', 'group')}
              />
              <ChannelButton
                active={activeChatId === `ai_${currentUser}`}
                icon={<Bot className="w-5 h-5" />}
                title="ИИ Помощник"
                subtitle={formatLast(`ai_${currentUser}`)}
                unread={unreadCounts[`ai_${currentUser}`]}
                onClick={() => onOpenChat(`ai_${currentUser}`, 'dm', AI_NAME)}
              />
              <div className="nova-section-title">Личные сообщения</div>
              {filteredUsers.map((user) => {
                const dmId = getDmId(currentUser, user);
                return (
                  <button key={user} onClick={() => onOpenChat(dmId, 'dm', user)} className={`nova-dm-row ${activeChatId === dmId ? 'nova-row-active' : ''}`}>
                    <div className="relative shrink-0">
                      {renderAvatar(user, 42)}
                      <span className={`nova-status ${onlineUsers[user] ? 'bg-[#20c997]' : 'bg-[#4b5266]'}`} />
                    </div>
                    <div className="min-w-0 flex-1 text-left">
                      <div className="flex items-center gap-1.5">
                        <p className="text-white text-sm font-semibold truncate">{displayName(user)}</p>
                        {renderBadge(user)}
                      </div>
                      <p className="text-xs text-[#7f869d] truncate">
                        {typingUsers[user] ? 'печатает...' : formatLast(dmId)}
                      </p>
                    </div>
                    {!!unreadCounts[dmId] && <span className="nova-unread">{unreadCounts[dmId]}</span>}
                  </button>
                );
              })}
            </>
          ) : (
            <>
              <div className="nova-section-title">Текстовые каналы</div>
              {(activeServer.channels || []).filter((ch) => ch.name.includes(queryText.toLowerCase().trim())).map((channel) => (
                <ChannelButton
                  key={channel.id}
                  active={activeChatId === channel.id}
                  icon={<Hash className="w-5 h-5" />}
                  title={channel.name}
                  subtitle={lastMessages[channel.id]?.text || channel.topic}
                  unread={unreadCounts[channel.id]}
                  onClick={() => onOpenChat(channel.id, 'group')}
                />
              ))}
              <div className="nova-server-card">
                <Sparkles className="w-5 h-5 text-[#7dd3fc]" />
                <div>
                  <p className="text-white text-sm font-semibold">Сервер готов</p>
                  <p className="text-[#8b93ad] text-xs">Сообщения каналов хранятся отдельно, как в Discord.</p>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="nova-bottom-profile">
          {renderAvatar(currentUser, 38)}
          <div className="min-w-0 flex-1">
            <p className="text-white text-sm font-bold truncate">{displayName(currentUser)}</p>
            <p className="text-[#20c997] text-xs">online</p>
          </div>
          <button onClick={() => setShowProfile(true)} className="nova-icon-button">
            <Settings2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

function ChannelButton({ active, icon, title, subtitle, unread, onClick }: {
  active: boolean;
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  unread?: number;
  onClick: () => void;
}) {
  return (
    <button onClick={onClick} className={`nova-channel-row ${active ? 'nova-row-active' : ''}`}>
      <span className="text-[#8b93ad]">{icon}</span>
      <div className="min-w-0 flex-1 text-left">
        <p className="text-white text-sm font-semibold truncate">{title}</p>
        <p className="text-[#7f869d] text-xs truncate">{subtitle}</p>
      </div>
      {!!unread && <span className="nova-unread">{unread}</span>}
    </button>
  );
}
