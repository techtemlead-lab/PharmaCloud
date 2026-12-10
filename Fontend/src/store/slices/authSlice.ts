import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import Cookies from 'js-cookie';

import {
  broadcastAuthEvent,
  clearMemoryAccessToken,
  getMemoryAccessToken,
  setMemoryAccessToken,
} from '@/lib/tokenMemory';
import type { EffectivePortalRole } from '@/lib/rbac';

export type AuthActorType = 'STAFF' | 'SUPER_ADMIN' | 'PATIENT';

export interface AuthSessionPayload {
  access: string;
  refresh?: string;
  actor_type: AuthActorType;
  effective_role?: EffectivePortalRole;
  user: Record<string, unknown>;
  tenant: {
    id: string;
    pharmacy_name: string;
    slug_subdomain: string;
    account_status: string;
  } | null;
  branch: {
    id: string;
    branch_name: string;
    branch_code: string;
  } | null;
  permissions: string[];
  plan_features: string[];
}

interface AuthState {
  accessToken: string | null;
  actorType: AuthActorType | null;
  user: Record<string, unknown> | null;
  tenant: AuthSessionPayload['tenant'];
  branch: AuthSessionPayload['branch'];
  permissions: string[];
  planFeatures: string[];
  isAuthenticated: boolean;
  verified: boolean;
  verifying: boolean;
  hydrated: boolean;
}

const LEGACY_STORAGE_KEY = 'pharmacloud_auth_session';

const initialState: AuthState = {
  accessToken: null,
  actorType: null,
  user: null,
  tenant: null,
  branch: null,
  permissions: [],
  planFeatures: [],
  isAuthenticated: false,
  verified: false,
  verifying: true,
  hydrated: false,
};

/**
 * Purge any legacy localStorage / JS-cookie tokens from older builds.
 * Refresh tokens belong strictly in HttpOnly cookies; access tokens belong strictly in memory.
 */
function purgeLegacyClientTokens(): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch {
      // Ignore storage access errors
    }
  }
}

function syncTenantWorkspaceCookie(
  actorType: AuthActorType | null,
  tenantSlug?: string | null
): void {
  if (actorType === 'STAFF' && tenantSlug) {
    Cookies.set('pharmacy_tenant_slug', tenantSlug, {
      expires: 7,
      path: '/',
      sameSite: 'lax',
    });
  } else {
    Cookies.remove('pharmacy_tenant_slug', { path: '/' });
  }
}

function resetAuthStateFields(state: AuthState): void {
  clearMemoryAccessToken();
  purgeLegacyClientTokens();
  Cookies.remove('pharmacy_tenant_slug', { path: '/' });
  state.accessToken = null;
  state.actorType = null;
  state.user = null;
  state.tenant = null;
  state.branch = null;
  state.permissions = [];
  state.planFeatures = [];
  state.isAuthenticated = false;
  state.verified = false;
  state.verifying = false;
  state.hydrated = true;
}

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    setCredentials(state, action: PayloadAction<AuthSessionPayload>) {
      const p = action.payload;
      setMemoryAccessToken(p.access);
      purgeLegacyClientTokens();
      syncTenantWorkspaceCookie(p.actor_type, p.tenant?.slug_subdomain);
      state.accessToken = p.access;
      state.actorType = p.actor_type;
      state.user = p.user;
      state.tenant = p.tenant;
      state.branch = p.branch;
      state.permissions = p.permissions ?? [];
      state.planFeatures = p.plan_features ?? [];
      state.isAuthenticated = true;
      state.verified = true;
      state.verifying = false;
      state.hydrated = true;
      broadcastAuthEvent('LOGIN');
    },
    setCredentialsSilent(state, action: PayloadAction<AuthSessionPayload>) {
      const p = action.payload;
      setMemoryAccessToken(p.access);
      purgeLegacyClientTokens();
      syncTenantWorkspaceCookie(p.actor_type, p.tenant?.slug_subdomain);
      state.accessToken = p.access;
      state.actorType = p.actor_type;
      state.user = p.user;
      state.tenant = p.tenant;
      state.branch = p.branch;
      state.permissions = p.permissions ?? [];
      state.planFeatures = p.plan_features ?? [];
      state.isAuthenticated = true;
      state.verified = true;
      state.verifying = false;
      state.hydrated = true;
    },
    setRefreshedAccessToken(state, action: PayloadAction<string>) {
      const nextAccess = action.payload;
      setMemoryAccessToken(nextAccess);
      state.accessToken = nextAccess;
    },
    markAuthVerified(
      state,
      action: PayloadAction<Omit<AuthSessionPayload, 'access' | 'refresh'>>
    ) {
      const p = action.payload;
      const latestAccess = getMemoryAccessToken() || state.accessToken || '';
      if (!latestAccess) {
        resetAuthStateFields(state);
        return;
      }
      setMemoryAccessToken(latestAccess);
      syncTenantWorkspaceCookie(p.actor_type, p.tenant?.slug_subdomain);
      state.accessToken = latestAccess;
      state.actorType = p.actor_type;
      state.user = p.user;
      state.tenant = p.tenant;
      state.branch = p.branch;
      state.permissions = p.permissions ?? [];
      state.planFeatures = p.plan_features ?? [];
      state.isAuthenticated = true;
      state.verified = true;
      state.verifying = false;
      state.hydrated = true;
    },
    finishAuthVerification(state) {
      state.verifying = false;
      state.hydrated = true;
    },
    updateAuthSession(
      state,
      action: PayloadAction<Partial<Omit<AuthSessionPayload, 'access' | 'refresh'>>>
    ) {
      const p = action.payload;
      if (p.user !== undefined) state.user = p.user;
      if (p.tenant !== undefined) state.tenant = p.tenant;
      if (p.branch !== undefined) state.branch = p.branch;
      if (p.permissions !== undefined) state.permissions = p.permissions;
      if (p.plan_features !== undefined) state.planFeatures = p.plan_features;
    },
    clearCredentials(state) {
      resetAuthStateFields(state);
      broadcastAuthEvent('LOGOUT');
    },
    resetLocalAuthState(state) {
      resetAuthStateFields(state);
    },
    hydrateAuth(state) {
      purgeLegacyClientTokens();
      state.hydrated = true;
      const memToken = getMemoryAccessToken();
      if (memToken) {
        state.accessToken = memToken;
        state.verifying = true;
      } else {
        state.verifying = true;
      }
    },
  },
});

export const {
  setCredentials,
  setCredentialsSilent,
  setRefreshedAccessToken,
  markAuthVerified,
  finishAuthVerification,
  updateAuthSession,
  clearCredentials,
  resetLocalAuthState,
  hydrateAuth,
} = authSlice.actions;

export default authSlice.reducer;
