'use client';

import { Lock } from 'lucide-react';

import PaymentGatewaysManager, {
  type SaveGatewayPayload,
  type UnifiedGatewayRecord,
} from '@/components/payments/PaymentGatewaysManager';
import { getEffectivePortalRole } from '@/lib/rbac';
import { useAppSelector } from '@/store';
import {
  useDeletePlatformPaymentGatewayMutation,
  useDeleteStorePaymentGatewayMutation,
  useGetPlatformPaymentGatewaysQuery,
  useGetStorePaymentGatewaysQuery,
  useGetTenantsQuery,
  useSavePlatformPaymentGatewayMutation,
  useSaveStorePaymentGatewayMutation,
  useTestPlatformPaymentGatewayMutation,
  useTestStorePaymentGatewayMutation,
} from '@/store/api/pharmacyApi';

export default function PaymentGatewaysPage() {
  const auth = useAppSelector((state) => state.auth);
  const role = getEffectivePortalRole(auth);
  const isSuperAdmin = role === 'SUPER_ADMIN';
  const isPharmacyOwner = role === 'PHARMACY_OWNER';

  const activeTenantId = useAppSelector((state) => state.workspace.activeTenantId);
  const { data: tenants = [] } = useGetTenantsQuery(undefined, { skip: isSuperAdmin });
  const activeTenant = tenants.find((t) => t.id === activeTenantId) ?? tenants[0];

  const {
    data: platformGateways = [],
    isFetching: fetchingPlatform,
    refetch: refetchPlatform,
  } = useGetPlatformPaymentGatewaysQuery(undefined, { skip: !isSuperAdmin });

  const {
    data: storeGateways = [],
    isFetching: fetchingStore,
    refetch: refetchStore,
  } = useGetStorePaymentGatewaysQuery(activeTenantId || undefined, {
    skip: !isPharmacyOwner,
  });

  const [savePlatform, { isLoading: savingPlatform }] = useSavePlatformPaymentGatewayMutation();
  const [deletePlatform] = useDeletePlatformPaymentGatewayMutation();
  const [testPlatform] = useTestPlatformPaymentGatewayMutation();

  const [saveStore, { isLoading: savingStore }] = useSaveStorePaymentGatewayMutation();
  const [deleteStore] = useDeleteStorePaymentGatewayMutation();
  const [testStore] = useTestStorePaymentGatewayMutation();

  if (!isSuperAdmin && !isPharmacyOwner) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-slate-200 bg-white/70 p-8 text-center dark:border-slate-800 dark:bg-slate-900/50">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-300">
          <Lock className="h-6 w-6" />
        </div>
        <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
          Restricted Access
        </h2>
        <p className="max-w-md text-xs text-slate-500 dark:text-slate-400">
          Payment gateway configuration is reserved for the SaaS Owner (platform billing) and Pharmacy Owners (patient store &amp; appointment checkout).
        </p>
      </div>
    );
  }

  if (isSuperAdmin) {
    return (
      <PaymentGatewaysManager
        scope="platform"
        items={platformGateways}
        isLoading={fetchingPlatform}
        isSaving={savingPlatform}
        onRefresh={() => refetchPlatform()}
        onSave={async (payload: SaveGatewayPayload) => savePlatform(payload).unwrap()}
        onToggleActive={async (item: UnifiedGatewayRecord, nextActive: boolean) =>
          savePlatform({
            existingId: item.id,
            provider: item.provider,
            display_name: item.display_name || item.provider.toUpperCase(),
            mode: item.mode,
            is_active: nextActive,
            is_default: Boolean(item.is_default),
            supported_currencies: item.supported_currencies || ['BDT'],
            notes: item.notes || '',
          }).unwrap()
        }
        onDelete={async (item: UnifiedGatewayRecord) => deletePlatform(item.id).unwrap()}
        onTest={async (item: UnifiedGatewayRecord) => testPlatform(item.id).unwrap()}
      />
    );
  }

  return (
    <PaymentGatewaysManager
      scope="store"
      storeSlug={auth.tenant?.slug_subdomain || activeTenant?.slug_subdomain || 'store'}
      items={storeGateways}
      isLoading={fetchingStore}
      isSaving={savingStore}
      onRefresh={() => refetchStore()}
      onSave={async (payload: SaveGatewayPayload) =>
        saveStore({ ...payload, tenant: activeTenantId || auth.tenant?.id }).unwrap()
      }
      onToggleActive={async (item: UnifiedGatewayRecord, nextActive: boolean) =>
        saveStore({
          existingId: item.id,
          tenant: activeTenantId || auth.tenant?.id,
          provider: item.provider,
          display_name: item.display_name || item.provider.toUpperCase(),
          mode: item.mode,
          is_active: nextActive,
          is_default: Boolean(item.is_default),
          supported_currencies: item.supported_currencies || ['BDT'],
          notes: item.notes || '',
        }).unwrap()
      }
      onDelete={async (item: UnifiedGatewayRecord) => deleteStore(item.id).unwrap()}
      onTest={async (item: UnifiedGatewayRecord) => testStore(item.id).unwrap()}
    />
  );
}
