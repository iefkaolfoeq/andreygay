'use client';

import { MessageCircle } from 'lucide-react';

interface LoginProps {
  onSelect: (user: string) => void;
}

export default function Login({ onSelect }: LoginProps) {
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
          <button
            onClick={() => onSelect('Андрей')}
            className="w-full group relative overflow-hidden rounded-2xl bg-[#1a1a2e] border border-[#2a2a4a] p-5 text-left transition-all duration-300 hover:border-[#6c63ff]/50 hover:shadow-lg hover:shadow-[#6c63ff]/10"
          >
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-xl bg-gradient-to-br from-blue-500 to-cyan-400 flex items-center justify-center text-white text-xl font-bold shrink-0">
                А
              </div>
              <div>
                <div className="text-lg font-semibold text-white group-hover:text-[#6c63ff] transition-colors">
                  Андрей
                </div>
                <div className="text-sm text-[#a0a0b0]">Войти как Андрей</div>
              </div>
            </div>
          </button>

          <button
            onClick={() => onSelect('Влад')}
            className="w-full group relative overflow-hidden rounded-2xl bg-[#1a1a2e] border border-[#2a2a4a] p-5 text-left transition-all duration-300 hover:border-[#6c63ff]/50 hover:shadow-lg hover:shadow-[#6c63ff]/10"
          >
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-xl bg-gradient-to-br from-purple-500 to-pink-400 flex items-center justify-center text-white text-xl font-bold shrink-0">
                В
              </div>
              <div>
                <div className="text-lg font-semibold text-white group-hover:text-[#6c63ff] transition-colors">
                  Влад
                </div>
                <div className="text-sm text-[#a0a0b0]">Войти как Влад</div>
              </div>
            </div>
          </button>
        </div>

        <p className="text-center text-[#555] text-xs mt-8">
          Private Messenger • End-to-End
        </p>
      </div>
    </div>
  );
}
