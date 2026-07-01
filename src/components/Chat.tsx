'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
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
  runTransaction,
  serverTimestamp,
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
  Reply,
  Trash2,
  Plus,
  Mic,
  Sparkles,
  Copy,
  Hash,
  Crown,
} from 'lucide-react';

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

const USER_COLORS: Record<string, string> = {
  'Андрей': 'text-cyan-400',
  'Влад': 'text-pink-400',
  'Эмиль': 'text-yellow-400',
  'Эдик': 'text-teal-400',
  'Ангелина': 'text-rose-300',
  'Динара': 'text-violet-300',
  'Гузель': 'text-cyan-300',
  'Хариза': 'text-amber-300',
};

interface Message {
  id: string;
  text: string;
  sender: string;
  timestamp: number;
  image?: string;
  reactions?: Record<string, string[]>;
  replyTo?: { id: string; text: string; sender: string; image?: string };
  audio?: string;
}

interface UserProfile {
  nickname?: string;
  description?: string;
  avatar?: string;
}

const EMOJI_LIST = [
  '😀','😂','🤣','😍','🥰','😎','🤔','😢','😡','🥺',
  '👍','👎','❤️','🔥','💀','😭','🤡','💩','👀','🫡',
  '🎉','✨','💯','🙏','😈','🥵','🤮','💔','🤝','😴',
  '🫠','🤑','😱','🥶','🤯','😏','🙄','😤','🤗','😋',
];

const REACTION_EMOJIS = ['👍','❤️','😂','🔥','😢','👎','💯','😡'];
const EMOJI_PANEL_H = 300;
const CONTEXT_MENU_W = 268;
const CONTEXT_MENU_H = 220;
const AI_NAME = 'ИИ Помощник';

function getAIResponse(msg: string): string {
  const l = msg.toLowerCase().trim();
  const pick = (arr: string[]) => arr[Math.floor(Math.random() * arr.length)];

  if (/^(привет|здравствуй|хай|хэй|йо|салам|даров|здаров)/.test(l))
    return pick(['Привет! 👋 Чем могу помочь?', 'Здравствуй! Рад тебя видеть 😊', 'Привет-привет! Что нового? ✨']);
  if (/как (дела|жизнь|ты|сам|поживаешь)/.test(l))
    return pick(['Отлично! Я же ИИ — у меня всегда всё хорошо 😎', 'Прекрасно! Готов помочь!', 'Супер! Чем займёмся? 🚀']);
  if (/кто ты|что ты/.test(l))
    return 'Я ИИ-помощник этого мессенджера! 🤖 Могу поболтать, рассказать шутку или помочь разобраться.';
  if (/анекдот|шутк|прикол|рассмеш|смешн/.test(l))
    return pick([
      'Почему программист путает Хэллоуин и Рождество? Потому что Oct 31 = Dec 25 🎃😂',
      'Что сказал 0 числу 8? «Классный у тебя пояс!» 😄',
      '— Алло, это прачечная?\n— Нет, это программисты.\n— А почему так грязно? 💻😅',
      'Заходит программист в бар, заказывает 1 пиво, потом 2, потом 4, потом 8… Бармен: «Знай свой лимит!» 🍺',
      'Жена программиста: «Сходи в магазин, купи батон. Если будут яйца — возьми десяток». Он принёс 10 батонов 🥖',
    ]);
  if (/спасибо|благодар/.test(l))
    return pick(['Пожалуйста! Обращайся 😊', 'Всегда рад помочь! ✨', 'Не за что! 🤝']);
  if (/помощь|помоги|что умеешь|команд/.test(l))
    return 'Я могу:\n• 💬 Поболтать\n• 😂 Рассказать анекдот\n• 🎲 Кинуть кубик (напиши «кубик»)\n• ⏰ Сказать время\n• 🪙 Подбросить монетку\n• ✨ Подбодрить тебя\n\nПросто напиши!';
  if (/кубик|dice|рандом/.test(l))
    return `🎲 Выпало: ${Math.floor(Math.random() * 6) + 1}!`;
  if (/монет|coin/.test(l))
    return pick(['🪙 Орёл!', '🪙 Решка!']);
  if (/врем|час|время/.test(l))
    return `Сейчас ${new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })} ⏰`;
  if (/погод/.test(l))
    return 'Я не могу проверить погоду, но надеюсь за окном солнечно! ☀️';
  if (/люб|love/.test(l))
    return pick(['Я тоже тебя люблю! 💜', 'Ты чудесный человек! ❤️', 'Love is in the air! 💕']);
  if (/скучно|заняться/.test(l))
    return pick(['Попроси меня рассказать анекдот! 😂', 'Давай поиграем — напиши «кубик» 🎲', 'А давай просто поболтаем? 💬']);
  if (/пока|до свид|бай/.test(l))
    return pick(['Пока-пока! 👋 Буду ждать тебя!', 'До встречи! ✨', 'Удачи! Заходи ещё 😊']);

  return pick([
    'Интересный вопрос! 🤔 Давай подумаем вместе.',
    'Хм, я пока не знаю как на это ответить, но я учусь! 📚',
    'Напиши «помощь» чтобы узнать что я умею 😊',
    'Круто! Расскажи подробнее? 🧐',
    'Запомню! А чем ещё могу помочь? ✨',
  ]);
}

