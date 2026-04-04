'use client';

import { useState } from 'react';
import Login from '@/components/Login';
import ChatList from '@/components/ChatList';
import Chat from '@/components/Chat';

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

  if (activeChat) {
    return (
      <Chat
        currentUser={currentUser}
        chatId={activeChat.chatId}
        chatMode={activeChat.chatMode}
        dmUser={activeChat.dmUser}
        onBack={() => setActiveChat(null)}
      />
    );
  }

  return (
    <ChatList
      currentUser={currentUser}
      onLogout={() => { setCurrentUser(null); setActiveChat(null); }}
      onOpenChat={(chatId, chatMode, dmUser) => setActiveChat({ chatId, chatMode, dmUser })}
    />
  );
}
