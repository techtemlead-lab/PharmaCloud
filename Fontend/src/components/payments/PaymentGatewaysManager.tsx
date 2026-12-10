'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  CreditCard,
  ShieldCheck,
  Search,
  RefreshCw,
  Settings,
  CheckCircle2,
  AlertTriangle,
  Eye,
  EyeOff,
  Copy,
  Check,
  ExternalLink,
  Trash2,
  Zap,
  Globe,
  Lock,
  Sparkles,
  FlaskConical,
  Radio,
  Star,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  PAYMENT_GATEWAYS_CATALOG,
  PaymentGatewaySpec,
  extractApiErrorMessage,
  isPlanLimitError,
} from '@/lib/paymentGatewaysCatalog';

export interface UnifiedGatewayRecord {
  id: string;
  provider: string;
  display_name?: string;
  mode: 'sandbox' | 'live';
  is_active: boolean;
  is_default?: boolean;
  supported_currencies?: string[];
  notes?: string;
  last_tested_at?: string | null;
  last_test_status?: string;
  last_test_message?: string;
  public_credentials?: Record<string, string>;
  configured_fields?: string[];
  is_configured?: boolean;
  webhook_url?: string;
  ipn_url?: string;
}

export interface SaveGatewayPayload {
  existingId?: string;
  provider: string;
  display_name: string;
  mode: 'sandbox' | 'live';
  is_active: boolean;
  is_default?: boolean;
  supported_currencies: string[];
  notes?: string;
  credentials: Record<string, string>;
}

interface PaymentGatewaysManagerProps {
  scope: 'platform' | 'store';
  storeSlug?: string;
  items: UnifiedGatewayRecord[];
  isLoading: boolean;
  isSaving?: boolean;
  onRefresh: () => void;
  onSave: (payload: SaveGatewayPayload) => Promise<unknown>;
  onToggleActive: (item: UnifiedGatewayRecord, nextActive: boolean) => Promise<unknown>;
  onSetDefault?: (item: UnifiedGatewayRecord) => Promise<unknown>;
  onDelete: (item: UnifiedGatewayRecord) => Promise<unknown>;
  onTest: (item: UnifiedGatewayRecord) => Promise<unknown>;
}

const GROUP_TABS: Array<{
  id: 'all' | 'bd_aggregator' | 'mfs' | 'international' | 'configured';
  label: string;
}> = [
  { id: 'all', label: 'All Gateways' },
  { id: 'bd_aggregator', label: 'BD Gateways' },
  { id: 'mfs', label: 'Mobile Banking (MFS)' },
  { id: 'international', label: 'International' },
  { id: 'configured', label: 'Configured' },
];

