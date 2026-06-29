'use client';

import { useState } from 'react';
import { db } from '@/lib/firebase';
import { get, ref, set as fbSet } from 'firebase/database';
import { Lock, LogIn, MessageCircle, Sparkles, UserPlus } from 'lucide-react';

interface LoginProps {
  onSelect: (user: string) => void;
}

function normalizeLogin(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9_а-яё-]/gi, '').slice(0, 24);
}

export default function Login({ onSelect }: LoginProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    const cleanLogin = normalizeLogin(login);
    setError('');
    if (cleanLogin.length < 3) { setError('Логин минимум 3 символа'); return; }
    if (password.length < 3) { setError('Пароль минимум 3 символа'); return; }
    if (mode === 'register' && password !== confirm) { setError('Пароли не совпадают'); return; }

    setLoading(true);
    try {
      const userRef = ref(db, `users/${cleanLogin}`);
      const snap = await get(userRef);

      if (mode === 'register') {
        if (snap.exists()) {
          setError('Такой логин уже занят');
          return;
        }
        await fbSet(userRef, {
          login: cleanLogin,
          password,
          createdAt: Date.now(),
        });
        onSelect(cleanLogin);
        return;
      }

      if (!snap.exists()) {
        setError('Такого аккаунта нет');
        return;
      }
      if (snap.val()?.password !== password) {
        setError('Неверный пароль');
        return;
      }
      onSelect(cleanLogin);
    } catch {
      setError('Не удалось войти. Проверь интернет или Firebase.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#070912] flex items-center justify-center p-4 relative overflow-hidden">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(88,101,242,0.24),transparent_34%),radial-gradient(circle_at_70%_75%,rgba(32,201,151,0.14),transparent_34%)]" />
      <div className="w-full max-w-sm relative z-10">
        <div className="text-center mb-8">
          <div className="w-20 h-20 rounded-[28px] bg-[#5865f2] flex items-center justify-center mx-auto mb-5 shadow-2xl shadow-[#5865f2]/25">
            <MessageCircle className="w-10 h-10 text-white" />
          </div>
          <h1 className="text-white text-4xl font-black">Nova</h1>
          <p className="text-[#8b93ad] text-sm mt-2 flex items-center justify-center gap-2">
            <Sparkles className="w-4 h-4 text-[#7dd3fc]" />
            Вход по логину и паролю
          </p>
        </div>

        <div className="rounded-[28px] border border-white/10 bg-[#10131e]/90 backdrop-blur-xl p-4 shadow-2xl">
          <div className="grid grid-cols-2 gap-2 mb-4">
            <button onClick={() => setMode('login')} className={`rounded-2xl py-2.5 text-sm font-bold ${mode === 'login' ? 'bg-[#5865f2] text-white' : 'bg-white/[0.05] text-[#9aa3bd]'}`}>
              Войти
            </button>
            <button onClick={() => setMode('register')} className={`rounded-2xl py-2.5 text-sm font-bold ${mode === 'register' ? 'bg-[#5865f2] text-white' : 'bg-white/[0.05] text-[#9aa3bd]'}`}>
              Регистрация
            </button>
          </div>

          <label className="block rounded-2xl border border-white/10 bg-black/20 px-3 py-2.5 mb-3">
            <span className="text-xs text-[#7f869d]">Логин</span>
            <input
              value={login}
              onChange={(e) => setLogin(normalizeLogin(e.target.value))}
              onKeyDown={(e) => e.key === 'Enter' && submit()}
              className="w-full bg-transparent outline-none text-white mt-1"
              placeholder="например: andrey"
              autoFocus
              autoComplete="username"
            />
          </label>

          <label className="block rounded-2xl border border-white/10 bg-black/20 px-3 py-2.5 mb-3">
            <span className="text-xs text-[#7f869d] flex items-center gap-1.5"><Lock className="w-3.5 h-3.5" /> Пароль</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && submit()}
              className="w-full bg-transparent outline-none text-white mt-1"
              placeholder="пароль"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            />
          </label>

          {mode === 'register' && (
            <label className="block rounded-2xl border border-white/10 bg-black/20 px-3 py-2.5 mb-3">
              <span className="text-xs text-[#7f869d]">Повтори пароль</span>
              <input
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && submit()}
                className="w-full bg-transparent outline-none text-white mt-1"
                placeholder="ещё раз"
                autoComplete="new-password"
              />
            </label>
          )}

          {error && <p className="text-red-300 text-sm text-center mb-3">{error}</p>}

          <button
            onClick={submit}
            disabled={loading}
            className="w-full rounded-2xl bg-[#5865f2] py-3.5 text-white font-black flex items-center justify-center gap-2 disabled:opacity-60 active:scale-[0.98] transition-all"
          >
            {mode === 'login' ? <LogIn className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
            {loading ? 'Проверяю...' : mode === 'login' ? 'Войти' : 'Создать аккаунт'}
          </button>
        </div>
      </div>
    </div>
  );
}
