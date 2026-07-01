'use client';

import { useState, useEffect } from 'react';
import { db } from '@/lib/firebase';
import { ref, onValue, off, set as fbSet, get } from 'firebase/database';
import Login from '@/components/Login';
import ChatList from '@/components/ChatList';
import Chat from '@/components/Chat';
import VideoCall from '@/components/VideoCall';
import GroupCall from '@/components/GroupCall';
import { Download, Hash, Maximize2, Phone, PhoneOff, Rocket, Server, Wrench, X } from 'lucide-react';

const USER_GRADIENTS: Record<string, string> = {
  'Андрей': 'from-blue-500 to-cyan-400',
  'Влад': 'from-purple-500 to-pink-400',
  'Эмиль': 'from-orange-500 to-yellow-400',
  'Эдик': 'from-emerald-500 to-teal-400',
};

const APP_UPDATE = {
  version: '2.0 Nova',
  added: [
    'Новый интерфейс Nova: серверная панель, каналы и плотная навигация',
    'Серверы как в Discord: Codeyard, Afterdark и Schoolyard',
    'Отдельная история сообщений для каждого серверного канала',
    'Переработанный мобильный список: серверы сверху, каналы ниже',
    'Новый профиль внизу панели и компактные быстрые настройки',
  ],
  fixed: [
    'Мобильные модалки и скролл больше не перекрывают экран',
    'Контекстное меню сообщений не улетает за границы',
    'Групповые звонки устойчивее восстанавливают соединения',
    'Панель чатов стала легче для телефона и ПК',
  ],
};
const DESKTOP_DOWNLOAD_URL = 'https://github.com/iefkaolfoeq/messangerpop/releases/download/v1.0.0/Messenger.exe';
const DESKTOP_PROMPT_KEY = `desktop_app_prompt_seen_${APP_UPDATE.version}`;

interface ActiveChat {
  chatId: string;
  chatMode: 'group' | 'dm';
  dmUser?: string;
}

interface IncomingCall {
  from: string;
  type: 'audio' | 'video';
  isGroup?: boolean;
  roomId?: string;
  title?: string;
}

