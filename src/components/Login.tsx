'use client';

import { useState, useEffect } from 'react';
import { db } from '@/lib/firebase';
import { ref, get, set as fbSet } from 'firebase/database';
import { MessageCircle, Lock, Eye, EyeOff, ArrowLeft, Sparkles, Shield } from 'lucide-react';

interface LoginProps {
  onSelect: (user: string) => void;
}

const USERS = [
  { name: 'Андрей', gradient: 'from-blue-500 to-cyan-400', letter: 'А', emoji: '🔵' },
  { name: 'Влад', gradient: 'from-purple-500 to-pink-400', letter: 'В', emoji: '🟣' },
  { name: 'Эмиль', gradient: 'from-orange-500 to-yellow-400', letter: 'Э', emoji: '🟠' },
  { name: 'Эдик', gradient: 'from-emerald-500 to-teal-400', letter: 'Э', emoji: '🟢' },
  { name: 'Ангелина', gradient: 'from-fuchsia-500 to-rose-400', letter: 'А', emoji: '🌸' },
  { name: 'Динара', gradient: 'from-indigo-500 to-violet-400', letter: 'Д', emoji: '💜' },
  { name: 'Гузель', gradient: 'from-teal-500 to-cyan-400', letter: 'Г', emoji: '💎' },
  { name: 'Хариза', gradient: 'from-amber-500 to-orange-400', letter: 'Х', emoji: '✨' },
];

