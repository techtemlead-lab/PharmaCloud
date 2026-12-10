'use client';

import { useEffect } from 'react';
import { useGetActivePlatformGatewaysQuery } from '@/store/api/pharmacyApi';
import type { PaymentGateway, PublicPaymentGateway } from '@/types/schema';

export function mapProviderToSubscriptionGateway(provider: string): PaymentGateway {
  const normalized = provider.trim().toUpperCase();
  if (normalized === 'MANUAL') return 'BANK_TRANSFER';
  return normalized as PaymentGateway;
}

export function mapSubscriptionGatewayToProvider(gateway: PaymentGateway | string): string {
  const normalized = String(gateway || '').trim().toUpperCase();
  if (normalized === 'BANK_TRANSFER') return 'manual';
  return normalized.toLowerCase();
}

export function formatPlatformGatewayOptionLabel(gw: PublicPaymentGateway): string {
  const modeTag = gw.mode === 'live' ? 'Live' : 'Sandbox';
  const defaultTag = gw.is_default ? ' • Default' : '';
  return `${gw.display_name || gw.provider.toUpperCase()} (${modeTag}${defaultTag})`;
}

export function resolveEffectivePlatformGateway(
  activeGateways: PublicPaymentGateway[],
  selected: PaymentGateway | ''
): PaymentGateway | '' {
  if (activeGateways.length === 0) {
    return '';
  }
  const mappedValues = activeGateways.map((g) => mapProviderToSubscriptionGateway(g.provider));
  if (selected && mappedValues.includes(selected)) {
    return selected;
  }
  const preferred = activeGateways.find((g) => g.is_default) || activeGateways[0];
  return mapProviderToSubscriptionGateway(preferred.provider);
}

export function PlatformGatewaySelect({
  value,
  onChange,
  activeGateways: providedGateways,
  isLoading: providedLoading,
  disabled = false,
  className = '',
}: {
  value: PaymentGateway | '';
  onChange: (gw: PaymentGateway) => void;
  activeGateways?: PublicPaymentGateway[];
  isLoading?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const skipInternalFetch = providedGateways !== undefined;
  const { data: fetchedGateways = [], isLoading: internalLoading } =
    useGetActivePlatformGatewaysQuery(undefined, {
      skip: skipInternalFetch,
      refetchOnMountOrArgChange: true,
    });

  const gateways = providedGateways ?? fetchedGateways;
  const loading = providedLoading ?? (skipInternalFetch ? false : internalLoading);
  const resolvedValue = resolveEffectivePlatformGateway(gateways, value);

  useEffect(() => {
    if (gateways.length > 0 && resolvedValue && value !== resolvedValue) {
      onChange(resolvedValue);
    }
  }, [gateways, resolvedValue, value, onChange]);

  const selectedGateway = gateways.find(
    (g) => mapProviderToSubscriptionGateway(g.provider) === resolvedValue
  );

  return (
    <div className="flex flex-col gap-1">
      <select
        aria-label="Platform Payment Gateway"
        value={resolvedValue}
        disabled={disabled || loading || gateways.length === 0}
        onChange={(e) => {
          if (e.target.value) {
            onChange(e.target.value as PaymentGateway);
          }
        }}
        className={`h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-800 dark:bg-slate-900 ${className}`}
      >
        {loading ? (
          <option value="">Loading payment gateways...</option>
        ) : gateways.length > 0 ? (
          gateways.map((gw) => {
            const mapped = mapProviderToSubscriptionGateway(gw.provider);
            return (
              <option key={gw.id} value={mapped}>
                {formatPlatformGatewayOptionLabel(gw)}
              </option>
            );
          })
        ) : (
          <option value="">No active platform gateway configured</option>
        )}
      </select>
      {selectedGateway?.manual_instructions && (
        <p className="max-w-xs text-[11px] text-slate-500 dark:text-slate-400">
          {selectedGateway.manual_instructions}
        </p>
      )}
    </div>
  );
}
