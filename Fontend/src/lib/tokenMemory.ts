/**
 * Strictly in-memory Access Token store & cross-tab session event channel.
 *
 * Security model:
 * - Access tokens are NEVER written to localStorage, sessionStorage, or JS-readable cookies.
 * - Refresh tokens live exclusively in HttpOnly; SameSite=Lax cookies managed by server BFF routes.
 * - Cross-tab login/logout notifications transmit only the event name ('LOGIN' | 'LOGOUT'), never tokens.
 */

let inMemoryAccessToken: string | null = null;

export function getMemoryAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function setMemoryAccessToken(token: string | null | undefined): void {
  const clean = typeof token === 'string' ? token.trim() : '';
  inMemoryAccessToken = clean || null;
}

export function clearMemoryAccessToken(): void {
  inMemoryAccessToken = null;
}

const AUTH_CHANNEL_NAME = 'pharmacloud_auth_events_v2';
const TAB_ID =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `tab_${Math.random().toString(36).slice(2)}_${Date.now()}`;

export type AuthBroadcastEvent = 'LOGIN' | 'LOGOUT';

export function broadcastAuthEvent(event: AuthBroadcastEvent): void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return;
  }
  try {
    const channel = new BroadcastChannel(AUTH_CHANNEL_NAME);
    channel.postMessage({ type: event, sender: TAB_ID });
    channel.close();
  } catch {
    // Ignore BroadcastChannel errors in restricted contexts
  }
}

export function subscribeAuthBroadcast(
  onEvent: (event: AuthBroadcastEvent) => void
): () => void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return () => {};
  }
  let channel: BroadcastChannel | null = null;
  try {
    channel = new BroadcastChannel(AUTH_CHANNEL_NAME);
    channel.onmessage = (
      msg: MessageEvent<{ type?: AuthBroadcastEvent; sender?: string }>
    ) => {
      if (msg.data?.sender === TAB_ID) {
        return;
      }
      if (msg.data?.type === 'LOGIN' || msg.data?.type === 'LOGOUT') {
        onEvent(msg.data.type);
      }
    };
  } catch {
    channel = null;
  }
  return () => {
    try {
      channel?.close();
    } catch {
      // Ignore cleanup errors
    }
  };
}
