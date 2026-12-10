'use client';

import type { PublicPaymentGateway, SalesPaymentMethod } from '@/types/schema';

export function deriveSalesPaymentMethod(gatewaySelection: string): SalesPaymentMethod {
  const key = gatewaySelection.trim().toLowerCase();
  if (key === 'cod' || key === 'cash') return 'CASH';
  if (key === 'stripe') return 'CARD';
  if (key === 'manual' || key === 'bank_transfer') return 'BANK_TRANSFER';
  return 'MOBILE_BANKING';
}

export function formatStoreGatewayLabel(gw: PublicPaymentGateway): string {
  const name = gw.display_name || gw.provider.toUpperCase();
  const modeTag = gw.mode === 'live' ? 'Live' : 'Sandbox';
  return `${name} (${modeTag})`;
}

export function StoreGatewaySelector({
  gateways = [],
  value,
  onChange,
  fallbackValue,
  fallbackLabel,
  ariaLabel = 'Payment Gateway',
  className = '',
}: {
  gateways?: PublicPaymentGateway[];
  value: string;
  onChange: (nextGateway: string) => void;
  fallbackValue: string;
  fallbackLabel: string;
  ariaLabel?: string;
  className?: string;
}) {
  const selectedGw = gateways.find((g) => g.provider === value);

  return (
    <div className="space-y-1.5">
      <select
        aria-label={ariaLabel}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white ${className}`}
      >
        {gateways.map((gw) => (
          <option key={gw.id} value={gw.provider}>
            {formatStoreGatewayLabel(gw)}
          </option>
        ))}
        <option value={fallbackValue}>{fallbackLabel}</option>
      </select>

      {selectedGw && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          <span
            className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
              selectedGw.mode === 'live'
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                : 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
            }`}
          >
            {selectedGw.mode === 'live' ? 'Instant Live Checkout' : 'Sandbox Test Mode'}
          </span>
          {selectedGw.supported_currencies?.length ? (
            <span>Currencies: {selectedGw.supported_currencies.join(', ')}</span>
          ) : null}
        </div>
      )}

      {selectedGw?.manual_instructions && (
        <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-2 text-[11px] text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
          {selectedGw.manual_instructions}
        </div>
      )}
    </div>
  );
}
