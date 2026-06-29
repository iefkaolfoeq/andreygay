'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { db } from '@/lib/firebase';
import { get, off, onValue, push, ref, set as fbSet } from 'firebase/database';
import {
  Bell,
  Camera,
  Crown,
  Hash,
  Headphones,
  LogOut,
  MessageCircle,
  Mic,
  Plus,
  Save,
  Search,
  Settings2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';

function getDmId(a: string, b: string) {
  return [a, b].sort().join('_');
}

function cleanId(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9_а-яё-]/gi, '-').replace(/-+/g, '-').slice(0, 32);
}

interface ChatListProps {
  currentUser: string;
  onLogout: () => void;
  onOpenUpdates: () => void;
  hasUnseenUpdate: boolean;
  onOpenChat: (chatId: string, chatMode: 'group' | 'dm', dmUser?: string) => void;
  onJoinVoice: (roomId: string, title: string) => void;
  activeChatId?: string | null;
}

interface AppUser {
  login: string;
  avatar?: string;
  description?: string;
}

interface ServerData {
  id: string;
  name: string;
  owner: string;
  members?: Record<string, boolean>;
  textChannels?: Record<string, { name: string; createdAt?: number }>;
  voiceChannels?: Record<string, { name: string; createdAt?: number }>;
}

