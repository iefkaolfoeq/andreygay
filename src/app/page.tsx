'use client';

import { useState, useEffect } from 'react';
import { db } from '@/lib/firebase';
import { ref, onValue, off, set as fbSet, get } from 'firebase/database';
import Login from '@/components/Login';
import ChatList from '@/components/ChatList';
import Chat from '@/components/Chat';
import VideoCall from '@/components/VideoCall';
import GroupCall from '@/components/GroupCall';
import { MessageCircle, Phone, PhoneOff, Rocket, Wrench, X } from 'lucide-react';

const ALL_USERS = ['Андрей', 'Влад', 'Эмиль', 'Эдик'];
const USER_GRADIENTS: Record<string, string> = {
  'Андрей': 'from-blue-500 to-cyan-400',
  'Влад': 'from-purple-500 to-pink-400',
  'Эмиль': 'from-orange-500 to-yellow-400',
  'Эдик': 'from-emerald-500 to-teal-400',
};

const APP_UPDATE = {
  version: '2026.04.09-1',
  added: [
    'Анимированные настройки с шестерёнкой',
    'Смена никнейма, аватарки и описания',
    'Стикер рядом с ником: фото или видео до 5 секунд',
    'Настройки уведомлений для телефона и ПК',
  ],
  fixed: [
    'Исправлена работа ПКМ и кастомного меню в приложении для ПК',
    'Улучшено подключение участников в групповом звонке',
    'Стабилизировано воспроизведение звука нескольких участников',
  ],
};

interface ActiveChat {
  chatId: string;
  chatMode: 'group' | 'dm';
  dmUser?: string;
}

interface IncomingCall {
  from: string;
  type: 'audio' | 'video';
  isGroup?: boolean;
}

export default function Home() {
  const [currentUser, setCurrentUser] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [showUpdateModal, setShowUpdateModal] = useState(false);

  // Restore session from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem('currentUser');
      if (saved && ALL_USERS.includes(saved)) {
        setCurrentUser(saved);
      }
    } catch {}
    setLoaded(true);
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
  const [activeCall, setActiveCall] = useState<{ target: string; type: 'audio' | 'video'; isGroup: boolean } | null>(null);
  const [avatars, setAvatars] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!currentUser) return;
    try {
      const seenVersion = localStorage.getItem(`update_seen_${currentUser}`);
      if (seenVersion !== APP_UPDATE.version) {
        setShowUpdateModal(true);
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

  // Global incoming call listener — works from ANY screen (chat list or chat)
  useEffect(() => {
    if (!currentUser) return;
    const callRef = ref(db, `calls/${currentUser}`);
    onValue(callRef, (snapshot) => {
      const data = snapshot.val();
      if (data && data.status === 'ringing' && !activeCall) {
        setIncomingCall({ from: data.from, type: data.type, isGroup: data.isGroup || false });
      } else if (!data) {
        setIncomingCall(null);
      }
    });
    return () => off(callRef);
  }, [currentUser, activeCall]);

  const answerCall = async () => {
    if (!incomingCall || !currentUser) return;
    fbSet(ref(db, `calls/${currentUser}`), null);
    // Check if group call
    const gcSnap = await get(ref(db, 'groupCall/participants'));
    if (gcSnap.exists()) {
      setActiveCall({ target: '', type: incomingCall.type, isGroup: true });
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
      fbSet(ref(db, `calls/${activeCall.target}`), null);
    }
    setActiveCall(null);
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
    setShowUpdateModal(false);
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

  // Active call — full screen overlay
  if (activeCall) {
    if (activeCall.isGroup) {
      return (
        <GroupCall
          currentUser={currentUser}
          callType={activeCall.type}
          onEnd={() => setActiveCall(null)}
        />
      );
    }
    return (
      <VideoCall
        currentUser={currentUser}
        otherUser={activeCall.target}
        callType={activeCall.type}
        onEnd={endCall}
      />
    );
  }

  const renderCallerAvatar = (name: string) => {
    if (avatars[name]) {
      return <img src={avatars[name]} alt="" className="w-full h-full object-cover" />;
    }
    return <span className="text-3xl font-bold text-white">{name[0]}</span>;
  };

  return (
    <div className="app-layout">
      {showUpdateModal && (
        <div className="fixed inset-0 z-[110] bg-black/75 backdrop-blur-md flex items-center justify-center px-4">
          <div className="glass-strong w-full max-w-xl rounded-[32px] border border-white/10 shadow-2xl shadow-[#7c6aff]/20 animate-fade-in-scale overflow-hidden">
            <div className="p-6 sm:p-7 bg-gradient-to-r from-[#7c6aff]/20 to-[#ff6ab0]/10 border-b border-white/10">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#7c6aff]/15 text-[#d7d1ff] text-xs font-semibold mb-3">
                    <Rocket className="w-3.5 h-3.5" /> Обновление {APP_UPDATE.version}
                  </div>
                  <h2 className="text-white text-2xl font-bold">Что нового в обновлении</h2>
                  <p className="text-[#aaa7c8] text-sm mt-1">Новые функции и последние исправления после обновы.</p>
                </div>
                <button onClick={closeUpdateModal} className="w-10 h-10 rounded-2xl bg-white/5 hover:bg-white/10 text-[#9f9bb8] hover:text-white transition-all flex items-center justify-center">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-6 sm:p-7 grid gap-5">
              <div className="rounded-3xl border border-emerald-400/15 bg-emerald-400/5 p-4">
                <div className="flex items-center gap-2 text-emerald-300 font-semibold mb-3">
                  <Rocket className="w-4 h-4" /> Добавлено
                </div>
                <div className="space-y-2">
                  {APP_UPDATE.added.map((item) => (
                    <div key={item} className="text-sm text-[#e7e7f2]">+ {item}</div>
                  ))}
                </div>
              </div>

              <div className="rounded-3xl border border-sky-400/15 bg-sky-400/5 p-4">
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
          onOpenChat={(chatId, chatMode, dmUser) => setActiveChat({ chatId, chatMode, dmUser })}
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
            onStartCall={(target, type, isGroup) => setActiveCall({ target, type, isGroup })}
          />
        </div>
      ) : (
        <div className="chat-panel-empty hidden md:flex">
          <div className="text-center animate-fade-in-up">
            <div className="w-20 h-20 rounded-2xl bg-[#161625] flex items-center justify-center mx-auto mb-4">
              <MessageCircle className="w-10 h-10 text-[#333]" />
            </div>
            <p className="text-[#444] text-sm">Выберите чат</p>
          </div>
        </div>
      )}
    </div>
  );
}
