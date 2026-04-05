'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { db } from '@/lib/firebase';
import {
  ref,
  push,
  get,
  onValue,
  set as fbSet,
  off,
  query,
  orderByChild,
} from 'firebase/database';
import {
  Send,
  Phone,
  Video,
  Smile,
  CheckCheck,
  ArrowLeft,
  Users,
  ImageIcon,
  X,
} from 'lucide-react';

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
  image?: string;
  reactions?: Record<string, string[]>;
}

const EMOJI_LIST = [
  '😀','😂','🤣','😍','🥰','😎','🤔','😢','😡','🥺',
  '👍','👎','❤️','🔥','💀','😭','🤡','💩','👀','🫡',
  '🎉','✨','💯','🙏','😈','🥵','🤮','💔','🤝','😴',
  '🫠','🤑','😱','🥶','🤯','😏','🙄','😤','🤗','😋',
];

const REACTION_EMOJIS = ['👍','❤️','😂','🔥','😢','👎','💯','😡'];
const EMOJI_PANEL_H = 300;

interface ChatProps {
  currentUser: string;
  chatId: string;
  chatMode: 'group' | 'dm';
  dmUser?: string;
  onBack: () => void;
  onStartCall?: (target: string, type: 'audio' | 'video', isGroup: boolean) => void;
}

