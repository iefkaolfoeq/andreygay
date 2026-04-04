'use client';

import { useState } from 'react';
import Login from '@/components/Login';
import ChatList from '@/components/ChatList';
import Chat from '@/components/Chat';
import { MessageCircle } from 'lucide-react';

interface ActiveChat {
  chatId: string;
  chatMode: 'group' | 'dm';
  dmUser?: string;
}

export default function Home() {
  const [currentUser, setCurrentUser] = useState<string | null>(null);
  const [activeChat, setActiveChat] = useState<ActiveChat | null>(null);

  if (!currentUser) {
    return <Login onSelect={setCurrentUser} />;
  }

  return (
    <div className="app-layout">
      {/* Sidebar — always rendered on desktop, hidden on mobile when chat is open */}
      <div className="sidebar" style={activeChat ? undefined : undefined}>
        <ChatList
          currentUser={currentUser}
          onLogout={() => { setCurrentUser(null); setActiveChat(null); }}
          onOpenChat={(chatId, chatMode, dmUser) => setActiveChat({ chatId, chatMode, dmUser })}
          activeChatId={activeChat?.chatId || null}
        />
      </div>

      {/* Chat panel — shows chat or empty state */}
      {activeChat ? (
        <div className="chat-panel">
          <Chat
            currentUser={currentUser}
            chatId={activeChat.chatId}
            chatMode={activeChat.chatMode}
            dmUser={activeChat.dmUser}
            onBack={() => setActiveChat(null)}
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
