import type { EffectivePortalRole } from '@/lib/rbac';
import type { AuthActorType } from '@/store/slices/authSlice';

export interface DecodedAccessTokenPayload {
  actor_type?: AuthActorType;
  actor_id?: string;
  user_type?: string;
  effective_role?: EffectivePortalRole;
  tenant_id?: string | null;
  tenant_slug?: string | null;
  branch_id?: string | null;
  permissions?: string[];
  exp?: number;
  jti?: string;
  token_type?: string;
}

const VALID_ROLES = new Set<EffectivePortalRole>([
  'SUPER_ADMIN',
  'PHARMACY_OWNER',
  'STAFF',
  'DOCTOR',
  'PATIENT',
]);

function decodeBase64UrlToUtf8(input: string): string | null {
  try {
    const base64 = input.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (base64.length % 4)) % 4;
    const padded = `${base64}${'='.repeat(padLen)}`;

    if (typeof Buffer !== 'undefined') {
      return Buffer.from(padded, 'base64').toString('utf8');
    }

    if (typeof atob === 'function') {
      const binary = atob(padded);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      return new TextDecoder().decode(bytes);
    }
    return null;
  } catch {
    return null;
  }
}

export function decodeJwtPayload(
  token: string | null | undefined
): DecodedAccessTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 3 || !parts[1]) return null;

  const jsonText = decodeBase64UrlToUtf8(parts[1]);
  if (!jsonText) return null;

  try {
    const parsed = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed as DecodedAccessTokenPayload;
  } catch {
    return null;
  }
}

export function isTokenExpired(
  payload: DecodedAccessTokenPayload | null,
  skewSeconds = 15
): boolean {
  if (!payload || typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) {
    return true;
  }
  return payload.exp * 1000 <= Date.now() + skewSeconds * 1000;
}

export function deriveRoleFromTokenPayload(
  payload: DecodedAccessTokenPayload | null
): EffectivePortalRole | null {
  if (!payload || !payload.actor_type) return null;
  if (payload.token_type && payload.token_type !== 'access') return null;

  if (payload.effective_role && VALID_ROLES.has(payload.effective_role)) {
    return payload.effective_role;
  }

  if (payload.actor_type === 'SUPER_ADMIN') return 'SUPER_ADMIN';
  if (payload.actor_type === 'PATIENT') return 'PATIENT';
  if (payload.actor_type === 'STAFF') {
    const userType = String(payload.user_type || '').toUpperCase();
    if (userType === 'DOCTOR') return 'DOCTOR';
    if (userType === 'OWNER' || userType === 'MANAGER') return 'PHARMACY_OWNER';
    return 'STAFF';
  }
  return null;
}
