import { Suspense } from 'react';

import { RealtimeChatPanel } from '@/components/chat/RealtimeChatPanel';

export default function ChatPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-slate-500">Loading real-time chat...</div>}>
      <RealtimeChatPanel />
    </Suspense>
  );
}