export default function Chat({ currentUser, chatId, chatMode, dmUser, onBack, onStartCall }: ChatProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [onlineUsers, setOnlineUsers] = useState<Record<string, boolean>>({});
  const [typingUsers, setTypingUsers] = useState<string[]>([]);
  const [avatars, setAvatars] = useState<Record<string, string>>({});
  const [groupCallActive, setGroupCallActive] = useState(false);
  const [groupCallParticipants, setGroupCallParticipants] = useState<string[]>([]);
  const [groupCallType, setGroupCallType] = useState<'audio' | 'video'>('audio');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [reactionMsgId, setReactionMsgId] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [fullscreenImg, setFullscreenImg] = useState<string | null>(null);
  const kbOpenRef = useRef(false);
  const emojiOpenRef = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesAreaRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const typingTimeout = useRef<NodeJS.Timeout | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const otherUsers = ALL_USERS.filter((u) => u !== currentUser);

  // VisualViewport: padding-bottom approach (Telegram-style)
  // Layout viewport stays full-screen; we add padding-bottom = keyboard overlap
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    const update = () => {
      const c = containerRef.current;
      if (!c) return;
      if (window.innerWidth > 768) {
        c.style.paddingBottom = '0px';
        kbOpenRef.current = false;
        return;
      }
      const kbH = Math.max(0, Math.round(window.innerHeight - vv.height));
      if (kbH > 80) {
        kbOpenRef.current = true;
        c.style.paddingBottom = `${kbH}px`;
      } else {
        kbOpenRef.current = false;
        // If emoji panel is open, keep its padding; otherwise reset
        c.style.paddingBottom = emojiOpenRef.current ? `${EMOJI_PANEL_H}px` : '0px';
      }
      requestAnimationFrame(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
      });
    };

    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    update();
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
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
          ([id, msg]: [string, any]) => {
            // Parse reactions: { emoji: { user: true } } → { emoji: [user1, user2] }
            let reactions: Record<string, string[]> | undefined;
            if (msg.reactions) {
              reactions = {};
              Object.entries(msg.reactions).forEach(([emoji, users]: [string, any]) => {
                reactions![emoji] = Object.keys(users);
              });
            }
            return {
              id,
              text: msg.text || '',
              sender: msg.sender,
              timestamp: msg.timestamp || 0,
              image: msg.image,
              reactions,
            };
          }
        );
        messageList.sort((a, b) => a.timestamp - b.timestamp);
        setMessages(messageList);
      } else {
        setMessages([]);
      }
    });

    return () => off(messagesRef);
  }, [msgPath]);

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

  // Sync emoji panel open/close → manage padding-bottom
  useEffect(() => {
    emojiOpenRef.current = showEmojiPicker;
    const c = containerRef.current;
    if (!c || window.innerWidth > 768) return;
    if (showEmojiPicker) {
      // Emoji opening: if keyboard isn't currently pushing, set padding ourselves
      if (!kbOpenRef.current) {
        c.style.paddingBottom = `${EMOJI_PANEL_H}px`;
      }
    } else {
      // Emoji closing: only reset if keyboard isn't about to open
      // (if textarea is focused, keyboard will take over via visualViewport handler)
      if (!kbOpenRef.current && document.activeElement !== inputRef.current) {
        c.style.paddingBottom = '0px';
      }
    }
    requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
    });
  }, [showEmojiPicker]);

  const sendMessage = async () => {
    if (!newMessage.trim() && !previewImage) return;
    const messagesRef = ref(db, msgPath);
    const payload: any = {
      sender: currentUser,
      timestamp: Date.now(),
    };
    if (newMessage.trim()) payload.text = newMessage.trim();
    if (previewImage) payload.image = previewImage;
    await push(messagesRef, payload);
    setNewMessage('');
    setPreviewImage(null);
    setShowEmojiPicker(false);
    fbSet(ref(db, `typing/${currentUser}`), { isTyping: false, timestamp: Date.now() });
    if (typingTimeout.current) clearTimeout(typingTimeout.current);
    if (inputRef.current) {
      inputRef.current.style.height = 'auto';
      inputRef.current.focus();
    }
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const MAX = 800;
      let w = img.width, h = img.height;
      if (w > MAX || h > MAX) {
        if (w > h) { h = Math.round(h * MAX / w); w = MAX; }
        else { w = Math.round(w * MAX / h); h = MAX; }
      }
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d')!.drawImage(img, 0, 0, w, h);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.6);
      setPreviewImage(dataUrl);
    };
    img.src = URL.createObjectURL(file);
    e.target.value = '';
  };

  const addReaction = async (msgId: string, emoji: string) => {
    const reactionRef = ref(db, `${msgPath}/${msgId}/reactions/${emoji}/${currentUser}`);
    // Toggle: if already reacted, remove; else add
    const snap = await get(reactionRef);
    if (snap.exists()) {
      await fbSet(reactionRef, null);
    } else {
      await fbSet(reactionRef, true);
    }
    setReactionMsgId(null);
  };

  const insertEmoji = (emoji: string) => {
    setNewMessage((prev) => prev + emoji);
  };

  // Auto-resize textarea
  const autoResize = useCallback(() => {
    const ta = inputRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 120)}px`;
  }, []);

  useEffect(() => {
    autoResize();
  }, [newMessage, autoResize]);

  const doStartCall = async (target: string, type: 'audio' | 'video', isGroup: boolean) => {
    if (isGroup) {
      // Create group call in Firebase and notify all other users
      await fbSet(ref(db, 'groupCall/type'), type);
      await fbSet(ref(db, `groupCall/participants/${currentUser}`), true);
      await fbSet(ref(db, 'groupCall/startedAt'), Date.now());
      for (const u of otherUsers) {
        await fbSet(ref(db, `calls/${u}`), {
          from: currentUser,
          type,
          status: 'ringing',
          isGroup: true,
          timestamp: Date.now(),
        });
      }
    } else {
      await fbSet(ref(db, `calls/${target}`), {
        from: currentUser,
        type,
        status: 'ringing',
        timestamp: Date.now(),
      });
    }
    if (onStartCall) onStartCall(target, type, isGroup);
  };

  const joinGroupCall = () => {
    if (onStartCall) onStartCall('', groupCallType, true);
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

  const onlineCount = otherUsers.filter((u) => onlineUsers[u]).length;
  const typingNames = typingUsers;

  const handleCall = (type: 'audio' | 'video') => {
    if (chatMode === 'dm' && dmUser) {
      doStartCall(dmUser, type, false);
    } else if (chatMode === 'group') {
      doStartCall('', type, true);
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
    <div ref={containerRef} className="relative flex flex-col h-full overflow-hidden">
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
      {chatMode === 'group' && groupCallActive && !groupCallParticipants.includes(currentUser) && (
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

      {/* Messages */}
      <div
        ref={messagesAreaRef}
        className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 py-3 sm:py-4 space-y-1.5 sm:space-y-2 bg-[#0a0a12]"
        style={{ WebkitOverflowScrolling: 'touch', backgroundSize: 'cover', backgroundAttachment: 'local' }}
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
          const hasReactions = msg.reactions && Object.keys(msg.reactions).length > 0;
          return (
            <div key={msg.id} className={`flex ${isMine ? 'justify-end' : 'justify-start'} ${isMine ? 'msg-mine' : 'msg-other'} relative group/msg`}>
              {!isMine && (
                <div className="w-7 shrink-0 mr-2 self-end">
                  {showAvatar && renderAvatar(msg.sender, 'w-7 h-7')}
                </div>
              )}
              <div className="relative">
                <div
                  onClick={() => setReactionMsgId(reactionMsgId === msg.id ? null : msg.id)}
                  className={`max-w-[75vw] sm:max-w-[400px] rounded-2xl ${msg.image && !msg.text ? 'p-1' : 'px-3.5 sm:px-4 py-2 sm:py-2.5'} ${
                    isMine
                      ? 'bg-gradient-to-br from-[#7c6aff] to-[#6050dd] text-white rounded-br-sm shadow-lg shadow-[#7c6aff]/10'
                      : 'bg-[#12121e] text-[#eaeaef] border border-[#1e1e30] rounded-bl-sm'
                  } cursor-pointer`}
                >
                  {showSender && (
                    <p className={`text-[11px] font-bold mb-0.5 ${msg.image && !msg.text ? 'px-2.5 pt-1.5' : ''} ${USER_COLORS[msg.sender] || 'text-[#7c6aff]'}`}>
                      {msg.sender}
                    </p>
                  )}
                  {msg.image && (
                    <img
                      src={msg.image}
                      alt=""
                      onClick={(e) => { e.stopPropagation(); setFullscreenImg(msg.image!); }}
                      className="rounded-xl max-w-full max-h-[300px] object-cover cursor-pointer hover:opacity-90 transition-opacity"
                    />
                  )}
                  {msg.text && (
                    <p className={`text-[14px] sm:text-[15px] leading-relaxed break-words ${msg.image ? 'px-2.5 pt-1.5' : ''}`}>{msg.text}</p>
                  )}
                  <div className={`flex items-center gap-1 mt-1 ${msg.image && !msg.text ? 'px-2.5 pb-1' : ''} ${isMine ? 'justify-end' : 'justify-start'}`}>
                    <span className={`text-[10px] ${isMine ? 'text-white/40' : 'text-[#555]'}`}>
                      {formatTime(msg.timestamp)}
                    </span>
                    {isMine && <CheckCheck className="w-3.5 h-3.5 text-white/40" />}
                  </div>
                </div>

                {/* Reactions display */}
                {hasReactions && (
                  <div className={`flex flex-wrap gap-1 mt-1 ${isMine ? 'justify-end' : 'justify-start'}`}>
                    {Object.entries(msg.reactions!).map(([emoji, users]) => (
                      <button
                        key={emoji}
                        onClick={() => addReaction(msg.id, emoji)}
                        className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-xs transition-all ${
                          users.includes(currentUser)
                            ? 'bg-[#7c6aff]/20 border border-[#7c6aff]/40'
                            : 'bg-white/5 border border-white/10 hover:bg-white/10'
                        }`}
                      >
                        <span>{emoji}</span>
                        <span className="text-[10px] text-[#8888a0]">{users.length}</span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Reaction picker */}
                {reactionMsgId === msg.id && (
                  <div className={`absolute z-20 ${isMine ? 'right-0' : 'left-0'} -top-10 flex items-center gap-0.5 px-2 py-1.5 rounded-full glass-strong border border-white/10 shadow-xl animate-fade-in-scale`}>
                    {REACTION_EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        onClick={(e) => { e.stopPropagation(); addReaction(msg.id, emoji); }}
                        className="w-7 h-7 flex items-center justify-center rounded-full hover:bg-white/10 active:scale-125 transition-all text-base"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
        <div ref={messagesEndRef} />
      </div>

      {/* Fullscreen image viewer */}
      {fullscreenImg && (
        <div
          className="fixed inset-0 z-[200] bg-black/90 backdrop-blur-sm flex items-center justify-center"
          onClick={() => setFullscreenImg(null)}
        >
          <button
            onClick={() => setFullscreenImg(null)}
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/10 flex items-center justify-center text-white hover:bg-white/20 transition-colors safe-top z-10"
          >
            <X className="w-6 h-6" />
          </button>
          <img
            src={fullscreenImg}
            alt=""
            className="max-w-[95vw] max-h-[90vh] object-contain rounded-lg animate-fade-in-scale"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}

      {/* Input toolbar — flex child, always at bottom of flex layout */}
      <div className="shrink-0 z-20 bg-[#0a0a14]">
        {/* Image preview */}
        {previewImage && (
          <div className="px-3 sm:px-6 pt-2">
            <div className="relative inline-block">
              <img src={previewImage} alt="" className="h-20 rounded-xl object-cover border border-white/10" />
              <button
                onClick={() => setPreviewImage(null)}
                className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-red-500 flex items-center justify-center text-white hover:bg-red-600 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Input row */}
        <div className="px-2 sm:px-6 py-1.5 sm:py-2.5 border-t border-white/5">
          <div className="flex items-end gap-1.5 sm:gap-2">
            <button
              onClick={() => imageInputRef.current?.click()}
              className="p-2 sm:p-2.5 rounded-xl text-[#8888a0] hover:text-[#7c6aff] hover:bg-[#7c6aff]/10 active:bg-[#7c6aff]/10 transition-all shrink-0 mb-0.5"
            >
              <ImageIcon className="w-5 h-5" />
            </button>
            <input ref={imageInputRef} type="file" accept="image/*" className="hidden" onChange={handleImageUpload} />
            <button
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (showEmojiPicker) {
                  setShowEmojiPicker(false);
                } else {
                  inputRef.current?.blur();
                  setShowEmojiPicker(true);
                  setReactionMsgId(null);
                }
              }}
              className={`p-2 sm:p-2.5 rounded-xl transition-all shrink-0 mb-0.5 ${showEmojiPicker ? 'text-[#7c6aff] bg-[#7c6aff]/10' : 'text-[#8888a0] hover:text-[#7c6aff] hover:bg-[#7c6aff]/10'}`}
            >
              <Smile className="w-5 h-5" />
            </button>
            <textarea
              ref={inputRef}
              value={newMessage}
              onChange={(e) => {
                setNewMessage(e.target.value);
                if (e.target.value.trim()) handleTyping();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  sendMessage();
                }
              }}
              onFocus={() => {
                if (showEmojiPicker) setShowEmojiPicker(false);
              }}
              placeholder="Сообщение..."
              rows={1}
              className="flex-1 bg-[#0a0a12] border border-[#1e1e30] rounded-xl px-3.5 sm:px-4 py-2 text-white placeholder-[#444] focus:outline-none focus:border-[#7c6aff]/40 transition-all text-[16px] min-w-0 resize-none overflow-y-auto leading-snug"
              style={{ maxHeight: 120 }}
              enterKeyHint="send"
              autoComplete="off"
            />
            <button
              onMouseDown={(e) => e.preventDefault()}
              onClick={sendMessage}
              disabled={!newMessage.trim() && !previewImage}
              className="p-2.5 sm:p-3 rounded-xl bg-gradient-to-br from-[#7c6aff] to-[#6050dd] text-white hover:shadow-lg hover:shadow-[#7c6aff]/25 active:scale-90 transition-all disabled:opacity-20 disabled:cursor-not-allowed shrink-0 glow-accent mb-0.5"
            >
              <Send className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>

      {/* Emoji panel — absolutely positioned in the padding-bottom area */}
      {showEmojiPicker && (
        <div
          className="absolute bottom-0 left-0 right-0 z-30 bg-[#0a0a14] overflow-y-auto px-2 sm:px-6 py-2"
          style={{ height: EMOJI_PANEL_H }}
        >
          <div className="grid grid-cols-8 sm:grid-cols-10 gap-0.5">
            {EMOJI_LIST.map((emoji) => (
              <button
                key={emoji}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insertEmoji(emoji)}
                className="w-10 h-10 flex items-center justify-center rounded-lg hover:bg-white/10 active:scale-110 transition-all text-2xl"
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
