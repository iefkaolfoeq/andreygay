'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { db } from '@/lib/firebase';
import {
  ref,
  push,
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
  Check,
  CheckCheck,
} from 'lucide-react';
import VideoCall from '@/components/VideoCall';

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
  const [incomingCall, setIncomingCall] = useState<{
    from: string;
    type: 'audio' | 'video';
  } | null>(null);
  const [otherUserOnline, setOtherUserOnline] = useState(false);
  const [otherUserTyping, setOtherUserTyping] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesAreaRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const typingTimeout = useRef<NodeJS.Timeout | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const otherUser = currentUser === 'Андрей' ? 'Влад' : 'Андрей';

  // Handle mobile keyboard via visualViewport — position:fixed container
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    const update = () => {
      const container = containerRef.current;
      if (!container) return;
      // Set container height to visual viewport height
      container.style.height = `${vv.height}px`;
      // Offset top so it sticks to the visible area (keyboard pushes viewport up on iOS)
      container.style.top = `${vv.offsetTop}px`;
    };

    const onResize = () => {
      update();
      // Scroll messages to bottom when keyboard opens
      requestAnimationFrame(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
      });
    };

    const onScroll = () => {
      update();
    };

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
      // Small delay to wait for keyboard to finish opening
      setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
      }, 300);
    };

    input.addEventListener('focus', onFocus);
    return () => input.removeEventListener('focus', onFocus);
  }, []);

  // Set online status
  useEffect(() => {
    const userStatusRef = ref(db, `status/${currentUser}`);
    const otherStatusRef = ref(db, `status/${otherUser}`);

    import('firebase/database').then(({ set, onDisconnect }) => {
      set(userStatusRef, { online: true, lastSeen: Date.now() });
      onDisconnect(userStatusRef).set({
        online: false,
        lastSeen: Date.now(),
      });
    });

    onValue(otherStatusRef, (snapshot) => {
      const data = snapshot.val();
      setOtherUserOnline(data?.online || false);
    });

    return () => {
      off(otherStatusRef);
      import('firebase/database').then(({ set }) => {
        set(userStatusRef, { online: false, lastSeen: Date.now() });
      });
    };
  }, [currentUser, otherUser]);

  // Listen for typing status
  useEffect(() => {
    const typingRef = ref(db, `typing/${otherUser}`);
    onValue(typingRef, (snapshot) => {
      const data = snapshot.val();
      if (data && data.isTyping && Date.now() - data.timestamp < 5000) {
        setOtherUserTyping(true);
      } else {
        setOtherUserTyping(false);
      }
    });
    return () => off(typingRef);
  }, [otherUser]);

  // Send typing status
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

  const startCall = async (type: 'audio' | 'video') => {
    const callRef = ref(db, `calls/${otherUser}`);
    await fbSet(callRef, {
      from: currentUser,
      type,
      status: 'ringing',
      timestamp: Date.now(),
    });
    setCallType(type);
    setIsCallActive(true);
  };

  const answerCall = () => {
    if (incomingCall) {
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
    fbSet(ref(db, `calls/${otherUser}`), null);
  };

  const formatTime = (timestamp: number) => {
    const date = new Date(timestamp);
    return date.toLocaleTimeString('ru-RU', {
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  if (isCallActive) {
    return (
      <VideoCall
        currentUser={currentUser}
        otherUser={otherUser}
        callType={callType}
        onEnd={endCall}
      />
    );
  }

  return (
    <div
      ref={containerRef}
      className="chat-container"
    >
      {/* Incoming call overlay */}
      {incomingCall && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center">
          <div className="bg-[#1a1a2e] rounded-3xl p-8 text-center max-w-sm mx-4 border border-[#2a2a4a]">
            <div className="w-20 h-20 rounded-full bg-gradient-to-br from-[#6c63ff] to-[#4834d4] flex items-center justify-center text-3xl font-bold text-white mx-auto mb-4">
              {incomingCall.from[0]}
            </div>
            <h3 className="text-xl font-semibold text-white mb-1">
              {incomingCall.from}
            </h3>
            <p className="text-[#a0a0b0] mb-8">
              {incomingCall.type === 'video'
                ? 'Видеозвонок...'
                : 'Аудиозвонок...'}
            </p>
            <div className="flex justify-center gap-6">
              <button
                onClick={declineCall}
                className="w-16 h-16 rounded-full bg-red-500 hover:bg-red-600 flex items-center justify-center transition-colors"
              >
                <Phone className="w-7 h-7 text-white rotate-[135deg]" />
              </button>
              <button
                onClick={answerCall}
                className="w-16 h-16 rounded-full bg-green-500 hover:bg-green-600 flex items-center justify-center transition-colors animate-pulse"
              >
                <Phone className="w-7 h-7 text-white" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between px-3 sm:px-6 py-3 sm:py-4 bg-[#1a1a2e] border-b border-[#2a2a4a] safe-top shrink-0 z-10">
        <div className="flex items-center gap-3">
          <div className="relative">
            <div
              className={`w-10 h-10 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center text-white font-bold text-sm sm:text-base ${
                otherUser === 'Андрей'
                  ? 'bg-gradient-to-br from-blue-500 to-cyan-400'
                  : 'bg-gradient-to-br from-purple-500 to-pink-400'
              }`}
            >
              {otherUser[0]}
            </div>
            <div
              className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-[#1a1a2e] ${
                otherUserOnline ? 'bg-green-400' : 'bg-gray-500'
              }`}
            />
          </div>
          <div>
            <h2 className="text-white font-semibold text-base">{otherUser}</h2>
            <p className="text-xs text-[#a0a0b0]">
              {otherUserTyping ? (
                <span className="text-[#6c63ff]">печатает...</span>
              ) : otherUserOnline ? (
                'в сети'
              ) : (
                'не в сети'
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={() => startCall('audio')}
            className="p-3 sm:p-2.5 rounded-xl text-[#a0a0b0] hover:text-[#6c63ff] active:text-[#6c63ff] hover:bg-[#6c63ff]/10 active:bg-[#6c63ff]/10 transition-all"
            title="Аудиозвонок"
          >
            <Phone className="w-5 h-5" />
          </button>
          <button
            onClick={() => startCall('video')}
            className="p-3 sm:p-2.5 rounded-xl text-[#a0a0b0] hover:text-[#6c63ff] active:text-[#6c63ff] hover:bg-[#6c63ff]/10 active:bg-[#6c63ff]/10 transition-all"
            title="Видеозвонок"
          >
            <Video className="w-5 h-5" />
          </button>
          <button
            onClick={onLogout}
            className="p-3 sm:p-2.5 rounded-xl text-[#a0a0b0] hover:text-red-400 active:text-red-400 hover:bg-red-400/10 active:bg-red-400/10 transition-all ml-0.5 sm:ml-1"
            title="Выйти"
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
              <p className="text-[#555] text-sm">
                Начните общение — напишите первое сообщение!
              </p>
            </div>
          </div>
        )}

        {messages.map((msg) => {
          const isMine = msg.sender === currentUser;
          return (
            <div
              key={msg.id}
              className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[80%] sm:max-w-[60%] rounded-2xl px-3 sm:px-4 py-2 sm:py-2.5 ${
                  isMine
                    ? 'bg-gradient-to-br from-[#6c63ff] to-[#5a52d5] text-white rounded-br-md'
                    : 'bg-[#1a1a2e] text-[#e0e0e0] border border-[#2a2a4a] rounded-bl-md'
                }`}
              >
                <p className="text-[14px] sm:text-[15px] leading-relaxed break-words">
                  {msg.text}
                </p>
                <div
                  className={`flex items-center gap-1 mt-1 ${
                    isMine ? 'justify-end' : 'justify-start'
                  }`}
                >
                  <span
                    className={`text-[10px] ${
                      isMine ? 'text-white/50' : 'text-[#555]'
                    }`}
                  >
                    {formatTime(msg.timestamp)}
                  </span>
                  {isMine && (
                    <CheckCheck
                      className="w-3.5 h-3.5 text-white/50"
                    />
                  )}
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
