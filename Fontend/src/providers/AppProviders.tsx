'use client';

import { ThemeProvider } from 'next-themes';
import { useEffect, type ReactNode } from 'react';
import { Provider as ReduxProvider } from 'react-redux';
import { Toaster } from 'sonner';

import {
  clearMemoryAccessToken,
  getMemoryAccessToken,
  subscribeAuthBroadcast,
} from '@/lib/tokenMemory';
import { store } from '@/store';
import { pharmacyApi } from '@/store/api/pharmacyApi';
import {
  finishAuthVerification,
  hydrateAuth,
  resetLocalAuthState,
  setCredentialsSilent,
  setRefreshedAccessToken,
  type AuthSessionPayload,
} from '@/store/slices/authSlice';
import { setActivePortal, setActiveTenant } from '@/store/slices/workspaceSlice';

function applyWorkspaceFromPayload(me: AuthSessionPayload): void {
  if (me.tenant?.id) {
    store.dispatch(
      setActiveTenant({
        tenantId: me.tenant.id,
        defaultBranchId: me.branch?.id ?? '',
      })
    );
  }
  if (me.actor_type === 'SUPER_ADMIN') {
    store.dispatch(setActivePortal('SUPER_ADMIN'));
  } else if (me.actor_type === 'PATIENT') {
    store.dispatch(setActivePortal('PATIENT'));
  } else if (String(me.user?.user_type || '').toUpperCase() === 'DOCTOR') {
    store.dispatch(setActivePortal('DOCTOR'));
  } else {
    store.dispatch(setActivePortal('OWNER'));
  }
}

function AuthHydrator({ children }: { children: ReactNode }) {
  useEffect(() => {
    store.dispatch(hydrateAuth());

    let cancelled = false;
    const syncLiveSessionFromHttpOnlyCookie = async () => {
      const fetchSession = async () => {
        const res = await fetch('/api/auth/session', {
          method: 'GET',
          credentials: 'include',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });
        const payload = (await res.json()) as AuthSessionPayload & { authenticated?: boolean };
        return { ok: res.ok, payload };
      };

      try {
        // Hydrate via read-only-first session endpoint under a cross-tab Web Lock to avoid refresh collisions
        const result =
          typeof navigator !== 'undefined' && navigator.locks?.request
            ? await navigator.locks.request('pharmacloud_auth_session', fetchSession)
            : await fetchSession();

        if (cancelled) return;

        if (!result.ok || !result.payload?.authenticated || !result.payload?.access) {
          // Do not wipe a fresh login token that arrived in memory while hydration was in flight
          if (getMemoryAccessToken()) {
            store.dispatch(finishAuthVerification());
            return;
          }
          if (store.getState().auth.isAuthenticated) {
            store.dispatch(resetLocalAuthState());
            store.dispatch(pharmacyApi.util.resetApiState());
          } else {
            clearMemoryAccessToken();
            store.dispatch(finishAuthVerification());
          }
          return;
        }

        store.dispatch(setCredentialsSilent(result.payload));
        applyWorkspaceFromPayload(result.payload);
      } catch {
        if (cancelled) return;
        if (getMemoryAccessToken()) {
          store.dispatch(finishAuthVerification());
          return;
        }
        if (store.getState().auth.isAuthenticated) {
          store.dispatch(resetLocalAuthState());
          store.dispatch(pharmacyApi.util.resetApiState());
        } else {
          store.dispatch(finishAuthVerification());
        }
      }
    };

    void syncLiveSessionFromHttpOnlyCookie();

    const handleTokenRefreshed = (e: Event) => {
      const nextToken = (e as CustomEvent<string>).detail;
      if (typeof nextToken === 'string' && nextToken) {
        store.dispatch(setRefreshedAccessToken(nextToken));
      }
    };

    const handleSessionExpired = () => {
      store.dispatch(resetLocalAuthState());
      store.dispatch(pharmacyApi.util.resetApiState());
    };

    const unsubscribeBroadcast = subscribeAuthBroadcast((event) => {
      if (event === 'LOGOUT') {
        handleSessionExpired();
      } else if (event === 'LOGIN') {
        void syncLiveSessionFromHttpOnlyCookie();
      }
    });

    window.addEventListener('pharmacloud:token-refreshed', handleTokenRefreshed);
    window.addEventListener('pharmacloud:session-expired', handleSessionExpired);
    return () => {
      cancelled = true;
      unsubscribeBroadcast();
      window.removeEventListener('pharmacloud:token-refreshed', handleTokenRefreshed);
      window.removeEventListener('pharmacloud:session-expired', handleSessionExpired);
    };
  }, []);

  return <>{children}</>;
}

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <ReduxProvider store={store}>
      <ThemeProvider attribute="class" defaultTheme="light" enableSystem>
        <AuthHydrator>
          {children}
          <Toaster richColors position="top-right" closeButton />
        </AuthHydrator>
      </ThemeProvider>
    </ReduxProvider>
  );
}