function FloatingOrbs() {
  return (
    <div className="fixed inset-0 overflow-hidden pointer-events-none">
      <div className="absolute -top-32 -left-32 w-64 h-64 rounded-full bg-[#7c6aff]/10 blur-[100px] animate-float" />
      <div className="absolute -bottom-32 -right-32 w-80 h-80 rounded-full bg-[#ff6ab0]/10 blur-[120px] animate-float" style={{ animationDelay: '1s' }} />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 rounded-full bg-[#00d4aa]/5 blur-[150px] animate-float" style={{ animationDelay: '2s' }} />
      {/* Small particles */}
      {[...Array(6)].map((_, i) => (
        <div
          key={i}
          className="absolute w-1 h-1 rounded-full bg-[#7c6aff]/30"
          style={{
            top: `${15 + i * 15}%`,
            left: `${10 + i * 16}%`,
            animation: `float ${3 + i * 0.5}s ease-in-out infinite`,
            animationDelay: `${i * 0.3}s`,
          }}
        />
      ))}
    </div>
  );
}

export default function Login({ onSelect }: LoginProps) {
  const [selectedUser, setSelectedUser] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [hasPassword, setHasPassword] = useState<boolean | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [avatars, setAvatars] = useState<Record<string, string>>({});
  const [shake, setShake] = useState(false);

  useEffect(() => {
    // Instant load from cache
    try {
      const cached = localStorage.getItem('avatars');
      if (cached) setAvatars(JSON.parse(cached));
    } catch {}
    // Then refresh from Firebase
    USERS.forEach(async (u) => {
      const snap = await get(ref(db, `profiles/${u.name}/avatar`));
      if (snap.exists()) {
        setAvatars((prev) => {
          const next = { ...prev, [u.name]: snap.val() };
          try { localStorage.setItem('avatars', JSON.stringify(next)); } catch {}
          return next;
        });
      }
    });
  }, []);

  const handleUserClick = async (name: string) => {
    setSelectedUser(name);
    setPassword('');
    setConfirmPassword('');
    setError('');
    setLoading(true);
    try {
      const snap = await get(ref(db, `profiles/${name}/password`));
      setHasPassword(snap.exists());
    } catch {
      setHasPassword(false);
    }
    setLoading(false);
  };

  const triggerError = (msg: string) => {
    setError(msg);
    setShake(true);
    setTimeout(() => setShake(false), 500);
  };

  const handleSubmit = async () => {
    if (!selectedUser) return;
    setError('');

    if (!hasPassword) {
      if (password.length < 3) { triggerError('Минимум 3 символа'); return; }
      if (password !== confirmPassword) { triggerError('Пароли не совпадают'); return; }
      setLoading(true);
      try {
        await fbSet(ref(db, `profiles/${selectedUser}/password`), password);
        onSelect(selectedUser);
      } catch { triggerError('Ошибка сохранения'); }
      setLoading(false);
    } else {
      setLoading(true);
      try {
        const snap = await get(ref(db, `profiles/${selectedUser}/password`));
        if (snap.val() === password) {
          onSelect(selectedUser);
        } else {
          triggerError('Неверный пароль');
        }
      } catch { triggerError('Ошибка проверки'); }
      setLoading(false);
    }
  };

  // Password screen
  if (selectedUser && hasPassword !== null) {
    const user = USERS.find((u) => u.name === selectedUser)!;
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0a0a12] p-4 relative">
        <FloatingOrbs />
        <div className={`w-full max-w-sm relative z-10 animate-fade-in-scale ${shake ? 'animate-[headShake_0.5s_ease-in-out]' : ''}`}>
          <button
            onClick={() => { setSelectedUser(null); setHasPassword(null); }}
            className="flex items-center gap-2 text-[#8888a0] hover:text-white transition-colors mb-8 group"
          >
            <ArrowLeft className="w-5 h-5 group-hover:-translate-x-1 transition-transform" />
            <span className="text-sm">Назад</span>
          </button>

          <div className="text-center mb-8">
            <div className="relative inline-block">
              {avatars[selectedUser] ? (
                <img src={avatars[selectedUser]} alt={selectedUser} className="w-24 h-24 rounded-2xl object-cover mx-auto mb-4 ring-2 ring-[#7c6aff]/30 ring-offset-2 ring-offset-[#0a0a12]" />
              ) : (
                <div className={`w-24 h-24 rounded-2xl bg-gradient-to-br ${user.gradient} flex items-center justify-center text-white text-4xl font-bold mx-auto mb-4 glow-accent animate-gradient`}>
                  {user.letter}
                </div>
              )}
              <div className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-[#161625] border-2 border-[#7c6aff]/30 flex items-center justify-center">
                <Shield className="w-3.5 h-3.5 text-[#7c6aff]" />
              </div>
            </div>
            <h2 className="text-2xl font-bold text-white mb-1 mt-2">{selectedUser}</h2>
            <p className="text-[#8888a0] text-sm">
              {hasPassword ? 'Введите пароль для входа' : 'Придумайте пароль для защиты'}
            </p>
          </div>

          <div className="space-y-3">
            <div className="relative group">
              <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4.5 h-4.5 text-[#555] group-focus-within:text-[#7c6aff] transition-colors" />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => { setPassword(e.target.value); setError(''); }}
                onKeyDown={(e) => e.key === 'Enter' && handleSubmit()}
                placeholder="Пароль"
                className="w-full bg-[#12121e] border border-[#252536] rounded-xl pl-11 pr-11 py-3.5 text-white placeholder-[#444] focus:outline-none focus:border-[#7c6aff]/50 focus:shadow-[0_0_0_3px_rgba(124,106,255,0.1)] transition-all text-[16px]"
                autoFocus
                autoComplete="off"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#555] hover:text-[#8888a0] transition-colors"
              >
                {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>

            {!hasPassword && (
              <div className="relative group animate-fade-in-up">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4.5 h-4.5 text-[#555] group-focus-within:text-[#7c6aff] transition-colors" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => { setConfirmPassword(e.target.value); setError(''); }}
                  onKeyDown={(e) => e.key === 'Enter' && handleSubmit()}
                  placeholder="Повторите пароль"
                  className="w-full bg-[#12121e] border border-[#252536] rounded-xl pl-11 pr-4 py-3.5 text-white placeholder-[#444] focus:outline-none focus:border-[#7c6aff]/50 focus:shadow-[0_0_0_3px_rgba(124,106,255,0.1)] transition-all text-[16px]"
                  autoComplete="off"
                />
              </div>
            )}

            {error && (
              <p className="text-red-400 text-sm text-center animate-fade-in-up">{error}</p>
            )}

            <button
              onClick={handleSubmit}
              disabled={loading || !password}
              className="w-full py-3.5 rounded-xl bg-gradient-to-r from-[#7c6aff] via-[#9b6aff] to-[#7c6aff] animate-gradient text-white font-semibold hover:shadow-lg hover:shadow-[#7c6aff]/25 active:scale-[0.97] transition-all disabled:opacity-30 disabled:hover:shadow-none glow-accent"
            >
              {loading ? (
                <span className="flex items-center justify-center gap-2">
                  <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  Загрузка...
                </span>
              ) : hasPassword ? 'Войти' : 'Сохранить и войти'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // User selection screen
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#0a0a12] p-4 relative">
      <FloatingOrbs />
      <div className="w-full max-w-md relative z-10">
        <div className="text-center mb-10 animate-fade-in-up">
          <div className="inline-flex items-center justify-center w-20 h-20 rounded-2xl bg-gradient-to-br from-[#7c6aff] to-[#ff6ab0] mb-6 glow-accent animate-float animate-gradient">
            <MessageCircle className="w-10 h-10 text-white" />
          </div>
          <h1 className="text-4xl font-black text-white mb-2">
            <span className="text-gradient">Nova Messenger</span>
          </h1>
          <p className="text-[#8888a0] text-sm flex items-center justify-center gap-1.5">
            <Sparkles className="w-4 h-4 text-[#7c6aff]" />
            Выбери аккаунт и залетай на сервер
            <Sparkles className="w-4 h-4 text-[#ff6ab0]" />
          </p>
        </div>

        <div className="space-y-3">
          {USERS.map((user, i) => (
            <button
              key={user.name}
              onClick={() => handleUserClick(user.name)}
              className="w-full group relative overflow-hidden rounded-2xl bg-[#12121e] border border-[#1e1e30] p-5 text-left transition-all duration-300 hover:border-[#7c6aff]/40 hover-lift border-glow animate-fade-in-up"
              style={{ animationDelay: `${i * 0.1}s` }}
            >
              {/* Shimmer effect on hover */}
              <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 animate-shimmer" />
              <div className="flex items-center gap-4 relative z-10">
                {avatars[user.name] ? (
                  <img src={avatars[user.name]} alt={user.name} className="w-14 h-14 rounded-xl object-cover shrink-0 ring-2 ring-white/5 group-hover:ring-[#7c6aff]/30 transition-all" />
                ) : (
                  <div className={`w-14 h-14 rounded-xl bg-gradient-to-br ${user.gradient} flex items-center justify-center text-white text-xl font-bold shrink-0 group-hover:shadow-lg transition-shadow animate-gradient`}>
                    {user.letter}
                  </div>
                )}
                <div className="flex-1">
                  <div className="text-lg font-semibold text-white group-hover:text-gradient transition-colors">
                    {user.name}
                  </div>
                  <div className="text-sm text-[#8888a0] group-hover:text-[#aaa] transition-colors">Войти в Nova как {user.name}</div>
                </div>
                <ArrowLeft className="w-5 h-5 text-[#333] rotate-180 group-hover:text-[#7c6aff] group-hover:translate-x-1 transition-all" />
              </div>
            </button>
          ))}
        </div>

        <p className="text-center text-[#333] text-xs mt-8 animate-fade-in-up" style={{ animationDelay: '0.4s' }}>
          Nova 2.0 • servers, chats, calls
        </p>
      </div>
    </div>
  );
}
