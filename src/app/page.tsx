'use client';

import { useState } from 'react';
import Login from '@/components/Login';
import Chat from '@/components/Chat';

export default function Home() {
  const [currentUser, setCurrentUser] = useState<string | null>(null);

  if (!currentUser) {
    return <Login onSelect={setCurrentUser} />;
  }

  return <Chat currentUser={currentUser} onLogout={() => setCurrentUser(null)} />;
}
