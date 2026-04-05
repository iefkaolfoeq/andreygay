'use client';

import { useState, useEffect } from 'react';
import { db } from '@/lib/firebase';
import { ref, onValue, off, set as fbSet, get } from 'firebase/database';
import Login from '@/components/Login';
import ChatList from '@/components/ChatList';
import Chat from '@/components/Chat';
import VideoCall from '@/components/VideoCall';
import GroupCall from '@/components/GroupCall';
import { MessageCircle, Phone, PhoneOff } from 'lucide-react';

const ALL_USERS = ['Андрей', 'Влад', 'Эмиль', 'Эдик'];
const USER_GRADIENTS: Record<string, string> = {
  'Андрей': 'from-blue-500 to-cyan-400',
  'Влад': 'from-purple-500 to-pink-400',
  'Эмиль': 'from-orange-500 to-yellow-400',
  'Эдик': 'from-emerald-500 to-teal-400',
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

  // Block native copy, cut, and context menu globally
  useEffect(() => {
    const blockCopy = (e: ClipboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      e.preventDefault();
    };
    const blockCtx = (e: MouseEvent) => { e.preventDefault(); };
    document.addEventListener('copy', blockCopy, true);
    document.addEventListener('cut', blockCopy, true);
    document.addEventListener('contextmenu', blockCtx, true);
    return () => {
      document.removeEventListener('copy', blockCopy, true);
      document.removeEventListener('cut', blockCopy, true);
      document.removeEventListener('contextmenu', blockCtx, true);
    };
  }, []);
  const [activeChat, setActiveChat] = useState<ActiveChat | null>(null);
  const [incomingCall, setIncomingCall] = useState<IncomingCall | null>(null);
  const [activeCall, setActiveCall] = useState<{ target: string; type: 'audio' | 'video'; isGroup: boolean } | null>(null);
  const [avatars, setAvatars] = useState<Record<string, string>>({});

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
