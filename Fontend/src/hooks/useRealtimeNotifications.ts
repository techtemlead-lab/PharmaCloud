'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { getMemoryAccessToken } from '@/lib/tokenMemory';
import { buildWsUrl } from '@/lib/ws';
import { useAppDispatch, useAppSelector } from '@/store';
import { pharmacyApi } from '@/store/api/pharmacyApi';
import type { ChatMessage, SmartNotification } from '@/types/schema';

export function useRealtimeNotifications() {
  const dispatch = useAppDispatch();
  const isAuthenticated = useAppSelector((s) => s.auth.isAuthenticated);
  const accessToken = useAppSelector((s) => s.auth.accessToken);
  const [wsConnected, setWsConnected] = useState(false);
  const [wsUnreadCount, setWsUnreadCount] = useState<number | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    if (!isAuthenticated || typeof window === 'undefined') {
      setWsConnected(false);
      setWsUnreadCount(null);
      return;
    }

    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    let attempt = 0;

    const connect = () => {
      if (cancelled) return;
      const token = accessToken || getMemoryAccessToken();
      const url = buildWsUrl('/ws/notifications/', token);
      if (!url) return;

      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelled) return;
        attempt = 0;
        setWsConnected(true);
        pingTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ action: 'ping' }));
          }
        }, 25000);
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data) as {
            type?: string;
            unread_count?: number;
            notification?: SmartNotification;
            message?: ChatMessage;
          };

          if (data.type === 'connected' || data.type === 'unread_count') {
            if (typeof data.unread_count === 'number') {
              setWsUnreadCount(data.unread_count);
            }
            return;
          }

          if (data.type === 'notification' && data.notification) {
            const notif = data.notification;
            setWsUnreadCount((prev) => (typeof prev === 'number' ? prev + 1 : 1));
            toast.info(notif.title, {
              description: notif.message,
            });
            dispatch(
              pharmacyApi.util.invalidateTags([
                'SmartNotification',
                'Patient',
                'Appointment',
                'EPrescription',
                'SalesOrder',
                'MedicationCourse',
                'DashboardSummary',
                'SubscriptionInvoice',
                'TenantSubscription',
                'SuperAdminOverview',
              ])
            );
            return;
          }

          if (data.type === 'chat_alert' && data.message) {
            const msg = data.message;
            toast.message(`New message from ${msg.sender_name}`, {
              description: msg.body,
            });
            dispatch(
              pharmacyApi.util.invalidateTags(['ChatThread', 'ChatMessage'])
            );
          }
        } catch {
          // Ignore malformed frames
        }
      };

      ws.onclose = () => {
        if (pingTimer) {
          clearInterval(pingTimer);
          pingTimer = null;
        }
        setWsConnected(false);
        if (!cancelled) {
          const delay = Math.min(15000, 1500 * Math.pow(2, attempt));
          attempt += 1;
          reconnectTimer = setTimeout(connect, delay);
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      setWsConnected(false);
    };
  }, [isAuthenticated, accessToken, dispatch]);

  const markReadViaWs = (notificationId: string) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          action: 'mark_read',
          notification_id: notificationId,
        })
      );
    }
  };

  return { wsConnected, wsUnreadCount, markReadViaWs };
}