export default function ChatList({
  currentUser,
  onLogout,
  onOpenUpdates,
  hasUnseenUpdate,
  onOpenChat,
  onJoinVoice,
  activeChatId,
}: ChatListProps) {
  const [users, setUsers] = useState<Record<string, AppUser>>({});
  const [friends, setFriends] = useState<string[]>([]);
  const [servers, setServers] = useState<ServerData[]>([]);
  const [selectedServerId, setSelectedServerId] = useState('friends');
  const [search, setSearch] = useState('');
  const [friendLogin, setFriendLogin] = useState('');
  const [serverName, setServerName] = useState('');
  const [memberLogin, setMemberLogin] = useState('');
  const [textChannelName, setTextChannelName] = useState('');
  const [voiceChannelName, setVoiceChannelName] = useState('');
  const [panelError, setPanelError] = useState('');
  const [voiceCounts, setVoiceCounts] = useState<Record<string, number>>({});
  const [showCreateServer, setShowCreateServer] = useState(false);
  const [showProfileSettings, setShowProfileSettings] = useState(false);
  const [draftDescription, setDraftDescription] = useState('');
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const selectedServer = servers.find((s) => s.id === selectedServerId) || null;
  const visibleFriends = friends.filter((f) => f.includes(search.trim().toLowerCase()));
  const currentProfile = users[currentUser] || { login: currentUser };

  useEffect(() => {
    setDraftDescription(currentProfile.description || '');
  }, [currentProfile.description]);

  const isCreator = (login: string) => login.toLowerCase() === 'usershivr';

  const CreatorCrown = ({ login }: { login: string }) => (
    isCreator(login) ? (
      <span title="создатель мессенджера" className="inline-flex items-center justify-center text-amber-300 drop-shadow-[0_0_8px_rgba(251,191,36,0.55)]">
        <Crown className="w-4 h-4 fill-amber-300/30" />
      </span>
    ) : null
  );

  const renderUserAvatar = (login: string, size = 40) => {
    const profile = users[login];
    const style = { width: size, height: size, minWidth: size, minHeight: size };
    if (profile?.avatar) {
      return <img src={profile.avatar} alt={login} className="rounded-2xl object-cover" style={style} />;
    }
    return (
      <div className="rounded-2xl bg-[#5865f2] flex items-center justify-center text-white font-black" style={style}>
        {login[0]?.toUpperCase()}
      </div>
    );
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = async () => {
      await fbSet(ref(db, `users/${currentUser}/avatar`), reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  const saveProfile = async () => {
    await fbSet(ref(db, `users/${currentUser}/description`), draftDescription.trim());
    setShowProfileSettings(false);
  };

  useEffect(() => {
    const usersRef = ref(db, 'users');
    onValue(usersRef, (snap) => setUsers(snap.val() || {}));
    return () => off(usersRef);
  }, []);

  useEffect(() => {
    const friendsRef = ref(db, `friends/${currentUser}`);
    onValue(friendsRef, (snap) => setFriends(Object.keys(snap.val() || {})));
    return () => off(friendsRef);
  }, [currentUser]);

  useEffect(() => {
    const serversRef = ref(db, 'servers');
    onValue(serversRef, (snap) => {
      const data = snap.val() || {};
      const list = Object.entries(data)
        .map(([id, value]: [string, any]) => ({ id, ...(value || {}) }))
        .filter((server: ServerData) => !!server.members?.[currentUser]);
      setServers(list);
      if (selectedServerId !== 'friends' && !list.some((s) => s.id === selectedServerId)) {
        setSelectedServerId('friends');
      }
    });
    return () => off(serversRef);
  }, [currentUser, selectedServerId]);

  useEffect(() => {
    const roomsRef = ref(db, 'voiceRooms');
    onValue(roomsRef, (snap) => {
      const data = snap.val() || {};
      const counts: Record<string, number> = {};
      Object.entries(data).forEach(([roomId, room]: [string, any]) => {
        counts[roomId] = Object.keys(room?.participants || {}).length;
      });
      setVoiceCounts(counts);
    });
    return () => off(roomsRef);
  }, []);

  const createServer = async () => {
    const name = serverName.trim();
    setPanelError('');
    if (name.length < 2) { setPanelError('Название сервера слишком короткое'); return; }
    const serverRef = push(ref(db, 'servers'));
    const serverId = serverRef.key!;
    const generalId = 'general';
    const voiceId = 'voice';
    await fbSet(serverRef, {
      name,
      owner: currentUser,
      createdAt: Date.now(),
      members: { [currentUser]: true },
      textChannels: { [generalId]: { name: 'чат', createdAt: Date.now() } },
      voiceChannels: { [voiceId]: { name: 'голос', createdAt: Date.now() } },
    });
    setServerName('');
    setShowCreateServer(false);
    setSelectedServerId(serverId);
    onOpenChat(`${serverId}/${generalId}`, 'group');
  };

  const addFriend = async () => {
    const login = cleanId(friendLogin);
    setPanelError('');
    if (!login || login === currentUser) return;
    const snap = await get(ref(db, `users/${login}`));
    if (!snap.exists()) { setPanelError('Такого логина нет'); return; }
    await fbSet(ref(db, `friends/${currentUser}/${login}`), true);
    await fbSet(ref(db, `friends/${login}/${currentUser}`), true);
    setFriendLogin('');
  };

  const addMember = async () => {
    if (!selectedServer) return;
    const login = cleanId(memberLogin);
    setPanelError('');
    if (!login) return;
    const snap = await get(ref(db, `users/${login}`));
    if (!snap.exists()) { setPanelError('Такого логина нет'); return; }
    await fbSet(ref(db, `servers/${selectedServer.id}/members/${login}`), true);
    setMemberLogin('');
  };

  const addTextChannel = async () => {
    if (!selectedServer) return;
    const id = cleanId(textChannelName);
    if (!id) return;
    await fbSet(ref(db, `servers/${selectedServer.id}/textChannels/${id}`), { name: textChannelName.trim(), createdAt: Date.now() });
    setTextChannelName('');
  };

  const addVoiceChannel = async () => {
    if (!selectedServer) return;
    const id = cleanId(voiceChannelName);
    if (!id) return;
    await fbSet(ref(db, `servers/${selectedServer.id}/voiceChannels/${id}`), { name: voiceChannelName.trim(), createdAt: Date.now() });
    setVoiceChannelName('');
  };

  const serverInitial = (name: string) => name.trim().slice(0, 2).toUpperCase();

  const textChannels = useMemo(() => Object.entries(selectedServer?.textChannels || {}), [selectedServer]);
  const voiceChannels = useMemo(() => Object.entries(selectedServer?.voiceChannels || {}), [selectedServer]);
  const members = useMemo(() => Object.keys(selectedServer?.members || {}), [selectedServer]);

  return (
    <div className="nova-shell">
      {showProfileSettings && (
        <div className="fixed inset-0 z-[160] bg-black/70 backdrop-blur-md flex items-start sm:items-center justify-center p-3 overflow-y-auto" onClick={() => setShowProfileSettings(false)}>
          <div className="w-full max-w-md rounded-3xl border border-white/10 bg-[#10131e]/95 shadow-2xl overflow-hidden animate-fade-in-scale" onClick={(e) => e.stopPropagation()}>
            <div className="p-5 border-b border-white/10 flex items-center justify-between">
              <div>
                <p className="text-xs uppercase tracking-[0.18em] text-[#7dd3fc]">profile</p>
                <h3 className="text-white text-xl font-black flex items-center gap-2">
                  {currentUser}
                  <CreatorCrown login={currentUser} />
                </h3>
              </div>
              <button onClick={() => setShowProfileSettings(false)} className="w-10 h-10 rounded-2xl bg-white/5 text-[#a6adc8] hover:text-white hover:bg-white/10 flex items-center justify-center">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="flex items-center gap-4">
                <div className="relative">
                  {renderUserAvatar(currentUser, 82)}
                  <button onClick={() => avatarInputRef.current?.click()} className="absolute -bottom-2 -right-2 w-10 h-10 rounded-2xl bg-[#5865f2] text-white flex items-center justify-center shadow-lg">
                    <Camera className="w-4 h-4" />
                  </button>
                  <input ref={avatarInputRef} type="file" accept="image/*" className="hidden" onChange={handleAvatarUpload} />
                </div>
                <div className="min-w-0">
                  <p className="text-white font-black text-lg truncate flex items-center gap-2">
                    {currentUser}
                    <CreatorCrown login={currentUser} />
                  </p>
                  <p className="text-[#20c997] text-sm">online</p>
                </div>
              </div>

              <label className="block rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                <span className="text-xs text-[#8b93ad] mb-2 block">Описание</span>
                <textarea
                  value={draftDescription}
                  onChange={(e) => setDraftDescription(e.target.value.slice(0, 140))}
                  rows={4}
                  className="w-full bg-transparent text-white outline-none resize-none"
                  placeholder="Напиши описание профиля"
                />
              </label>

              <button onClick={saveProfile} className="w-full rounded-2xl bg-[#5865f2] py-3 text-white font-black flex items-center justify-center gap-2">
                <Save className="w-4 h-4" /> Сохранить
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="nova-server-rail">
        <button
          onClick={() => setSelectedServerId('friends')}
          className={`nova-server-button ${selectedServerId === 'friends' ? 'nova-server-active' : ''}`}
          title="Друзья"
        >
          <span className="nova-server-icon bg-[#5865f2]"><MessageCircle className="w-5 h-5" /></span>
        </button>
        <div className="nova-rail-separator" />
        {servers.map((server, index) => (
          <button
            key={server.id}
            onClick={() => setSelectedServerId(server.id)}
            className={`nova-server-button ${selectedServerId === server.id ? 'nova-server-active' : ''}`}
            title={server.name}
          >
            <span className={`nova-server-icon ${index % 2 ? 'bg-[#20c997]' : 'bg-[#4dabf7]'}`}>{serverInitial(server.name)}</span>
          </button>
        ))}
        <button onClick={() => setShowCreateServer(true)} className="nova-server-button" title="Создать сервер">
          <span className="nova-server-icon bg-white/[0.06] text-[#8be9c7]"><Plus className="w-5 h-5" /></span>
        </button>
      </div>

      <div className="nova-channel-panel">
        <div className="nova-panel-header">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#7dd3fc]">Nova</p>
            <h1 className="text-white text-xl font-black leading-tight truncate">
              {selectedServerId === 'friends' ? 'Друзья' : selectedServer?.name}
            </h1>
            <p className="text-[#7f869d] text-xs mt-1 truncate">
              {selectedServerId === 'friends' ? `ты: ${currentUser}` : `${members.length} участников`}
            </p>
          </div>
          <div className="flex gap-1">
            <button onClick={onOpenUpdates} className="relative nova-icon-button">
              <Bell className="w-5 h-5" />
              {hasUnseenUpdate && <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-[#20c997]" />}
            </button>
            <button onClick={onLogout} className="nova-icon-button hover:text-red-300">
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </div>

        {showCreateServer && (
          <div className="m-3 rounded-2xl border border-white/10 bg-white/[0.04] p-3">
            <div className="flex items-center justify-between mb-2">
              <p className="text-white text-sm font-bold">Новый сервер</p>
              <button onClick={() => setShowCreateServer(false)} className="text-[#8b93ad]"><X className="w-4 h-4" /></button>
            </div>
            <div className="flex gap-2">
              <input value={serverName} onChange={(e) => setServerName(e.target.value)} placeholder="название" className="nova-mini-input" />
              <button onClick={createServer} className="nova-mini-button">Создать</button>
            </div>
          </div>
        )}

        <div className="px-3 pb-3">
          <label className="nova-search">
            <Search className="w-4 h-4 text-[#687086]" />
            <input ref={searchRef} value={search} onChange={(e) => setSearch(e.target.value)} placeholder={selectedServerId === 'friends' ? 'Поиск друзей' : 'Поиск каналов'} />
          </label>
        </div>

        {panelError && <p className="mx-4 mb-2 text-red-300 text-xs">{panelError}</p>}

        <div className="nova-scroll">
          {selectedServerId === 'friends' ? (
            <>
              <div className="nova-section-title">Добавить друга</div>
              <div className="px-2 pb-3 flex gap-2">
                <input value={friendLogin} onChange={(e) => setFriendLogin(cleanId(e.target.value))} placeholder="логин друга" className="nova-mini-input" />
                <button onClick={addFriend} className="nova-mini-button"><UserPlus className="w-4 h-4" /></button>
              </div>

              <div className="nova-section-title">Личные сообщения</div>
              {visibleFriends.length === 0 && (
                <div className="mx-2 rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-[#8b93ad] text-sm">
                  Добавь друга по логину, и он появится здесь.
                </div>
              )}
              {visibleFriends.map((friend) => {
                const dmId = getDmId(currentUser, friend);
                return (
                  <button key={friend} onClick={() => onOpenChat(dmId, 'dm', friend)} className={`nova-dm-row ${activeChatId === dmId ? 'nova-row-active' : ''}`}>
                    <div className="shrink-0">{renderUserAvatar(friend, 40)}</div>
                    <div className="min-w-0 flex-1 text-left">
                      <p className="text-white text-sm font-bold truncate flex items-center gap-1.5">
                        {friend}
                        <CreatorCrown login={friend} />
                      </p>
                      <p className="text-[#7f869d] text-xs truncate">личный чат</p>
                    </div>
                  </button>
                );
              })}
            </>
          ) : selectedServer ? (
            <>
              <div className="nova-section-title">Текстовые каналы</div>
              {textChannels.map(([id, channel]) => {
                const chatId = `${selectedServer.id}/${id}`;
                return (
                  <button key={id} onClick={() => onOpenChat(chatId, 'group')} className={`nova-channel-row ${activeChatId === chatId ? 'nova-row-active' : ''}`}>
                    <Hash className="w-5 h-5 text-[#8b93ad]" />
                    <div className="min-w-0 flex-1 text-left">
                      <p className="text-white text-sm font-bold truncate">{channel.name}</p>
                      <p className="text-[#7f869d] text-xs truncate">текстовый канал</p>
                    </div>
                  </button>
                );
              })}
              <div className="px-2 py-2 flex gap-2">
                <input value={textChannelName} onChange={(e) => setTextChannelName(e.target.value)} placeholder="новый канал" className="nova-mini-input" />
                <button onClick={addTextChannel} className="nova-mini-button"><Plus className="w-4 h-4" /></button>
              </div>

              <div className="nova-section-title">Голосовые каналы</div>
              {voiceChannels.map(([id, channel]) => {
                const roomId = `${selectedServer.id}_${id}`;
                return (
                  <button key={id} onClick={() => onJoinVoice(roomId, `${selectedServer.name} / ${channel.name}`)} className="nova-channel-row">
                    <Headphones className="w-5 h-5 text-[#20c997]" />
                    <div className="min-w-0 flex-1 text-left">
                      <p className="text-white text-sm font-bold truncate">{channel.name}</p>
                      <p className="text-[#7f869d] text-xs truncate">{voiceCounts[roomId] || 0} в голосе</p>
                    </div>
                    <Mic className="w-4 h-4 text-[#7f869d]" />
                  </button>
                );
              })}
              <div className="px-2 py-2 flex gap-2">
                <input value={voiceChannelName} onChange={(e) => setVoiceChannelName(e.target.value)} placeholder="новый войс" className="nova-mini-input" />
                <button onClick={addVoiceChannel} className="nova-mini-button"><Plus className="w-4 h-4" /></button>
              </div>

              <div className="nova-section-title">Участники</div>
              <div className="px-2 pb-3 flex gap-2">
                <input value={memberLogin} onChange={(e) => setMemberLogin(cleanId(e.target.value))} placeholder="логин" className="nova-mini-input" />
                <button onClick={addMember} className="nova-mini-button"><UserPlus className="w-4 h-4" /></button>
              </div>
              <div className="px-2 pb-4 flex flex-wrap gap-2">
                {members.map((member) => (
                  <span key={member} className="rounded-full bg-white/[0.06] border border-white/10 px-3 py-1 text-xs text-[#d6dcff]">{member}</span>
                ))}
              </div>
            </>
          ) : null}
        </div>

        <button className="nova-bottom-profile text-left" onClick={() => setShowProfileSettings(true)}>
          {renderUserAvatar(currentUser, 40)}
          <div className="min-w-0 flex-1">
            <p className="text-white text-sm font-black truncate flex items-center gap-1.5">
              {currentUser}
              <CreatorCrown login={currentUser} />
            </p>
            <p className="text-[#20c997] text-xs">online</p>
          </div>
          <Settings2 className="w-4 h-4 text-[#8b93ad]" />
        </button>
      </div>
    </div>
  );
}
