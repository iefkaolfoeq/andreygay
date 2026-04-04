'use client';

import { useState, useEffect } from 'react';
import { db } from '@/lib/firebase';
import { ref, get, set as fbSet } from 'firebase/database';
import { MessageCircle, Lock, Eye, EyeOff, ArrowLeft } from 'lucide-react';

interface LoginProps {
  onSelect: (user: string) => void;
}

const USERS = [
  { name: 'Андрей', gradient: 'from-blue-500 to-cyan-400', letter: 'А' },
  { name: 'Влад', gradient: 'from-purple-500 to-pink-400', letter: 'В' },
  { name: 'Эмиль', gradient: 'from-orange-500 to-yellow-400', letter: 'Э' },
];

export default function Login({ onSelect }: LoginProps) {
  const [selectedUser, setSelectedUser] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [hasPassword, setHasPassword] = useState<boolean | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [avatars, setAvatars] = useState<Record<string, string>>({});

  // Load avatars for user buttons
  useEffect(() => {
    USERS.forEach(async (u) => {
      const snap = await get(ref(db, `profiles/${u.name}/avatar`));
      if (snap.exists()) {
        setAvatars((prev) => ({ ...prev, [u.name]: snap.val() }));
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

  const handleSubmit = async () => {
    if (!selectedUser) return;
    setError('');

    if (!hasPassword) {
      // Setting password for the first time
      if (password.length < 3) {
        setError('Минимум 3 символа');
        return;
      }
      if (password !== confirmPassword) {
        setError('Пароли не совпадают');
        return;
      }
      setLoading(true);
      try {
        await fbSet(ref(db, `profiles/${selectedUser}/password`), password);
        onSelect(selectedUser);
      } catch {
        setError('Ошибка сохранения');
      }
      setLoading(false);
    } else {
      // Checking existing password
      setLoading(true);
      try {
        const snap = await get(ref(db, `profiles/${selectedUser}/password`));
        if (snap.val() === password) {
          onSelect(selectedUser);
        } else {
          setError('Неверный пароль');
        }
      } catch {
        setError('Ошибка проверки');
      }
      setLoading(false);
    }
  };

  // Password screen
  if (selectedUser && hasPassword !== null) {
    const user = USERS.find((u) => u.name === selectedUser)!;
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0f0f1a] p-4">
        <div className="w-full max-w-sm">
          <button
            onClick={() => { setSelectedUser(null); setHasPassword(null); }}
            className="flex items-center gap-2 text-[#a0a0b0] hover:text-white transition-colors mb-8"
          >
            <ArrowLeft className="w-5 h-5" />
            <span className="text-sm">Назад</span>
          </button>

          <div className="text-center mb-8">
            {avatars[selectedUser] ? (
              <img
                src={avatars[selectedUser]}
                alt={selectedUser}
                className="w-20 h-20 rounded-2xl object-cover mx-auto mb-4"
              />
            ) : (
              <div className={`w-20 h-20 rounded-2xl bg-gradient-to-br ${user.gradient} flex items-center justify-center text-white text-3xl font-bold mx-auto mb-4`}>
                {user.letter}
              </div>
            )}
            <h2 className="text-2xl font-bold text-white mb-1">{selectedUser}</h2>
            <p className="text-[#a0a0b0] text-sm">
              {hasPassword ? 'Введите пароль' : 'Придумайте пароль'}
            </p>
          </div>

          <div className="space-y-3">
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-[#555]" />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => { setPassword(e.target.value); setError(''); }}
                onKeyDown={(e) => e.key === 'Enter' && handleSubmit()}
                placeholder="Пароль"
                className="w-full bg-[#1a1a2e] border border-[#2a2a4a] rounded-xl pl-11 pr-11 py-3 text-white placeholder-[#555] focus:outline-none focus:border-[#6c63ff]/50 transition-colors text-[16px]"
                autoFocus
                autoComplete="off"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#555] hover:text-[#a0a0b0]"
              >
                {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>

            {!hasPassword && (
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-[#555]" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => { setConfirmPassword(e.target.value); setError(''); }}
                  onKeyDown={(e) => e.key === 'Enter' && handleSubmit()}
                  placeholder="Повторите пароль"
                  className="w-full bg-[#1a1a2e] border border-[#2a2a4a] rounded-xl pl-11 pr-4 py-3 text-white placeholder-[#555] focus:outline-none focus:border-[#6c63ff]/50 transition-colors text-[16px]"
                  autoComplete="off"
                />
              </div>
            )}

            {error && (
              <p className="text-red-400 text-sm text-center">{error}</p>
            )}

            <button
              onClick={handleSubmit}
              disabled={loading || !password}
              className="w-full py-3 rounded-xl bg-gradient-to-br from-[#6c63ff] to-[#4834d4] text-white font-semibold hover:shadow-lg hover:shadow-[#6c63ff]/20 active:scale-[0.98] transition-all disabled:opacity-40"
            >
              {loading ? 'Загрузка...' : hasPassword ? 'Войти' : 'Сохранить и войти'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // User selection screen
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#0f0f1a] p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-10">
          <div className="inline-flex items-center justify-center w-20 h-20 rounded-2xl bg-gradient-to-br from-[#6c63ff] to-[#4834d4] mb-6 shadow-lg shadow-[#6c63ff]/20">
            <MessageCircle className="w-10 h-10 text-white" />
          </div>
          <h1 className="text-3xl font-bold text-white mb-2">Messenger</h1>
          <p className="text-[#a0a0b0] text-sm">Выбери свой аккаунт</p>
        </div>

        <div className="space-y-4">
          {USERS.map((user) => (
            <button
              key={user.name}
              onClick={() => handleUserClick(user.name)}
              className="w-full group relative overflow-hidden rounded-2xl bg-[#1a1a2e] border border-[#2a2a4a] p-5 text-left transition-all duration-300 hover:border-[#6c63ff]/50 hover:shadow-lg hover:shadow-[#6c63ff]/10"
            >
              <div className="flex items-center gap-4">
                {avatars[user.name] ? (
                  <img
                    src={avatars[user.name]}
                    alt={user.name}
                    className="w-14 h-14 rounded-xl object-cover shrink-0"
                  />
                ) : (
                  <div className={`w-14 h-14 rounded-xl bg-gradient-to-br ${user.gradient} flex items-center justify-center text-white text-xl font-bold shrink-0`}>
                    {user.letter}
                  </div>
                )}
                <div>
                  <div className="text-lg font-semibold text-white group-hover:text-[#6c63ff] transition-colors">
                    {user.name}
                  </div>
                  <div className="text-sm text-[#a0a0b0]">Войти как {user.name}</div>
                </div>
              </div>
            </button>
          ))}
        </div>

        <p className="text-center text-[#555] text-xs mt-8">
          Private Messenger • End-to-End
        </p>
      </div>
    </div>
  );
}