interface ChatProps {
  currentUser: string;
  chatId: string;
  chatMode: 'group' | 'dm';
  dmUser?: string;
  onBack: () => void;
  onStartCall?: (target: string, type: 'audio' | 'video', isGroup: boolean, roomId?: string, title?: string) => void;
}

export default function Chat({ currentUser, chatId, chatMode, dmUser, onBack, onStartCall }: ChatProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [onlineUsers, setOnlineUsers] = useState<Record<string, boolean>>({});
  const [typingUsers, setTypingUsers] = useState<string[]>([]);
  const [avatars, setAvatars] = useState<Record<string, string>>({});
  const [profiles, setProfiles] = useState<Record<string, UserProfile>>({});
  const [showDmProfile, setShowDmProfile] = useState(false);
  const [groupCallActive, setGroupCallActive] = useState(false);
  const [groupCallParticipants, setGroupCallParticipants] = useState<string[]>([]);
  const [groupCallType, setGroupCallType] = useState<'audio' | 'video'>('audio');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [reactionMsgId, setReactionMsgId] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [fullscreenImg, setFullscreenImg] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; msgId: string; isMine: boolean } | null>(null);
  const [showAllReactions, setShowAllReactions] = useState(false);
  const [replyTo, setReplyTo] = useState<{ id: string; text: string; sender: string; image?: string } | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const kbOpenRef = useRef(false);
  const emojiOpenRef = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesAreaRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const typingTimeout = useRef<NodeJS.Timeout | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const longPressTimer = useRef<NodeJS.Timeout | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const prevMsgCount = useRef(0);

  const otherUsers = dmUser && dmUser !== AI_NAME ? [dmUser] : [];

  // VisualViewport: height + translateY approach (real Telegram-style)
  // Pin container to visual viewport so keyboard never covers it
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    const isMobile = () => window.innerWidth <= 768;

    const update = () => {
      const c = containerRef.current;
      if (!c) return;
      if (!isMobile()) {
        c.style.height = '';
        c.style.transform = '';
        kbOpenRef.current = false;
        return;
      }
      // Prevent iOS Safari from scrolling the page behind the keyboard
      if (Math.abs(window.scrollY) > 1) window.scrollTo(0, 0);

      const kbH = Math.max(0, Math.round(window.innerHeight - vv.height));
      kbOpenRef.current = kbH > 80;

      // Container exactly fills the visual viewport
      c.style.height = `${vv.height}px`;
      c.style.transform = `translateY(${vv.offsetTop}px)`;

      requestAnimationFrame(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
      });
    };

    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    if (isMobile()) update();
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

  // AI typing listener
  useEffect(() => {
    if (dmUser !== AI_NAME) return;
    const r = ref(db, `typing/${AI_NAME}`);
    onValue(r, (snap) => {
      const data = snap.val();
      const isTyping = data && data.isTyping && Date.now() - data.timestamp < 5000;
      setTypingUsers(prev => {
        const without = prev.filter(n => n !== AI_NAME);
        return isTyping ? [...without, AI_NAME] : without;
      });
    });
    return () => off(r);
  }, [dmUser]);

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
    onValue(ref(db, 'users'), (snap) => {
      const data = snap.val() || {};
      setProfiles((prev) => {
        const next = { ...prev };
        Object.keys(data).forEach((login) => {
          next[login] = {
            ...(next[login] || {}),
            nickname: login,
            description: data[login]?.description || '',
            avatar: data[login]?.avatar || '',
          };
        });
        try { localStorage.setItem('profiles_cache', JSON.stringify(next)); } catch {}
        return next;
      });
      setAvatars((prev) => {
        const next = { ...prev };
        Object.keys(data).forEach((login) => {
          if (data[login]?.avatar) next[login] = data[login].avatar;
        });
        try { localStorage.setItem('avatars', JSON.stringify(next)); } catch {}
        return next;
      });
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
  const msgPath = chatMode === 'group'
    ? `serverMessages/${chatId}`
    : `dm/${chatId}`;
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
              replyTo: msg.replyTo || undefined,
              audio: msg.audio || undefined,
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

  // Clear unread on mount
  useEffect(() => {
    fbSet(ref(db, `unread/${currentUser}/${chatId}`), null);
    prevMsgCount.current = 0;
  }, [chatId, currentUser]);

  // Clear unread when new messages arrive while chat is open
  useEffect(() => {
    if (messages.length > prevMsgCount.current && prevMsgCount.current > 0) {
      fbSet(ref(db, `unread/${currentUser}/${chatId}`), null);
    }
    prevMsgCount.current = messages.length;
  }, [messages.length, currentUser, chatId]);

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

  // Sync emoji panel open/close → scroll to bottom
  useEffect(() => {
    emojiOpenRef.current = showEmojiPicker;
    requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
    });
  }, [showEmojiPicker]);

  const sendMessage = async () => {
    if (!newMessage.trim() && !previewImage) return;
    const messagesRef = ref(db, msgPath);
    const payload: any = {
      sender: currentUser,
      // Server time keeps ordering consistent across devices with skewed clocks.
      timestamp: serverTimestamp(),
    };
    if (newMessage.trim()) payload.text = newMessage.trim();
    if (previewImage) payload.image = previewImage;
    if (replyTo) payload.replyTo = { id: replyTo.id, text: replyTo.text, sender: replyTo.sender, image: replyTo.image || null };
    await push(messagesRef, payload);
    // Increment unread for recipients
    if (dmUser && dmUser !== AI_NAME) {
      runTransaction(ref(db, `unread/${dmUser}/${chatId}`), (c: number | null) => (c || 0) + 1);
    }
    const sentText = newMessage.trim();
    setNewMessage('');
    setPreviewImage(null);
    setReplyTo(null);
    setShowEmojiPicker(false);
    fbSet(ref(db, `typing/${currentUser}`), { isTyping: false, timestamp: Date.now() });
    if (dmUser === AI_NAME && sentText) generateAIResponse(sentText);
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

  // Context menu handlers
  const openCtxMenu = (x: number, y: number, msgId: string, isMine: boolean) => {
    const padding = 8;
    const viewportW = window.innerWidth || document.documentElement.clientWidth || CONTEXT_MENU_W;
    const viewportH = window.innerHeight || document.documentElement.clientHeight || CONTEXT_MENU_H;
    const safeX = Math.min(Math.max(padding, x), Math.max(padding, viewportW - CONTEXT_MENU_W - padding));
    const safeY = Math.min(Math.max(padding, y - 20), Math.max(padding, viewportH - CONTEXT_MENU_H - padding));
    setContextMenu({ x: safeX, y: safeY, msgId, isMine });
    setShowAllReactions(false);
    setReactionMsgId(null);
  };

  const handleMsgContext = (e: React.MouseEvent, msgId: string, isMine: boolean) => {
    e.preventDefault();
    openCtxMenu(e.clientX, e.clientY, msgId, isMine);
  };

  const handleTouchStart = (e: React.TouchEvent, msgId: string, isMine: boolean) => {
    const t = e.touches[0];
    longPressTimer.current = setTimeout(() => {
      if (navigator.vibrate) navigator.vibrate(30);
      openCtxMenu(t.clientX, t.clientY, msgId, isMine);
    }, 400);
  };

  const cancelLongPress = () => {
    if (longPressTimer.current) { clearTimeout(longPressTimer.current); longPressTimer.current = null; }
  };

  const handleReplyTo = (msg: Message) => {
    setReplyTo({ id: msg.id, text: msg.text, sender: msg.sender, image: msg.image });
    setContextMenu(null);
    inputRef.current?.focus();
  };

  const handleCopyMsg = (msgId: string) => {
    const msg = messages.find(m => m.id === msgId);
    if (msg?.text) {
      navigator.clipboard.writeText(msg.text).catch(() => {});
    }
    setContextMenu(null);
  };

  const handleDeleteMsg = async (msgId: string) => {
    await fbSet(ref(db, `${msgPath}/${msgId}`), null);
    setContextMenu(null);
  };

  // Voice recording
  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (e) => { if (e.data.size > 0) audioChunksRef.current.push(e.data); };
      recorder.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        const reader = new FileReader();
        reader.onloadend = async () => {
          const base64 = reader.result as string;
          const messagesRef = ref(db, msgPath);
          const p: any = { sender: currentUser, timestamp: serverTimestamp(), audio: base64 };
          if (replyTo) { p.replyTo = { id: replyTo.id, text: replyTo.text, sender: replyTo.sender }; setReplyTo(null); }
          await push(messagesRef, p);
          if (dmUser && dmUser !== AI_NAME) {
            runTransaction(ref(db, `unread/${dmUser}/${chatId}`), (c: number | null) => (c || 0) + 1);
          }
        };
        reader.readAsDataURL(blob);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecordingTime(0);
      recordingIntervalRef.current = setInterval(() => setRecordingTime(t => t + 1), 1000);
    } catch (err) { console.error('Mic error:', err); }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') mediaRecorderRef.current.stop();
    setIsRecording(false);
    if (recordingIntervalRef.current) { clearInterval(recordingIntervalRef.current); recordingIntervalRef.current = null; }
  };

  const cancelRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.ondataavailable = null;
      mediaRecorderRef.current.onstop = () => { mediaRecorderRef.current!.stream.getTracks().forEach(t => t.stop()); };
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
    setRecordingTime(0);
    if (recordingIntervalRef.current) { clearInterval(recordingIntervalRef.current); recordingIntervalRef.current = null; }
  };

  // AI response generator
  const generateAIResponse = async (userMsg: string) => {
    await fbSet(ref(db, `typing/${AI_NAME}`), { isTyping: true, timestamp: Date.now() });
    await new Promise(r => setTimeout(r, 800 + Math.random() * 1200));
    const response = getAIResponse(userMsg);
    await push(ref(db, msgPath), { sender: AI_NAME, text: response, timestamp: serverTimestamp() });
    runTransaction(ref(db, `unread/${currentUser}/${chatId}`), (c: number | null) => (c || 0) + 1);
    await fbSet(ref(db, `typing/${AI_NAME}`), { isTyping: false, timestamp: Date.now() });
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
      // Group calls live in a stable voice room derived from the chat id.
      // GroupCall registers presence there itself, so there is nothing to
      // pre-write here (the old code left orphan `groupCall/*` nodes behind).
      const roomId = `chat_${chatId.replace(/[.#$\[\]\/]/g, '_')}`;
      const title = `# ${chatId.split('/').pop() || 'канал'}`;
      for (const u of otherUsers) {
        await fbSet(ref(db, `calls/${u}`), {
          from: currentUser,
          type,
          status: 'ringing',
          isGroup: true,
          roomId,
          title,
          timestamp: Date.now(),
        });
      }
      if (onStartCall) onStartCall('', type, true, roomId, title);
      return;
    }
    // Clear any leftover signaling for this pair before ringing so neither side
    // picks up a stale offer/answer from a previous call and gets stuck connecting.
    const roomId = [currentUser, target].sort().join('-');
    await fbSet(ref(db, `rooms/${roomId}`), null);
    await fbSet(ref(db, `calls/${target}`), {
      from: currentUser,
      type,
      status: 'ringing',
      timestamp: Date.now(),
    });
    if (onStartCall) onStartCall(target, type, false);
  };

  const joinGroupCall = () => {
    const roomId = `chat_${chatId.replace(/[.#$\[\]\/]/g, '_')}`;
    const title = `# ${chatId.split('/').pop() || 'канал'}`;
    if (onStartCall) onStartCall('', groupCallType, true, roomId, title);
  };

  const formatTime = (timestamp: number) => {
    const date = new Date(timestamp);
    return date.toLocaleTimeString('ru-RU', {
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const renderAvatar = (name: string, size: string = 'w-8 h-8') => {
    if (name === AI_NAME) {
      return (
        <div className={`${size} rounded-lg bg-gradient-to-br from-violet-500 to-fuchsia-500 flex items-center justify-center`}>
          <Sparkles className="w-4 h-4 text-white" />
        </div>
      );
    }
    if (avatars[name]) {
      return <img src={avatars[name]} alt={name} className={`${size} rounded-lg object-cover`} />;
    }
    return (
      <div className={`${size} rounded-lg bg-gradient-to-br ${USER_GRADIENTS[name] || 'from-gray-500 to-gray-600'} flex items-center justify-center text-white font-bold text-xs`}>
        {name[0]}
      </div>
    );
  };

  const CreatorCrown = ({ login }: { login?: string }) => (
    login?.toLowerCase() === 'usershivr' ? (
      <span title="создатель мессенджера" className="inline-flex items-center text-amber-300 drop-shadow-[0_0_8px_rgba(251,191,36,0.55)]">
        <Crown className="w-4 h-4 fill-amber-300/30" />
      </span>
    ) : null
  );

  const onlineCount = otherUsers.filter((u) => onlineUsers[u]).length;
  const typingNames = typingUsers;
  const dmProfile = dmUser ? profiles[dmUser] : undefined;
  const dmDisplayName = dmUser ? (dmProfile?.nickname?.trim() || dmUser) : '';

  const handleCall = (type: 'audio' | 'video') => {
    if (chatMode === 'dm' && dmUser) {
      doStartCall(dmUser, type, false);
    } else if (chatMode === 'group') {
      doStartCall('', type, true);
    }
  };

  // Header info
  const headerTitle = chatMode === 'dm' ? dmDisplayName : `# ${chatId.split('/').pop() || 'канал'}`;
  const headerSub = chatMode === 'dm'
    ? (typingNames.includes(dmUser!) ? null : (dmUser === AI_NAME ? 'бот' : (onlineUsers[dmUser!] ? 'в сети' : 'не в сети')))
    : null;
  const dmTyping = chatMode === 'dm' && dmUser && typingNames.includes(dmUser);
  const groupTyping = chatMode === 'group' && typingNames.length > 0;

  return (
    <div ref={containerRef} className="relative flex flex-col h-full overflow-hidden bg-[#070912]" style={{ willChange: 'height, transform' }}>
      {chatMode === 'dm' && dmUser && showDmProfile && (
        <div className="fixed inset-0 z-[140] bg-black/70 backdrop-blur-md flex items-center justify-center px-4" onClick={() => setShowDmProfile(false)}>
          <div className="glass-strong w-full max-w-sm rounded-[28px] border border-white/10 shadow-2xl shadow-[#7c6aff]/20 p-6 animate-fade-in-scale" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between mb-5">
              <h3 className="text-white text-lg font-semibold">Профиль</h3>
              <button onClick={() => setShowDmProfile(false)} className="w-9 h-9 rounded-xl bg-white/5 hover:bg-white/10 text-[#9f9bb8] hover:text-white transition-all flex items-center justify-center">
                <X className="w-4.5 h-4.5" />
              </button>
            </div>
            <div className="text-center">
              <div className="w-24 h-24 mx-auto mb-4 rounded-2xl overflow-hidden">
                {renderAvatar(dmUser, 'w-24 h-24')}
              </div>
              <p className="text-white text-xl font-bold flex items-center justify-center gap-2">
                {dmDisplayName}
                <CreatorCrown login={dmUser} />
              </p>
              <p className="text-[#8888a0] text-sm mt-2">
                {dmProfile?.description?.trim() || (dmUser === AI_NAME ? 'ИИ помощник мессенджера' : 'Описание не указано')}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between px-2 sm:px-5 py-2.5 sm:py-3 bg-[#10131e]/95 border-b border-white/10 safe-top shrink-0 z-10">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button onClick={onBack} className="p-2 rounded-xl text-[#8888a0] hover:text-white hover:bg-white/5 active:bg-white/10 transition-all shrink-0">
            <ArrowLeft className="w-5 h-5" />
          </button>
          {chatMode === 'dm' && dmUser ? (
            <button onClick={() => setShowDmProfile(true)} className="flex items-center gap-2 sm:gap-3 min-w-0 text-left rounded-xl px-1.5 py-1 hover:bg-white/5 active:bg-white/10 transition-all">
              <div className="relative shrink-0">
                {renderAvatar(dmUser, 'w-9 h-9 sm:w-10 sm:h-10')}
                <div className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[#12121e] ${dmUser === AI_NAME || onlineUsers[dmUser] ? 'bg-emerald-400 glow-green' : 'bg-gray-600'}`} />
              </div>
              <div className="min-w-0">
                <h2 className="text-white font-black text-base truncate flex items-center gap-1.5">
                  <span className="truncate">{headerTitle}</span>
                  <CreatorCrown login={dmUser} />
                </h2>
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
                  ) : (
                    <>
                      <span className={`inline-block w-1.5 h-1.5 rounded-full ${dmUser === AI_NAME || onlineUsers[dmUser!] ? 'bg-emerald-400' : 'bg-gray-600'}`} />
                      {headerSub}
                    </>
                  )}
                </p>
              </div>
            </button>
          ) : (
            <>
              <div className="relative shrink-0">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg bg-gradient-to-br from-[#7c6aff] to-[#ff6ab0] flex items-center justify-center animate-gradient">
                  <Users className="w-5 h-5 text-white" />
                </div>
              </div>
              <div className="min-w-0">
                <h2 className="text-white font-black text-base truncate">{headerTitle}</h2>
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
                  ) : (
                    <>
                      <span className={`inline-block w-1.5 h-1.5 rounded-full ${onlineCount > 0 ? 'bg-emerald-400' : 'bg-gray-600'}`} />
                      {onlineCount} из {otherUsers.length} в сети
                    </>
                  )}
                </p>
              </div>
            </>
          )}
        </div>

        {chatMode === 'dm' && (
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              onClick={() => handleCall('audio')}
              className="p-3 sm:p-2.5 rounded-xl text-[#8888a0] hover:text-[#5865f2] active:text-[#5865f2] hover:bg-[#5865f2]/10 active:bg-[#5865f2]/10 transition-all"
            >
              <Phone className="w-5 h-5" />
            </button>
            <button
              onClick={() => handleCall('video')}
              className="p-3 sm:p-2.5 rounded-xl text-[#8888a0] hover:text-[#5865f2] active:text-[#5865f2] hover:bg-[#5865f2]/10 active:bg-[#5865f2]/10 transition-all"
            >
              <Video className="w-5 h-5" />
            </button>
          </div>
        )}
      </div>

      {/* Join group call banner */}
      {false && chatMode === 'group' && groupCallActive && !groupCallParticipants.includes(currentUser) && (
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
        className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-5 py-3 sm:py-4 space-y-1.5 sm:space-y-2 bg-[#070912]"
        style={{ WebkitOverflowScrolling: 'touch', backgroundSize: 'cover', backgroundAttachment: 'local' }}
      >
        {messages.length === 0 && (
          <div className="flex items-center justify-center h-full animate-fade-in-up">
            <div className="text-center">
              <div className="w-16 h-16 rounded-3xl bg-[#10131e] border border-white/10 flex items-center justify-center mx-auto mb-3">
                <Hash className="w-8 h-8 text-[#5865f2]" />
              </div>
              <p className="text-[#7f869d] text-sm">Пока пусто. Напиши первое сообщение в этом чате.</p>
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
                  onContextMenu={(e) => handleMsgContext(e, msg.id, isMine)}
                  onTouchStart={(e) => handleTouchStart(e, msg.id, isMine)}
                  onTouchEnd={cancelLongPress}
                  onTouchMove={cancelLongPress}
                  className={`max-w-[75vw] sm:max-w-[400px] rounded-2xl ${msg.image && !msg.text && !msg.audio ? 'p-1' : 'px-3.5 sm:px-4 py-2 sm:py-2.5'} ${
                    isMine
                      ? 'bg-gradient-to-br from-[#7c6aff] to-[#6050dd] text-white rounded-br-sm shadow-lg shadow-[#7c6aff]/10'
                      : 'bg-[#12121e] text-[#eaeaef] border border-[#1e1e30] rounded-bl-sm'
                  } select-none`}
                >
                  {showSender && (
                    <p className={`text-[11px] font-bold mb-0.5 ${msg.image && !msg.text ? 'px-2.5 pt-1.5' : ''} ${USER_COLORS[msg.sender] || 'text-[#7c6aff]'}`}>
                      {msg.sender}
                    </p>
                  )}
                  {msg.replyTo && (
                    <div className={`border-l-2 ${isMine ? 'border-white/30' : 'border-[#7c6aff]'} pl-2 mb-1.5 py-0.5 ${isMine ? 'bg-white/5' : 'bg-[#7c6aff]/5'} rounded-r`}>
                      <p className={`text-[10px] font-bold ${isMine ? 'text-white/60' : USER_COLORS[msg.replyTo.sender] || 'text-[#7c6aff]'}`}>{msg.replyTo.sender}</p>
                      <p className={`text-[11px] ${isMine ? 'text-white/40' : 'text-[#666]'} truncate max-w-[200px]`}>{msg.replyTo.text || (msg.replyTo.image ? '📷 Фото' : '🎤 Голосовое')}</p>
                    </div>
                  )}
                  {msg.image && (
                    <img
                      src={msg.image}
                      alt=""
                      onClick={(e) => { e.stopPropagation(); setFullscreenImg(msg.image!); }}
                      className="rounded-xl max-w-full max-h-[300px] object-cover cursor-pointer hover:opacity-90 transition-opacity"
                    />
                  )}
                  {msg.audio && (
                    <div className="min-w-[180px]">
                      <audio src={msg.audio} controls className="w-full h-8" style={{ filter: isMine ? 'invert(0.85) hue-rotate(200deg) saturate(3) brightness(0.7)' : 'invert(0.85) brightness(0.6)' }} />
                    </div>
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
                        className={`animate-pop-in inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-xs transition-all active:scale-90 ${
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
              </div>
            </div>
          );
        })}
        <div ref={messagesEndRef} />
      </div>

      {/* Context menu overlay — portaled to <body> so `position: fixed` is relative
          to the viewport (cursor), not the transformed chat container. */}
      {contextMenu && typeof document !== 'undefined' && createPortal(
        <>
          <div className="fixed inset-0 z-[100] bg-black/30 backdrop-blur-[2px]" onClick={() => setContextMenu(null)} />
          <div
            className="fixed z-[101] w-[268px] rounded-[20px] bg-[#10131e]/98 backdrop-blur-xl border border-white/10 shadow-2xl shadow-black/60 overflow-y-auto animate-ctx-menu"
            style={{ left: contextMenu.x, top: contextMenu.y, maxHeight: 'calc(100dvh - 16px)', transformOrigin: 'top left' }}
          >
            <div className="px-3.5 pt-3 pb-2 border-b border-white/10">
              <p className="text-[11px] uppercase tracking-[0.16em] text-[#7dd3fc] font-bold">
                {contextMenu.isMine ? 'Моё сообщение' : 'Сообщение'}
              </p>
              <p className="text-xs text-[#7f869d] mt-0.5">Выбери действие</p>
            </div>

            <div className="p-2 border-b border-white/10">
              <div className="grid grid-cols-5 gap-1">
                {REACTION_EMOJIS.slice(0, 4).map(emoji => (
                  <button
                    key={emoji}
                    onClick={() => { addReaction(contextMenu.msgId, emoji); setContextMenu(null); }}
                    className="h-10 rounded-2xl bg-white/[0.04] hover:bg-white/[0.09] active:scale-95 transition-all text-lg"
                  >
                    {emoji}
                  </button>
                ))}
                <button
                  onClick={() => setShowAllReactions(!showAllReactions)}
                  className={`h-10 rounded-2xl flex items-center justify-center transition-all ${showAllReactions ? 'bg-[#5865f2]/25 text-white' : 'bg-white/[0.04] hover:bg-white/[0.09] text-[#9aa3bd]'}`}
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Expanded emoji grid */}
            {showAllReactions && (
              <div className="p-2 border-b border-white/10 max-h-40 overflow-y-auto">
                <div className="grid grid-cols-7 gap-1">
                  {EMOJI_LIST.map(emoji => (
                    <button
                      key={emoji}
                      onClick={() => { addReaction(contextMenu.msgId, emoji); setContextMenu(null); }}
                      className="h-8 flex items-center justify-center rounded-xl hover:bg-white/10 active:scale-95 transition-all text-base"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Actions */}
            <div className="p-2">
              <button
                onClick={() => handleCopyMsg(contextMenu.msgId)}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl text-white hover:bg-white/[0.07] active:bg-white/[0.1] transition-colors text-sm"
              >
                <Copy className="w-4 h-4 text-[#7dd3fc]" />
                Копировать
              </button>
              <button
                onClick={() => { const msg = messages.find(m => m.id === contextMenu.msgId); if (msg) handleReplyTo(msg); }}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl text-white hover:bg-white/[0.07] active:bg-white/[0.1] transition-colors text-sm"
              >
                <Reply className="w-4 h-4 text-[#20c997]" />
                Ответить
              </button>
              {contextMenu.isMine && (
                <button
                  onClick={() => handleDeleteMsg(contextMenu.msgId)}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl text-red-300 hover:bg-red-500/10 active:bg-red-500/20 transition-colors text-sm"
                >
                  <Trash2 className="w-4 h-4" />
                  Удалить
                </button>
              )}
            </div>
          </div>
        </>,
        document.body
      )}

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
      <div className="shrink-0 z-20 bg-[#10131e]">
        {/* Reply bar */}
        {replyTo && (
          <div className="px-3 sm:px-6 pt-2 flex items-center gap-2 animate-slide-up">
            <div className="flex-1 border-l-2 border-[#7c6aff] pl-3 py-1 bg-[#7c6aff]/5 rounded-r-lg">
              <p className={`text-xs font-semibold ${USER_COLORS[replyTo.sender] || 'text-[#7c6aff]'}`}>{replyTo.sender}</p>
              <p className="text-xs text-[#8888a0] truncate">{replyTo.text || (replyTo.image ? '📷 Фото' : '🎤 Голосовое')}</p>
            </div>
            <button onClick={() => setReplyTo(null)} className="p-1.5 rounded-full hover:bg-white/10 text-[#8888a0] transition-colors">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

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
        <div className="px-2 sm:px-5 py-2 sm:py-3 border-t border-white/10">
          {isRecording ? (
            <div className="flex items-center gap-3 py-1">
              <button onClick={cancelRecording} className="p-2 rounded-xl text-red-400 hover:bg-red-500/10 active:bg-red-500/20 transition-all shrink-0">
                <Trash2 className="w-5 h-5" />
              </button>
              <div className="flex items-center gap-2.5 flex-1">
                <div className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
                <span className="text-red-400 text-sm font-mono tabular-nums">{Math.floor(recordingTime / 60)}:{(recordingTime % 60).toString().padStart(2, '0')}</span>
                <span className="text-[#8888a0] text-xs">Запись...</span>
              </div>
              <button onClick={stopRecording} className="p-2.5 rounded-xl bg-gradient-to-br from-[#7c6aff] to-[#6050dd] text-white active:scale-90 transition-all shrink-0 glow-accent">
                <Send className="w-5 h-5" />
              </button>
            </div>
          ) : (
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
                className="flex-1 bg-[#070912] border border-white/10 rounded-2xl px-3.5 sm:px-4 py-2 text-white placeholder-[#596174] focus:outline-none focus:border-[#5865f2]/60 transition-all text-[16px] min-w-0 resize-none overflow-y-auto leading-snug"
                style={{ maxHeight: 120 }}
                enterKeyHint="send"
                autoComplete="off"
              />
              {(newMessage.trim() || previewImage) ? (
                <button
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={sendMessage}
                  className="press-bounce p-2.5 sm:p-3 rounded-xl bg-gradient-to-br from-[#7c6aff] to-[#6050dd] text-white hover:shadow-lg hover:shadow-[#7c6aff]/25 transition-all shrink-0 glow-accent mb-0.5"
                >
                  <Send className="w-5 h-5" />
                </button>
              ) : (
                <button
                  onClick={startRecording}
                  className="p-2.5 sm:p-3 rounded-xl text-[#8888a0] hover:text-[#7c6aff] hover:bg-[#7c6aff]/10 active:bg-[#7c6aff]/10 transition-all shrink-0 mb-0.5"
                >
                  <Mic className="w-5 h-5" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Emoji panel — flex child replaces keyboard area */}
      {showEmojiPicker && (
        <div
          className="shrink-0 bg-[#0a0a14] overflow-y-auto px-2 sm:px-6 py-2"
          style={{ height: EMOJI_PANEL_H }}
        >
          <div className="grid grid-cols-8 sm:grid-cols-10 gap-0.5">
            {EMOJI_LIST.map((emoji) => (
              <button
                key={emoji}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insertEmoji(emoji)}
                className="emoji-hover w-10 h-10 flex items-center justify-center rounded-lg hover:bg-white/10 text-2xl"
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