export default function PaymentGatewaysManager({
  scope,
  storeSlug,
  items,
  isLoading,
  isSaving = false,
  onRefresh,
  onSave,
  onToggleActive,
  onDelete,
  onTest,
}: PaymentGatewaysManagerProps) {
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState<
    'all' | 'bd_aggregator' | 'mfs' | 'international' | 'configured'
  >('all');
  const [selectedSpec, setSelectedSpec] = useState<PaymentGatewaySpec | null>(null);

  // Modal Form State
  const [mode, setMode] = useState<'sandbox' | 'live'>('sandbox');
  const [isActive, setIsActive] = useState(true);
  const [isDefault, setIsDefault] = useState(false);
  const [notes, setNotes] = useState('');
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [showSecrets, setShowSecrets] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [testFeedback, setTestFeedback] = useState<{
    ok: boolean;
    message: string;
    missing_fields?: string[];
  } | null>(null);
  const [planErrorBanner, setPlanErrorBanner] = useState<string | null>(null);

  const apiBase = (process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000/api').replace(
    /\/$/,
    ''
  );

  const recordByProvider = useMemo(() => {
    const map = new Map<string, UnifiedGatewayRecord>();
    items.forEach((item) => {
      const key = (item.provider || '').trim().toLowerCase();
      if (key) map.set(key, item);
    });
    return map;
  }, [items]);

  const stats = useMemo(() => {
    const configured = items.filter(
      (i) => i.is_configured || (i.configured_fields?.length || 0) > 0
    ).length;
    const activeLive = items.filter((i) => i.is_active && i.mode === 'live').length;
    const activeSandbox = items.filter((i) => i.is_active && i.mode === 'sandbox').length;
    return { configured, activeLive, activeSandbox };
  }, [items]);

  const filteredSpecs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return PAYMENT_GATEWAYS_CATALOG.filter((spec) => {
      const saved = recordByProvider.get(spec.provider);
      const matchesTab =
        activeTab === 'all'
          ? true
          : activeTab === 'configured'
            ? Boolean(saved)
            : spec.group === activeTab || (activeTab === 'bd_aggregator' && spec.group === 'manual');
      if (!matchesTab) return false;
      if (!q) return true;
      return (
        spec.name.toLowerCase().includes(q) ||
        spec.provider.toLowerCase().includes(q) ||
        spec.tagline.toLowerCase().includes(q) ||
        spec.description.toLowerCase().includes(q)
      );
    });
  }, [search, activeTab, recordByProvider]);

  const buildWebhookUrl = (provider: string, existing?: UnifiedGatewayRecord) => {
    if (existing?.webhook_url) return existing.webhook_url;
    if (scope === 'platform') return `${apiBase}/billing/webhooks/${provider}/`;
    return `${apiBase}/payments/webhooks/${storeSlug || 'store'}/${provider}/`;
  };

  const buildIpnUrl = (provider: string, existing?: UnifiedGatewayRecord) => {
    if (existing?.ipn_url) return existing.ipn_url;
    if (scope === 'platform') return `${apiBase}/billing/ipn/${provider}/`;
    return `${apiBase}/payments/ipn/${storeSlug || 'store'}/${provider}/`;
  };

  const handleOpenModal = (spec: PaymentGatewaySpec) => {
    const existing = recordByProvider.get(spec.provider);
    setSelectedSpec(spec);
    setMode(existing?.mode === 'live' ? 'live' : 'sandbox');
    setIsActive(existing ? Boolean(existing.is_active) : true);
    setIsDefault(Boolean(existing?.is_default));
    setNotes(existing?.notes || '');
    setShowSecrets({});
    setTestFeedback(null);
    setPlanErrorBanner(null);

    const initialForm: Record<string, string> = {};
    spec.fields.forEach((f) => {
      if (!f.isSecret && existing?.public_credentials?.[f.key]) {
        initialForm[f.key] = existing.public_credentials[f.key];
      } else {
        // Leave secrets blank when masked so we never accidentally overwrite saved secrets
        initialForm[f.key] = '';
      }
    });
    setFormValues(initialForm);
  };

  const handleCopy = (key: string, text: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(text);
      setCopiedKey(key);
      toast.success('Copied URL to clipboard');
      setTimeout(() => setCopiedKey(null), 1800);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSpec) return;

    const existing = recordByProvider.get(selectedSpec.provider);
    const configuredSet = new Set(existing?.configured_fields || []);

    const missingRequired = selectedSpec.fields.filter((f) => {
      if (!f.required) return false;
      const entered = (formValues[f.key] || '').trim();
      if (entered) return false;
      if (f.isSecret && configuredSet.has(f.key)) return false;
      return true;
    });

    if (missingRequired.length > 0) {
      toast.error(
        `Please fill required fields: ${missingRequired.map((f) => f.label).join(', ')}`
      );
      return;
    }

    const credentialsPayload: Record<string, string> = {};
    selectedSpec.fields.forEach((f) => {
      const val = (formValues[f.key] || '').trim();
      if (f.isSecret) {
        if (val) credentialsPayload[f.key] = val;
      } else {
        credentialsPayload[f.key] = val;
      }
    });

    setPlanErrorBanner(null);
    try {
      const savedRes = await onSave({
        existingId: existing?.id,
        provider: selectedSpec.provider,
        display_name: selectedSpec.name,
        mode,
        is_active: isActive,
        is_default: isDefault,
        supported_currencies: selectedSpec.currencies,
        notes,
        credentials: credentialsPayload,
      });
      toast.success(`${selectedSpec.name} (${mode.toUpperCase()}) saved successfully!`);
      setSelectedSpec(null);
      onRefresh();
      return savedRes;
    } catch (err: unknown) {
      const msg = extractApiErrorMessage(err, `Failed to save ${selectedSpec.name}.`);
      if (scope === 'store' && isPlanLimitError(err)) {
        setPlanErrorBanner(msg);
      }
      toast.error(msg);
    }
  };

  const handleTestGateway = async (item: UnifiedGatewayRecord, fromModal = false) => {
    setTestingId(item.id);
    if (fromModal) setTestFeedback(null);
    try {
      const res = (await onTest(item)) as {
        ok?: boolean;
        message?: string;
        missing_fields?: string[];
      };
      const ok = Boolean(res?.ok);
      const message = res?.message || (ok ? 'Credentials validated!' : 'Validation failed.');
      if (fromModal) {
        setTestFeedback({
          ok,
          message,
          missing_fields: res?.missing_fields || [],
        });
      }
      if (ok) {
        toast.success(message);
      } else {
        toast.warning(message);
      }
      onRefresh();
    } catch (err: unknown) {
      const msg = extractApiErrorMessage(err, 'Connection test failed.');
      if (fromModal) setTestFeedback({ ok: false, message: msg });
      toast.error(msg);
    } finally {
      setTestingId(null);
    }
  };

  const handleQuickToggle = async (item: UnifiedGatewayRecord) => {
    setTogglingId(item.id);
    try {
      await onToggleActive(item, !item.is_active);
      toast.success(
        `${item.display_name || item.provider.toUpperCase()} is now ${!item.is_active ? 'Active' : 'Disabled'}`
      );
      onRefresh();
    } catch (err: unknown) {
      toast.error(extractApiErrorMessage(err, 'Failed to update gateway status.'));
    } finally {
      setTogglingId(null);
    }
  };

  const handleDeleteGateway = async (item: UnifiedGatewayRecord) => {
    try {
      await onDelete(item);
      toast.success(`${item.display_name || item.provider.toUpperCase()} credentials removed.`);
      setSelectedSpec(null);
      onRefresh();
    } catch (err: unknown) {
      toast.error(extractApiErrorMessage(err, 'Failed to remove gateway.'));
    }
  };

  const activeExisting = selectedSpec ? recordByProvider.get(selectedSpec.provider) : undefined;
  const activeConfiguredSet = new Set(activeExisting?.configured_fields || []);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs sm:flex-row sm:items-center sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-orange-200 bg-orange-50 text-[#FE4504] dark:border-orange-900/60 dark:bg-orange-950/50">
            <CreditCard className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-white">
                {scope === 'platform'
                  ? 'Platform Payment Gateways'
                  : 'Pharmacy Payment Gateway Settings'}
              </h1>
              <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                {scope === 'platform' ? 'SaaS Subscriptions Billing' : `Store: ${storeSlug || 'active'}`}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {scope === 'platform'
                ? 'Configure SSLCommerz, EPS Payment, bKash, Nagad, aamarPay, ShurjoPay, UddoktaPay & Stripe API keys for Pharmacy Owner SaaS subscriptions.'
                : 'Connect SSLCommerz, EPS Payment, bKash, Nagad, aamarPay, ShurjoPay, UddoktaPay & Stripe so patients can pay for medicines and doctor appointments.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex cursor-pointer items-center gap-1.5 self-start rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 sm:self-auto dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          <span>Reload</span>
        </button>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Configured Gateways
          </span>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-2xl font-extrabold text-slate-900 dark:text-white">
              {stats.configured}
            </span>
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              of {PAYMENT_GATEWAYS_CATALOG.length} supported
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Active Live Mode
          </span>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">
              {stats.activeLive}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
              <Radio className="h-3 w-3" /> Production
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Active Sandbox Mode
          </span>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-2xl font-extrabold text-amber-600 dark:text-amber-400">
              {stats.activeSandbox}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
              <FlaskConical className="h-3 w-3" /> Test Mode
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/25">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div>
            <p className="text-xs font-bold text-emerald-950 dark:text-emerald-200">
              Server-Side Secret Masking
            </p>
            <p className="text-[11px] leading-snug text-emerald-800 dark:text-emerald-300/80">
              Secrets never return unmasked or leak to patient checkout APIs.
            </p>
          </div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col items-stretch justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-2xs lg:flex-row lg:items-center dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
          {GROUP_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`cursor-pointer whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                activeTab === tab.id
                  ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search SSLCommerz, EPS, bKash..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-9 text-xs text-slate-900 focus:border-[#FE4504] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>
      </div>

      {/* Gateways Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {filteredSpecs.map((spec) => {
          const saved = recordByProvider.get(spec.provider);
          const isConfigured = Boolean(saved?.is_configured);
          const isSaved = Boolean(saved);
          const isActiveNow = Boolean(saved?.is_active);
          const isLive = saved?.mode === 'live';
          const isDefaultGw = Boolean(saved?.is_default);

          return (
            <div
              key={spec.provider}
              className={`flex flex-col justify-between rounded-2xl border bg-white p-5 shadow-2xs transition-all dark:bg-slate-900 ${
                isSaved && isActiveNow
                  ? 'border-slate-300 ring-1 ring-slate-200 dark:border-slate-700 dark:ring-slate-800'
                  : 'border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-3">
                    <div
                      className={`flex size-11 shrink-0 items-center justify-center rounded-2xl border text-xs font-extrabold ${spec.badgeStyle}`}
                    >
                      {spec.shortCode}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="truncate text-sm font-bold text-slate-900 dark:text-white">
                          {spec.name}
                        </h3>
                        {isDefaultGw && (
                          <span className="inline-flex items-center gap-0.5 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                            <Star className="h-2.5 w-2.5 fill-amber-500 text-amber-500" />
                            Default
                          </span>
                        )}
                      </div>
                      <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {spec.tagline}
                      </p>
                    </div>
                  </div>

                  {isSaved && (
                    <label
                      className="relative inline-flex shrink-0 cursor-pointer items-center"
                      title={isActiveNow ? 'Disable Gateway' : 'Enable Gateway'}
                    >
                      <input
                        type="checkbox"
                        checked={isActiveNow}
                        disabled={togglingId === saved?.id}
                        onChange={() => saved && handleQuickToggle(saved)}
                        className="peer sr-only"
                      />
                      <div className="peer h-5 w-9 rounded-full bg-slate-200 peer-checked:bg-emerald-600 peer-focus:outline-none after:absolute after:top-[2px] after:left-[2px] after:h-4 after:w-4 after:rounded-full after:border after:border-slate-300 after:bg-white after:transition-all after:content-[''] peer-checked:after:translate-x-full peer-checked:after:border-white dark:bg-slate-700" />
                    </label>
                  )}
                </div>

                {/* Status Badges Row */}
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {isSaved ? (
                    <>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                          isActiveNow
                            ? isLive
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            : 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {isActiveNow ? `Active • ${isLive ? 'Live' : 'Sandbox'}` : 'Disabled'}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          isConfigured
                            ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                            : 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                        }`}
                      >
                        {isConfigured
                          ? `${saved?.configured_fields?.length || spec.fields.length} keys saved`
                          : 'Incomplete keys'}
                      </span>
                    </>
                  ) : (
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                      Not Configured
                    </span>
                  )}

                  {spec.currencies.map((cur) => (
                    <span
                      key={cur}
                      className="rounded border border-slate-200/80 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    >
                      {cur}
                    </span>
                  ))}
                </div>

                <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {spec.description}
                </p>

                {saved?.last_test_status && (
                  <div
                    className={`mt-3 flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] ${
                      saved.last_test_status === 'passed'
                        ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                        : 'bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200'
                    }`}
                  >
                    {saved.last_test_status === 'passed' ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span className="truncate">
                      {saved.last_test_message || `Last test: ${saved.last_test_status}`}
                    </span>
                  </div>
                )}
              </div>

              {/* Card Footer Actions */}
              <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                <a
                  href={spec.docsUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 transition-colors hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <span>API Docs</span>
                  <ExternalLink className="h-3 w-3" />
                </a>

                <div className="flex items-center gap-1.5">
                  {isSaved && (
                    <button
                      type="button"
                      disabled={testingId === saved?.id}
                      onClick={() => saved && handleTestGateway(saved, false)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      <Zap
                        className={`h-3 w-3 text-amber-500 ${
                          testingId === saved?.id ? 'animate-pulse' : ''
                        }`}
                      />
                      <span>{testingId === saved?.id ? 'Testing...' : 'Test'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleOpenModal(spec)}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                      isSaved
                        ? 'border border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700'
                        : 'bg-[#FE4504] text-white shadow-2xs hover:bg-[#e03d03]'
                    }`}
                  >
                    <Settings className="h-3.5 w-3.5" />
                    <span>{isSaved ? 'Configure Keys' : 'Configure API'}</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Configuration Modal */}
      {selectedSpec && (
        <div
          onClick={() => setSelectedSpec(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <div
                  className={`flex size-10 items-center justify-center rounded-xl border text-xs font-extrabold ${selectedSpec.badgeStyle}`}
                >
                  {selectedSpec.shortCode}
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {selectedSpec.name}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {scope === 'platform'
                      ? 'Platform SaaS Billing Credentials'
                      : `Store Credentials (${storeSlug || 'active'})`}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedSpec(null)}
                className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {planErrorBanner && (
              <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div className="space-y-1.5">
                  <p className="font-bold">{planErrorBanner}</p>
                  <p className="text-[11px] text-amber-800">
                    You can switch Environment Mode to <strong>Sandbox / Test</strong> right now, or upgrade your pharmacy subscription plan.
                  </p>
                  <div className="flex items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setMode('sandbox');
                        setPlanErrorBanner(null);
                      }}
                      className="cursor-pointer rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-amber-700"
                    >
                      Switch to Sandbox Mode
                    </button>
                    <Link
                      href="/subscriptions"
                      className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                    >
                      View Plans
                    </Link>
                  </div>
                </div>
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-4 space-y-4">
              {/* Environment & Status */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200">
                    Environment Mode
                  </label>
                  <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1 text-xs font-semibold dark:bg-slate-800">
                    <button
                      type="button"
                      onClick={() => setMode('sandbox')}
                      className={`cursor-pointer rounded-lg py-1.5 transition-all ${
                        mode === 'sandbox'
                          ? 'bg-white text-amber-700 shadow-2xs dark:bg-slate-900 dark:text-amber-300'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                      }`}
                    >
                      Sandbox / Test
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode('live')}
                      className={`cursor-pointer rounded-lg py-1.5 transition-all ${
                        mode === 'live'
                          ? 'bg-emerald-600 text-white shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                      }`}
                    >
                      Live Production
                    </button>
                  </div>
                </div>

                <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 dark:border-slate-700 dark:bg-slate-800/60">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      Gateway Enabled
                    </span>
                    <label className="relative inline-flex cursor-pointer items-center">
                      <input
                        type="checkbox"
                        checked={isActive}
                        onChange={(e) => setIsActive(e.target.checked)}
                        className="peer sr-only"
                      />
                      <div className="peer h-5 w-9 rounded-full bg-slate-200 peer-checked:bg-emerald-600 after:absolute after:top-[2px] after:left-[2px] after:h-4 after:w-4 after:rounded-full after:border after:border-slate-300 after:bg-white after:transition-all after:content-[''] peer-checked:after:translate-x-full peer-checked:after:border-white dark:bg-slate-700" />
                    </label>
                  </div>

                  <label className="mt-2 flex cursor-pointer items-center gap-2 border-t border-slate-200 pt-2 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={isDefault}
                      onChange={(e) => setIsDefault(e.target.checked)}
                      className="rounded border-slate-300 text-[#FE4504] focus:ring-[#FE4504]"
                    />
                    <span>
                      {scope === 'platform'
                        ? 'Set as Default Platform Gateway'
                        : 'Set as Default Store Gateway'}
                    </span>
                  </label>
                </div>
              </div>

              {/* Endpoint Preview */}
              <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] dark:border-slate-700 dark:bg-slate-800/60">
                <span className="flex shrink-0 items-center gap-1 font-semibold text-slate-500 dark:text-slate-400">
                  <Globe className="h-3.5 w-3.5" /> API Endpoint:
                </span>
                <code className="truncate font-mono text-slate-700 dark:text-slate-200">
                  {mode === 'sandbox' ? selectedSpec.sandboxEndpoint : selectedSpec.liveEndpoint}
                </code>
              </div>

              {/* Dynamic Credential Fields */}
              <div className="space-y-3">
                {selectedSpec.fields.map((field) => {
                  const isSavedSecret = Boolean(
                    field.isSecret && activeConfiguredSet.has(field.key)
                  );
                  const maskedHint = existingMaskedPreview(activeExisting, field.key);
                  return (
                    <div key={field.key}>
                      <div className="mb-1 flex items-center justify-between">
                        <label className="flex items-center gap-1 text-xs font-bold text-slate-700 dark:text-slate-200">
                          {field.isSecret && <Lock className="h-3 w-3 text-slate-400" />}
                          <span>
                            {field.label}
                            {field.required ? ' *' : ''}
                          </span>
                        </label>
                        {isSavedSecret && (
                          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                            Saved on server ({maskedHint || 'encrypted'})
                          </span>
                        )}
                      </div>

                      {field.inputType === 'textarea' ? (
                        <textarea
                          rows={3}
                          placeholder={
                            isSavedSecret ? 'Leave blank to keep existing key' : field.placeholder
                          }
                          value={formValues[field.key] || ''}
                          onChange={(e) =>
                            setFormValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                          }
                          className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 focus:border-[#FE4504] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      ) : (
                        <div className="relative">
                          <input
                            type={field.isSecret && !showSecrets[field.key] ? 'password' : 'text'}
                            placeholder={
                              isSavedSecret
                                ? `Saved (${maskedHint || '••••••••'}) — leave blank to keep`
                                : field.placeholder
                            }
                            value={formValues[field.key] || ''}
                            onChange={(e) =>
                              setFormValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                            }
                            className="w-full rounded-xl border border-slate-200 px-3 py-2 pr-9 font-mono text-xs text-slate-900 focus:border-[#FE4504] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                          {field.isSecret && (
                            <button
                              type="button"
                              onClick={() =>
                                setShowSecrets((prev) => ({
                                  ...prev,
                                  [field.key]: !prev[field.key],
                                }))
                              }
                              className="absolute top-2.5 right-2.5 cursor-pointer text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                            >
                              {showSecrets[field.key] ? (
                                <EyeOff className="h-3.5 w-3.5" />
                              ) : (
                                <Eye className="h-3.5 w-3.5" />
                              )}
                            </button>
                          )}
                        </div>
                      )}

                      {field.helpText && (
                        <p className="mt-1 text-[10px] text-slate-500">{field.helpText}</p>
                      )}
                    </div>
                  );
                })}
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-200">
                  Internal Notes (Optional)
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Merchant settlement account or sandbox test note..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#FE4504] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              {/* Callback / Webhook / IPN URLs */}
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-700 dark:bg-slate-800/50">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                  <Sparkles className="h-3.5 w-3.5 text-[#FE4504]" />
                  <span>Callback, Webhook &amp; IPN URLs</span>
                </div>

                {[
                  {
                    id: 'webhook',
                    label: 'Webhook',
                    url: buildWebhookUrl(selectedSpec.provider, activeExisting),
                  },
                  {
                    id: 'ipn',
                    label: 'IPN / Callback',
                    url: buildIpnUrl(selectedSpec.provider, activeExisting),
                  },
                ].map((row) => (
                  <div
                    key={row.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                  >
                    <div className="min-w-0">
                      <span className="mr-1.5 text-[10px] font-bold uppercase text-slate-500">
                        {row.label}:
                      </span>
                      <code className="break-all font-mono text-[11px] text-slate-700 dark:text-slate-200">
                        {row.url}
                      </code>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(row.id, row.url)}
                      className="shrink-0 cursor-pointer rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                      title="Copy URL"
                    >
                      {copiedKey === row.id ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                ))}
              </div>

              {/* Test Result Feedback */}
              {testFeedback && (
                <div
                  className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${
                    testFeedback.ok
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : 'border-rose-200 bg-rose-50 text-rose-900'
                  }`}
                >
                  {testFeedback.ok ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  )}
                  <div>
                    <p className="font-bold">{testFeedback.message}</p>
                    {testFeedback.missing_fields && testFeedback.missing_fields.length > 0 && (
                      <p className="mt-0.5 text-[11px]">
                        Missing fields: {testFeedback.missing_fields.join(', ')}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Modal Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  {activeExisting && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleDeleteGateway(activeExisting)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-400 dark:hover:bg-rose-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Remove</span>
                      </button>

                      <button
                        type="button"
                        disabled={testingId === activeExisting.id}
                        onClick={() => handleTestGateway(activeExisting, true)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <Zap className="h-3.5 w-3.5 text-amber-500" />
                        <span>
                          {testingId === activeExisting.id ? 'Testing...' : 'Test Configuration'}
                        </span>
                      </button>
                    </>
                  )}
                </div>

                <div className="ml-auto flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedSpec(null)}
                    className="cursor-pointer rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="cursor-pointer rounded-xl bg-[#FE4504] px-4 py-2 text-xs font-bold text-white shadow-2xs hover:bg-[#e03d03] disabled:opacity-60"
                  >
                    {isSaving ? 'Saving...' : 'Save Credentials'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function existingMaskedPreview(item: UnifiedGatewayRecord | undefined, key: string): string {
  return item?.public_credentials?.[key] || '';
}
