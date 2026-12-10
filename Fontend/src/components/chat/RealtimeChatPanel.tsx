'use client';

import Cookies from 'js-cookie';
import {
  CheckCheck,
  Loader2,
  MessageSquare,
  Search,
  Send,
  Stethoscope,
  User as UserIcon,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { getEffectivePortalRole } from '@/lib/rbac';
import { cn, formatDate } from '@/lib/utils';
import { buildWsUrl } from '@/lib/ws';
import { useAppDispatch, useAppSelector } from '@/store';
import {
  pharmacyApi,
  useGetChatMessagesQuery,
  useGetChatThreadsQuery,
  useMarkChatReadMutation,
  useSendChatMessageMutation,
} from '@/store/api/pharmacyApi';
import type { ChatMessage, ChatThread } from '@/types/schema';

export function RealtimeChatPanel() {
  const dispatch = useAppDispatch();
  const searchParams = useSearchParams();
  const auth = useAppSelector((s) => s.auth);
  const activePortal = useAppSelector((s) => s.workspace.activePortal);
  const role = getEffectivePortalRole(auth, activePortal);

  const paramPatient = searchParams.get('patient') || '';
  const paramDoctor = searchParams.get('doctor') || '';

  const [search, setSearch] = useState('');
  const [selectedRoomId, setSelectedRoomId] = useState<string>('');
  const [draft, setDraft] = useState('');
  const [liveMessages, setLiveMessages] = useState<ChatMessage[]>([]);
  const [wsStatus, setWsStatus] = useState<'connecting' | 'connected' | 'offline'>('offline');
  const [peerTyping, setPeerTyping] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { data: threads = [], isLoading: loadingThreads } = useGetChatThreadsQuery();

  useEffect(() => {
    if (threads.length === 0) return;
    if (paramPatient && paramDoctor) {
      const target = `${paramPatient}_${paramDoctor}`;
      if (threads.some((t) => t.room_id === target)) {
        setSelectedRoomId(target);
        return;
      }
    }
    if (!selectedRoomId || !threads.some((t) => t.room_id === selectedRoomId)) {
      setSelectedRoomId(threads[0].room_id);
    }
  }, [threads, paramPatient, paramDoctor, selectedRoomId]);

  const activeThread: ChatThread | null = useMemo(
    () => threads.find((t) => t.room_id === selectedRoomId) ?? null,
    [threads, selectedRoomId]
  );

  const { data: historyMessages = [], isFetching: loadingMessages } = useGetChatMessagesQuery(
    {
      patientId: activeThread?.patient_id ?? '',
      doctorId: activeThread?.doctor_id ?? '',
    },
    { skip: !activeThread }
  );

  const [sendChatMessage, { isLoading: isSendingRest }] = useSendChatMessageMutation();
  const [markChatRead] = useMarkChatReadMutation();

  // Merge RTK Query history and live WebSocket messages cleanly without duplicates
  useEffect(() => {
    setLiveMessages(historyMessages);
  }, [historyMessages, selectedRoomId]);

  useEffect(() => {
    if (!activeThread || !auth.isAuthenticated) {
      setWsStatus('offline');
      return;
    }

    let cancelled = false;
    const token = auth.accessToken || Cookies.get('pharmacy_access_token');
    const url = buildWsUrl(
      `/ws/chat/${activeThread.patient_id}/${activeThread.doctor_id}/`,
      token
    );
    if (!url) {
      setWsStatus('offline');
      return;
    }

    setWsStatus('connecting');
    const ws = new WebSocket(url);
    wsRef.current = ws;

    ws.onopen = () => {
      if (cancelled) return;
      setWsStatus('connected');
      ws.send(JSON.stringify({ action: 'mark_read' }));
      void markChatRead({
        patient: activeThread.patient_id,
        doctor_user: activeThread.doctor_id,
      });
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data) as {
          type?: string;
          message?: ChatMessage;
          typing?: { sender_type?: string; sender_name?: string; is_typing?: boolean };
          receipt?: { read_ids?: string[] };
        };

        if (data.type === 'message' && data.message) {
          const incoming = data.message;
          setLiveMessages((prev) =>
            prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]
          );
          setPeerTyping(null);
          dispatch(pharmacyApi.util.invalidateTags(['ChatThread']));
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ action: 'mark_read' }));
          }
          return;
        }

        if (data.type === 'typing' && data.typing) {
          const myType = role === 'PATIENT' ? 'PATIENT' : role === 'DOCTOR' ? 'DOCTOR' : 'STAFF';
          if (data.typing.sender_type !== myType && data.typing.is_typing) {
            setPeerTyping(data.typing.sender_name || 'Typing');
            if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
            typingTimeoutRef.current = setTimeout(() => setPeerTyping(null), 2600);
          } else if (!data.typing.is_typing) {
            setPeerTyping(null);
          }
          return;
        }

        if (data.type === 'read_receipt' && data.receipt?.read_ids) {
          const readSet = new Set(data.receipt.read_ids);
          setLiveMessages((prev) =>
            prev.map((m) => (readSet.has(m.id) ? { ...m, is_read: true } : m))
          );
        }
      } catch {
        // Ignore malformed websocket packets
      }
    };

    ws.onclose = () => {
      if (!cancelled) setWsStatus('offline');
    };

    ws.onerror = () => {
      ws.close();
    };

    return () => {
      cancelled = true;
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      ws.close();
      wsRef.current = null;
      setPeerTyping(null);
    };
  }, [
    activeThread?.patient_id,
    activeThread?.doctor_id,
    auth.isAuthenticated,
    auth.accessToken,
    role,
    dispatch,
    markChatRead,
  ]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [liveMessages.length, peerTyping]);

  const filteredThreads = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter(
      (t) =>
        t.patient_name.toLowerCase().includes(q) ||
        t.doctor_name.toLowerCase().includes(q) ||
        (t.doctor_specialty || '').toLowerCase().includes(q)
    );
  }, [threads, search]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || !activeThread) return;

    setDraft('');
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          action: 'message',
          body: text,
        })
      );
      return;
    }

    try {
      const created = await sendChatMessage({
        patient: activeThread.patient_id,
        doctor_user: activeThread.doctor_id,
        body: text,
      }).unwrap();
      setLiveMessages((prev) =>
        prev.some((m) => m.id === created.id) ? prev : [...prev, created]
      );
    } catch {
      setDraft(text);
      toast.error('Failed to send message.');
    }
  };

  const handleTyping = (val: string) => {
    setDraft(val);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          action: 'typing',
          is_typing: val.trim().length > 0,
        })
      );
    }
  };

  const mySenderType = role === 'PATIENT' ? 'PATIENT' : role === 'DOCTOR' ? 'DOCTOR' : 'STAFF';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950 dark:text-white">
            Real-Time Clinical Chat
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Instant Django Channels WebSocket messaging between patients, doctors, and pharmacy care teams
          </p>
        </div>
        <Badge variant={wsStatus === 'connected' ? 'success' : wsStatus === 'connecting' ? 'warning' : 'outline'} className="gap-1.5 px-3 py-1">
          {wsStatus === 'connected' ? (
            <>
              <Wifi className="h-3.5 w-3.5" />
              WebSocket Live
            </>
          ) : (
            <>
              <WifiOff className="h-3.5 w-3.5" />
              {wsStatus === 'connecting' ? 'Connecting WS...' : auth.isAuthenticated ? 'REST Fallback' : 'Demo Mode'}
            </>
          )}
        </Badge>
      </div>

      <div className="grid h-[calc(100vh-13.5rem)] min-h-[540px] gap-4 lg:grid-cols-12">
        {/* Thread List Sidebar */}
        <Card className="flex flex-col overflow-hidden border-slate-200/80 dark:border-slate-800 lg:col-span-4">
          <div className="border-b border-slate-100 p-3 dark:border-slate-800">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search doctor or patient..."
                className="pl-9"
              />
            </div>
          </div>

          <div className="flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800/70">
            {loadingThreads ? (
              <div className="flex items-center justify-center py-12 text-xs text-slate-500">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Loading conversations...
              </div>
            ) : filteredThreads.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No chat threads available yet.
              </div>
            ) : (
              filteredThreads.map((thread) => {
                const isSelected = activeThread?.room_id === thread.room_id;
                const primaryLabel =
                  role === 'PATIENT' ? thread.doctor_name : thread.patient_name;
                const secondaryLabel =
                  role === 'PATIENT'
                    ? thread.doctor_specialty || thread.pharmacy_name
                    : `Dr. ${thread.doctor_name.replace(/^Dr\.\s*/i, '')} · ${thread.patient_phone}`;
                return (
                  <button
                    key={thread.room_id}
                    type="button"
                    onClick={() => setSelectedRoomId(thread.room_id)}
                    className={cn(
                      'flex w-full cursor-pointer items-start gap-3 p-3.5 text-left transition-colors',
                      isSelected
                        ? 'bg-purple-50/80 dark:bg-purple-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-900/60'
                    )}
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-purple-600 to-violet-600 text-xs font-bold text-white shadow-xs">
                      {role === 'PATIENT' ? (
                        <Stethoscope className="h-4 w-4" />
                      ) : (
                        <UserIcon className="h-4 w-4" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                          {primaryLabel}
                        </p>
                        {thread.unread_count > 0 && (
                          <Badge variant="info" className="px-1.5 py-0 text-[10px]">
                            {thread.unread_count}
                          </Badge>
                        )}
                      </div>
                      <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {secondaryLabel}
                      </p>
                      <p className="mt-1 truncate text-xs text-slate-600 dark:text-slate-300">
                        {thread.last_message || 'Start a clinical consultation message...'}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </Card>

        {/* Active Conversation Panel */}
        <Card className="flex flex-col overflow-hidden border-slate-200/80 dark:border-slate-800 lg:col-span-8">
          {!activeThread ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <MessageSquare className="h-10 w-10 text-purple-500/70" />
              <h2 className="mt-3 text-base font-semibold">Select a conversation</h2>
              <p className="mt-1 text-xs text-slate-500">
                Choose a doctor or patient room on the left to chat in real time.
              </p>
            </div>
          ) : (
            <>
              {/* Thread Header */}
              <div className="flex items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/50">
                <div>
                  <h2 className="text-sm font-bold text-slate-950 dark:text-white">
                    {role === 'PATIENT' ? activeThread.doctor_name : activeThread.patient_name}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {role === 'PATIENT'
                      ? `${activeThread.doctor_specialty || 'Consultant'} · ${activeThread.pharmacy_name}`
                      : `Consultation with ${activeThread.doctor_name} · ${activeThread.patient_phone}`}
                  </p>
                </div>
                {peerTyping && (
                  <Badge variant="info" className="animate-pulse">
                    {peerTyping} is typing...
                  </Badge>
                )}
              </div>

              {/* Message Feed */}
              <div className="flex-1 space-y-3 overflow-y-auto p-4">
                {loadingMessages && liveMessages.length === 0 ? (
                  <div className="flex items-center justify-center py-12 text-xs text-slate-500">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Loading messages...
                  </div>
                ) : liveMessages.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500 dark:border-slate-800">
                    No messages yet in this consultation thread. Say hello below!
                  </div>
                ) : (
                  liveMessages.map((msg) => {
                    const isMine = msg.sender_type === mySenderType;
                    return (
                      <div
                        key={msg.id}
                        className={cn(
                          'flex flex-col gap-1',
                          isMine ? 'items-end' : 'items-start'
                        )}
                      >
                        <div
                          className={cn(
                            'max-w-[78%] rounded-2xl px-3.5 py-2.5 text-sm shadow-xs',
                            isMine
                              ? 'bg-gradient-to-br from-purple-600 to-violet-600 text-white'
                              : 'border border-slate-200/80 bg-white text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100'
                          )}
                        >
                          <div className="mb-0.5 flex items-center gap-2 text-[10px] opacity-80">
                            <span className="font-semibold">{msg.sender_name}</span>
                            <span>·</span>
                            <span>{msg.sender_type}</span>
                          </div>
                          <p className="whitespace-pre-wrap leading-relaxed">{msg.body}</p>
                        </div>
                        <div className="flex items-center gap-1 px-1 text-[10px] text-slate-400">
                          <span>{formatDate(msg.created_at, 'dd MMM, hh:mm a')}</span>
                          {isMine && (
                            <CheckCheck
                              className={cn(
                                'h-3 w-3',
                                msg.is_read ? 'text-purple-500' : 'text-slate-400'
                              )}
                            />
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={bottomRef} />
              </div>

              {/* Composer */}
              <form
                onSubmit={handleSend}
                className="flex items-center gap-2 border-t border-slate-100 bg-white p-3 dark:border-slate-800 dark:bg-slate-950"
              >
                <Input
                  value={draft}
                  onChange={(e) => handleTyping(e.target.value)}
                  placeholder="Write a clinical note, dosage question, or follow-up message..."
                  className="flex-1"
                />
                <Button
                  type="submit"
                  disabled={!draft.trim() || isSendingRest}
                  className="bg-purple-600 text-white hover:bg-purple-500"
                >
                  <Send className="h-4 w-4" />
                  <span>Send</span>
                </Button>
              </form>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