export default function Home() {
  const [currentUser, setCurrentUser] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [showUpdateModal, setShowUpdateModal] = useState(false);
  const [hasUnseenUpdate, setHasUnseenUpdate] = useState(false);
  const [showDesktopPrompt, setShowDesktopPrompt] = useState(false);

  // Restore session from localStorage
  useEffect(() => {
    const restore = async () => {
      try {
      const saved = localStorage.getItem('currentUser');
      if (saved) {
        const snap = await get(ref(db, `users/${saved}`));
        if (snap.exists()) {
          setCurrentUser(saved);
        } else {
          localStorage.removeItem('currentUser');
        }
      }
      } catch {}
      setLoaded(true);
    };
    restore();
  }, []);

  // Block native copy, cut globally
  useEffect(() => {
    const blockCopy = (e: ClipboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      e.preventDefault();
    };
    document.addEventListener('copy', blockCopy, true);
    document.addEventListener('cut', blockCopy, true);
    return () => {
      document.removeEventListener('copy', blockCopy, true);
      document.removeEventListener('cut', blockCopy, true);
    };
  }, []);

  const [activeChat, setActiveChat] = useState<ActiveChat | null>(null);
  const [incomingCall, setIncomingCall] = useState<IncomingCall | null>(null);
  const [activeCall, setActiveCall] = useState<{ target: string; type: 'audio' | 'video'; isGroup: boolean; roomId?: string; title?: string } | null>(null);
  const [callMinimized, setCallMinimized] = useState(false);
  const [avatars, setAvatars] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!currentUser) return;
    try {
      const seenVersion = localStorage.getItem(`update_seen_${currentUser}`);
      if (seenVersion !== APP_UPDATE.version) {
        setHasUnseenUpdate(true);
        setShowUpdateModal(true);
      } else {
        setHasUnseenUpdate(false);
      }
    } catch {}
  }, [currentUser]);

  // Load avatars from cache
  useEffect(() => {
    try {
      const cached = localStorage.getItem('avatars');
      if (cached) setAvatars(JSON.parse(cached));
    } catch {}
  }, []);

  // Suggest desktop app when user opens website from PC browser
  useEffect(() => {
    try {
      const seen = localStorage.getItem(DESKTOP_PROMPT_KEY) === '1';
      const isDesktop = window.innerWidth >= 1024;
      const isElectron = navigator.userAgent.toLowerCase().includes('electron');
      if (!seen && isDesktop && !isElectron) {
        setShowDesktopPrompt(true);
      }
    } catch {}
  }, []);

  // Global incoming call listener — works from ANY screen (chat list or chat)
  useEffect(() => {
    if (!currentUser) return;
    const callRef = ref(db, `calls/${currentUser}`);
    onValue(callRef, (snapshot) => {
      const data = snapshot.val();
      if (data && data.status === 'ringing' && !activeCall) {
        setIncomingCall({ from: data.from, type: data.type, isGroup: data.isGroup || false, roomId: data.roomId, title: data.title });
      } else if (!data) {
        setIncomingCall(null);
      }
    });
    return () => off(callRef);
  }, [currentUser, activeCall]);

  const answerCall = async () => {
    if (!incomingCall || !currentUser) return;
    fbSet(ref(db, `calls/${currentUser}`), null);
    // Trust the flags carried by the incoming call itself instead of probing a
    // global groupCall node (a stale node there used to turn every 1:1 call into
    // a group call, so the caller and callee ended up in different rooms).
    if (incomingCall.isGroup) {
      setActiveCall({ target: '', type: incomingCall.type, isGroup: true, roomId: incomingCall.roomId, title: incomingCall.title });
    } else {
      setActiveCall({ target: incomingCall.from, type: incomingCall.type, isGroup: false });
    }
    setIncomingCall(null);
  };

  const declineCall = () => {
    if (!currentUser) return;
    fbSet(ref(db, `calls/${currentUser}`), null);
    setIncomingCall(null);
  };

  const endCall = () => {
    if (!currentUser || !activeCall) return;
    fbSet(ref(db, `calls/${currentUser}`), null);
    if (!activeCall.isGroup && activeCall.target) {
      // Signal the other peer that the call is over (covers ending from the
      // minimized mini-bar, where the in-call hangup button isn't used).
      const roomId = [currentUser, activeCall.target].sort().join('-');
      fbSet(ref(db, `rooms/${roomId}/ended`), true);
      fbSet(ref(db, `calls/${activeCall.target}`), null);
    }
    setActiveCall(null);
    setCallMinimized(false);
  };

  const handleLogin = (user: string) => {
    setCurrentUser(user);
    try { localStorage.setItem('currentUser', user); } catch {}
  };

  const handleLogout = () => {
    setCurrentUser(null);
    setActiveChat(null);
    try { localStorage.removeItem('currentUser'); } catch {}
  };

  const closeUpdateModal = () => {
    if (!currentUser) {
      setShowUpdateModal(false);
      return;
    }
    try { localStorage.setItem(`update_seen_${currentUser}`, APP_UPDATE.version); } catch {}
    setHasUnseenUpdate(false);
    setShowUpdateModal(false);
  };

  const openUpdateModal = () => {
    setShowUpdateModal(true);
  };

  const closeDesktopPrompt = () => {
    try { localStorage.setItem(DESKTOP_PROMPT_KEY, '1'); } catch {}
    setShowDesktopPrompt(false);
  };

  if (!loaded) {
    return (
      <div className="flex items-center justify-center h-screen bg-[#0a0a12]">
        <div className="w-10 h-10 rounded-full border-2 border-[#7c6aff] border-t-transparent animate-spin" />
      </div>
    );
  }

  if (!currentUser) {
    return <Login onSelect={handleLogin} />;
  }

  const renderCallerAvatar = (name: string) => {
    if (avatars[name]) {
      return <img src={avatars[name]} alt="" className="w-full h-full object-cover" />;
    }
    return <span className="text-3xl font-bold text-white">{name[0]}</span>;
  };

  return (
    <div className="app-layout">
      {activeCall && (
        activeCall.isGroup ? (
          <div className={callMinimized ? 'call-hidden-host' : 'call-overlay-host'}>
            <GroupCall
              currentUser={currentUser}
              callType={activeCall.type}
              roomId={activeCall.roomId}
              title={activeCall.title}
              onMinimize={() => setCallMinimized(true)}
              onEnd={() => { setActiveCall(null); setCallMinimized(false); }}
            />
          </div>
        ) : (
          <div className={callMinimized ? 'call-hidden-host' : 'call-overlay-host'}>
            <VideoCall
              currentUser={currentUser}
              otherUser={activeCall.target}
              callType={activeCall.type}
              onEnd={endCall}
              onMinimize={() => setCallMinimized(true)}
            />
          </div>
        )
      )}

      {activeCall && callMinimized && (
        <div className="call-mini-bar animate-slide-up">
          <button onClick={() => setCallMinimized(false)} className="call-mini-main">
            <span className="call-mini-dot" />
            <span className="min-w-0">
              <span className="block text-white text-sm font-black truncate">
                {activeCall.isGroup ? (activeCall.title || 'Голосовой канал') : (activeCall.target || 'Звонок')}
              </span>
              <span className="block text-[#20c997] text-xs">
                {activeCall.isGroup ? 'вы в голосе, можно писать в чатах' : 'вы в звонке, можно писать в чатах'}
              </span>
            </span>
            <Maximize2 className="w-4 h-4 text-[#9aa3bd] shrink-0" />
          </button>
          <button
            onClick={() => { if (activeCall.isGroup) { setActiveCall(null); setCallMinimized(false); } else { endCall(); } }}
            className="call-mini-end"
          >
            <PhoneOff className="w-4 h-4" />
          </button>
        </div>
      )}

      {showDesktopPrompt && (
        <div className="fixed top-4 right-4 z-[120] w-[340px] max-w-[calc(100vw-2rem)] rounded-2xl border border-[#7c6aff]/25 bg-[#12121e]/95 backdrop-blur-xl shadow-2xl shadow-[#7c6aff]/20 animate-slide-in-right">
          <div className="p-4 border-b border-white/10 flex items-start justify-between gap-3">
            <div>
              <p className="text-white text-sm font-semibold">Есть версия для ПК</p>
              <p className="text-[#9a97b5] text-xs mt-1">Установи Messenger для более стабильной работы и уведомлений.</p>
            </div>
            <button onClick={closeDesktopPrompt} className="w-7 h-7 rounded-lg bg-white/5 hover:bg-white/10 text-[#9f9bb8] hover:text-white transition-all flex items-center justify-center">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="p-4 grid gap-2">
            <a
              href={DESKTOP_DOWNLOAD_URL}
              target="_blank"
              rel="noreferrer"
              onClick={closeDesktopPrompt}
              className="w-full rounded-xl bg-gradient-to-r from-[#7c6aff] to-[#ff6ab0] py-2.5 text-white text-sm font-semibold flex items-center justify-center gap-2 hover:shadow-lg hover:shadow-[#7c6aff]/25 transition-all"
            >
              <Download className="w-4 h-4" /> Скачать приложение для ПК
            </a>
            <button onClick={closeDesktopPrompt} className="w-full rounded-xl bg-white/5 py-2 text-[#aaa7c8] text-sm hover:bg-white/10 transition-all">
              Позже
            </button>
          </div>
        </div>
      )}

      {showUpdateModal && (
        <div className="fixed inset-0 z-[110] bg-black/75 backdrop-blur-md flex items-start sm:items-center justify-center px-3 sm:px-4 py-3 sm:py-4 overflow-y-auto">
          <div className="glass-strong w-full max-w-xl max-h-[calc(100dvh-1.5rem)] rounded-3xl sm:rounded-[32px] border border-white/10 shadow-2xl shadow-[#7c6aff]/20 animate-fade-in-scale overflow-y-auto">
            <div className="sticky top-0 z-10 p-4 sm:p-7 bg-[#12121e]/95 sm:bg-gradient-to-r sm:from-[#7c6aff]/20 sm:to-[#ff6ab0]/10 backdrop-blur-xl border-b border-white/10">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#7c6aff]/15 text-[#d7d1ff] text-xs font-semibold mb-3">
                    <Rocket className="w-3.5 h-3.5" /> Обновление {APP_UPDATE.version}
                  </div>
                  <h2 className="text-white text-xl sm:text-2xl font-bold">Что нового в обновлении</h2>
                  <p className="text-[#aaa7c8] text-sm mt-1">Новые функции и последние исправления после обновы.</p>
                </div>
                <button onClick={closeUpdateModal} className="w-10 h-10 rounded-2xl bg-white/10 hover:bg-white/15 text-[#d5d2e8] hover:text-white transition-all flex items-center justify-center shrink-0">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-4 sm:p-7 grid gap-4 sm:gap-5">
              <div className="rounded-2xl sm:rounded-3xl border border-emerald-400/15 bg-emerald-400/5 p-4">
                <div className="flex items-center gap-2 text-emerald-300 font-semibold mb-3">
                  <Rocket className="w-4 h-4" /> Добавлено
                </div>
                <div className="space-y-2">
                  {APP_UPDATE.added.map((item) => (
                    <div key={item} className="text-sm text-[#e7e7f2]">+ {item}</div>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl sm:rounded-3xl border border-sky-400/15 bg-sky-400/5 p-4">
                <div className="flex items-center gap-2 text-sky-300 font-semibold mb-3">
                  <Wrench className="w-4 h-4" /> Исправлено
                </div>
                <div className="space-y-2">
                  {APP_UPDATE.fixed.map((item) => (
                    <div key={item} className="text-sm text-[#e7e7f2]">- {item}</div>
                  ))}
                </div>
              </div>

              <button onClick={closeUpdateModal} className="w-full rounded-2xl bg-gradient-to-r from-[#7c6aff] to-[#ff6ab0] py-3 text-white font-semibold hover:shadow-lg hover:shadow-[#7c6aff]/25 transition-all active:scale-[0.99]">
                Понятно
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Global incoming call overlay */}
      {incomingCall && (
        <div className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-md flex items-center justify-center">
          <div className="glass-strong rounded-3xl p-8 text-center max-w-sm mx-4 animate-fade-in-scale">
            <div className={`w-24 h-24 rounded-full bg-gradient-to-br ${USER_GRADIENTS[incomingCall.from] || 'from-gray-500 to-gray-600'} flex items-center justify-center mx-auto mb-5 overflow-hidden animate-pulse-glow`}>
              {renderCallerAvatar(incomingCall.from)}
            </div>
            <h3 className="text-white text-xl font-bold mb-1">{incomingCall.from}</h3>
            <p className="text-[#8888a0] text-sm mb-6">
              {incomingCall.isGroup ? 'Групповой звонок' : (incomingCall.type === 'video' ? 'Видеозвонок' : 'Аудиозвонок')}
            </p>
            <div className="flex items-center justify-center gap-6">
              <button
                onClick={declineCall}
                className="w-16 h-16 rounded-full bg-red-500 flex items-center justify-center hover:bg-red-600 active:scale-90 transition-all shadow-lg shadow-red-500/30"
              >
                <PhoneOff className="w-7 h-7 text-white" />
              </button>
              <button
                onClick={answerCall}
                className="w-16 h-16 rounded-full bg-emerald-500 flex items-center justify-center hover:bg-emerald-600 active:scale-90 transition-all shadow-lg shadow-emerald-500/30 animate-pulse-glow"
              >
                <Phone className="w-7 h-7 text-white" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sidebar */}
      <div className="sidebar">
        <ChatList
          currentUser={currentUser}
          onLogout={handleLogout}
          onOpenUpdates={openUpdateModal}
          hasUnseenUpdate={hasUnseenUpdate}
          onOpenChat={(chatId, chatMode, dmUser) => setActiveChat({ chatId, chatMode, dmUser })}
          onJoinVoice={(roomId, title) => { setActiveCall({ target: '', type: 'audio', isGroup: true, roomId, title }); setCallMinimized(false); }}
          activeChatId={activeChat?.chatId || null}
        />
      </div>

      {/* Chat panel */}
      {activeChat ? (
        <div className="chat-panel">
          <Chat
            currentUser={currentUser}
            chatId={activeChat.chatId}
            chatMode={activeChat.chatMode}
            dmUser={activeChat.dmUser}
            onBack={() => setActiveChat(null)}
            onStartCall={(target, type, isGroup, roomId, title) => { setActiveCall({ target, type, isGroup, roomId, title }); setCallMinimized(false); }}
          />
        </div>
      ) : (
        <div className="chat-panel-empty hidden md:flex">
          <div className="text-center animate-fade-in-up max-w-md px-8">
            <div className="w-24 h-24 rounded-[28px] bg-[#5865f2] flex items-center justify-center mx-auto mb-5 shadow-2xl shadow-[#5865f2]/20">
              <Server className="w-11 h-11 text-white" />
            </div>
            <h2 className="text-white text-3xl font-black mb-2">Nova Messenger</h2>
            <p className="text-[#8b93ad] text-sm leading-relaxed mb-5">
              Выбери сервер, канал или личный чат слева. Теперь переписки живут отдельно, как в нормальном серверном мессенджере.
            </p>
            <div className="inline-flex items-center gap-2 rounded-2xl bg-white/[0.06] border border-white/10 px-4 py-2 text-[#d6dcff] text-sm">
              <Hash className="w-4 h-4" /> серверы готовы
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
