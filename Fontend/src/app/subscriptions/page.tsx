'use client';

import {
  Check,
  CreditCard,
  Edit3,
  Layers,
  Lock,
  Plus,
  ShieldCheck,
  Sparkles,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { SEED_FEATURES } from '@/lib/mock-data';
import { getEffectivePortalRole } from '@/lib/rbac';
import { formatCurrency, formatDate } from '@/lib/utils';
import { useAppSelector } from '@/store';
import {
  useCreateSubscriptionPlanMutation,
  useGetActivePlatformGatewaysQuery,
  useGetSubscriptionPlansQuery,
  useGetTenantSubscriptionsQuery,
  useInitiateGatewayCheckoutMutation,
  useSubscribePlanMutation,
  useUpdatePlanFeatureMutation,
  useUpdateSubscriptionPlanMutation,
} from '@/store/api/pharmacyApi';
import {
  mapSubscriptionGatewayToProvider,
  PlatformGatewaySelect,
  resolveEffectivePlatformGateway,
} from '@/components/payments/PlatformGatewaySelect';
import type { BillingCycle, PaymentGateway, SubscriptionPlan } from '@/types/schema';

function SubscriptionsContent() {
  const searchParams = useSearchParams();
  const requestedPlanCode = (searchParams.get('plan') || '').trim().toLowerCase();
  const auth = useAppSelector((state) => state.auth);
  const role = getEffectivePortalRole(auth);
  const isSuperAdmin = role === 'SUPER_ADMIN';
  const activeTenantId = useAppSelector((state) => state.workspace.activeTenantId);

  const [billingCycle, setBillingCycle] = useState<BillingCycle>('MONTHLY');
  const [gateway, setGateway] = useState<PaymentGateway | ''>('');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);

  // Create plan form state
  const [planName, setPlanName] = useState('');
  const [planCode, setPlanCode] = useState('');
  const [planCodeTouched, setPlanCodeTouched] = useState(false);
  const [monthlyPrice, setMonthlyPrice] = useState('2500');
  const [yearlyPrice, setYearlyPrice] = useState('25000');
  const [maxUsers, setMaxUsers] = useState('15');
  const [maxBranches, setMaxBranches] = useState('3');
  const [featureSelection, setFeatureSelection] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(SEED_FEATURES.map((f) => [f.feature_key, true]))
  );

  // Edit plan state
  const [editName, setEditName] = useState('');
  const [editMonthlyPrice, setEditMonthlyPrice] = useState('');
  const [editYearlyPrice, setEditYearlyPrice] = useState('');
  const [editMaxUsers, setEditMaxUsers] = useState('');
  const [editMaxBranches, setEditMaxBranches] = useState('');
  const [editIsActive, setEditIsActive] = useState(true);

  const { data: plans = [], isLoading: plansLoading } = useGetSubscriptionPlansQuery(undefined, {
    refetchOnMountOrArgChange: true,
  });
  const { data: subscriptions = [] } = useGetTenantSubscriptionsQuery(
    isSuperAdmin ? undefined : activeTenantId,
    { refetchOnMountOrArgChange: true }
  );
  const { data: activePlatformGateways = [], isLoading: gatewaysLoading } =
    useGetActivePlatformGatewaysQuery(undefined, {
      skip: isSuperAdmin,
      refetchOnMountOrArgChange: true,
    });
  const effectiveGateway = resolveEffectivePlatformGateway(activePlatformGateways, gateway);

  const [createPlan, { isLoading: creatingPlan }] = useCreateSubscriptionPlanMutation();
  const [updatePlan, { isLoading: updatingPlan }] = useUpdateSubscriptionPlanMutation();
  const [updatePlanFeature] = useUpdatePlanFeatureMutation();
  const [subscribePlan, { isLoading: subscribing }] = useSubscribePlanMutation();
  const [initiateCheckout, { isLoading: initiatingCheckout }] = useInitiateGatewayCheckoutMutation();
  const [processingPlanCode, setProcessingPlanCode] = useState<string | null>(null);

  const currentTenantSub = !isSuperAdmin
    ? subscriptions.find((s) => s.status === 'ACTIVE') ??
      subscriptions.find((s) => s.status === 'TRIAL') ??
      subscriptions[0]
    : undefined;

  const startEditingPlan = (plan: SubscriptionPlan) => {
    setEditingPlanId(plan.id);
    setEditName(plan.plan_name);
    setEditMonthlyPrice(String(plan.monthly_price));
    setEditYearlyPrice(String(plan.yearly_price));
    setEditMaxUsers(String(plan.max_users));
    setEditMaxBranches(String(plan.max_branches));
    setEditIsActive(plan.is_active);
  };

  const slugifyPlanCode = (value: string, trimEdges = false) => {
    const cleaned = value
      .toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9_-]/g, '')
      .replace(/-{2,}/g, '-');
    return trimEdges ? cleaned.replace(/^[-_]+|[-_]+$/g, '') : cleaned;
  };

  const getApiErrMsg = (err: unknown, fallback: string) => {
    const msg = (err as { message?: string })?.message;
    return msg && msg.trim() ? msg : fallback;
  };

  const handleCreatePlan = async (e: FormEvent) => {
    e.preventDefault();
    const normalizedCode = slugifyPlanCode(planCode, true);
    if (!planName.trim() || !normalizedCode) {
      toast.error('Plan name and a valid plan code slug (a-z, 0-9, -, _) are required.');
      return;
    }
    if (plans.some((p) => p.plan_code.toLowerCase() === normalizedCode)) {
      toast.error(`Plan code "${normalizedCode}" already exists. Choose a different code.`);
      return;
    }
    try {
      const feature_toggles = Object.fromEntries(
        Object.entries(featureSelection).map(([key, enabled]) => [
          key,
          { is_enabled: enabled, usage_limit: null },
        ])
      );
      await createPlan({
        plan_name: planName.trim(),
        plan_code: normalizedCode,
        monthly_price: Number.parseFloat(monthlyPrice) || 0,
        yearly_price: Number.parseFloat(yearlyPrice) || 0,
        max_users: Number.parseInt(maxUsers, 10) || 1,
        max_branches: Number.parseInt(maxBranches, 10) || 1,
        is_active: true,
        feature_toggles,
      }).unwrap();
      toast.success(`Subscription plan "${planName.trim()}" created.`);
      setPlanName('');
      setPlanCode('');
      setPlanCodeTouched(false);
      setShowCreateForm(false);
    } catch (err) {
      toast.error(getApiErrMsg(err, 'Could not create subscription plan.'));
    }
  };

  const handleSaveEditPlan = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingPlanId) return;
    try {
      await updatePlan({
        id: editingPlanId,
        plan_name: editName.trim(),
        monthly_price: Number.parseFloat(editMonthlyPrice) || 0,
        yearly_price: Number.parseFloat(editYearlyPrice) || 0,
        max_users: Number.parseInt(editMaxUsers, 10) || 1,
        max_branches: Number.parseInt(editMaxBranches, 10) || 1,
        is_active: editIsActive,
      }).unwrap();
      toast.success('Subscription plan updated.');
      setEditingPlanId(null);
    } catch (err) {
      toast.error(getApiErrMsg(err, 'Failed to update subscription plan.'));
    }
  };

  const handleToggleFeature = async (planFeatureId: string, nextEnabled: boolean) => {
    try {
      await updatePlanFeature({
        id: planFeatureId,
        is_enabled: nextEnabled,
      }).unwrap();
      toast.success(`Feature ${nextEnabled ? 'unlocked' : 'locked'} for this plan.`);
    } catch (err) {
      toast.error(getApiErrMsg(err, 'Failed to update feature lock state.'));
    }
  };

  const handleSubscribe = async (plan: SubscriptionPlan) => {
    const payableAmount = Number(
      billingCycle === 'YEARLY' ? plan.yearly_price : plan.monthly_price
    );
    const planCodeToUse = plan.plan_code;

    if (payableAmount <= 0) {
      setProcessingPlanCode(planCodeToUse);
      try {
        const res = await subscribePlan({
          tenant: activeTenantId || undefined,
          plan_code: planCodeToUse,
          billing_cycle: billingCycle,
          payment_gateway: effectiveGateway || 'BANK_TRANSFER',
          pay_now: true,
        }).unwrap();
        toast.success(
          `Subscribed to ${res.subscription.plan_name || planCodeToUse} (${res.invoice.invoice_number}).`
        );
      } catch (err) {
        toast.error(getApiErrMsg(err, 'Subscription activation failed.'));
      } finally {
        setProcessingPlanCode(null);
      }
      return;
    }

    if (!effectiveGateway) {
      toast.error(
        'No active platform payment gateway is configured. Please ask the SaaS Owner to enable one in Payment Gateways.'
      );
      return;
    }

    setProcessingPlanCode(planCodeToUse);
    let pendingInvoiceNo = '';
    let pendingInvoiceId = '';
    try {
      const res = await subscribePlan({
        tenant: activeTenantId || undefined,
        plan_code: planCodeToUse,
        billing_cycle: billingCycle,
        payment_gateway: effectiveGateway,
        pay_now: false,
      }).unwrap();
      pendingInvoiceNo = res.invoice.invoice_number;
      pendingInvoiceId = res.invoice.id;

      const provider = mapSubscriptionGatewayToProvider(effectiveGateway);
      if (provider === 'manual') {
        toast.info(
          `Invoice ${pendingInvoiceNo} created (Pending). Complete bank transfer and wait for platform admin verification.`
        );
        return;
      }

      const checkout = await initiateCheckout({
        scope: 'platform',
        provider,
        target_type: 'invoice',
        target_id: pendingInvoiceId,
        frontend_origin: typeof window !== 'undefined' ? window.location.origin : undefined,
      }).unwrap();

      if (checkout.payment_url) {
        toast.success(`Redirecting to ${effectiveGateway} payment page...`);
        window.location.assign(checkout.payment_url);
        return;
      }
      toast.error(
        `Invoice ${pendingInvoiceNo} created (Pending), but gateway did not return a payment URL.`
      );
    } catch (err) {
      const baseMsg = getApiErrMsg(err, 'Could not start online payment checkout.');
      toast.error(
        pendingInvoiceNo
          ? `${baseMsg} Invoice ${pendingInvoiceNo} is saved as Pending in Billing.`
          : baseMsg
      );
    } finally {
      setProcessingPlanCode(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Badge variant={isSuperAdmin ? 'info' : 'success'}>
              {isSuperAdmin ? 'SaaS Plan Architect' : 'Pharmacy Plan & Entitlements'}
            </Badge>
            <span className="text-xs text-slate-500">
              {plans.length} active package tiers
            </span>
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">
            Subscription Plans &amp; Feature Matrix
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {isSuperAdmin
              ? 'Create monthly/yearly packages, configure user & branch caps, and lock/unlock module entitlements.'
              : 'Compare tier limits, active features, and upgrade or renew your pharmacy subscription.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Monthly / Yearly Toggle */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setBillingCycle('MONTHLY')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                billingCycle === 'MONTHLY'
                  ? 'bg-teal-600 text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle('YEARLY')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                billingCycle === 'YEARLY'
                  ? 'bg-teal-600 text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
              }`}
            >
              Yearly (Save ~17%)
            </button>
          </div>

          {!isSuperAdmin && (
            <PlatformGatewaySelect
              value={effectiveGateway}
              onChange={setGateway}
              activeGateways={activePlatformGateways}
              isLoading={gatewaysLoading}
            />
          )}

          {isSuperAdmin ? (
            <>
              <Link href="/subscribers">
                <Button variant="outline" size="sm">
                  <Users className="h-4 w-4" />
                  Subscribers
                </Button>
              </Link>
              <Button size="sm" onClick={() => setShowCreateForm((v) => !v)}>
                {showCreateForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                {showCreateForm ? 'Close Builder' : 'New Plan'}
              </Button>
            </>
          ) : (
            <Link href="/billing">
              <Button variant="outline" size="sm">
                <CreditCard className="h-4 w-4" />
                View Invoices
              </Button>
            </Link>
          )}
        </div>
      </div>

      {/* Pharmacy Owner Active Subscription Banner */}
      {!isSuperAdmin && currentTenantSub && (
        <Card className="border-teal-200 bg-teal-50/60 dark:border-teal-900/60 dark:bg-teal-950/30">
          <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-600 text-white">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-sm font-bold">
                    Current Plan: {currentTenantSub.plan_name || currentTenantSub.plan_code}
                  </p>
                  <Badge variant={currentTenantSub.status === 'ACTIVE' ? 'success' : 'warning'}>
                    {currentTenantSub.status}
                  </Badge>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {currentTenantSub.billing_cycle} cycle · Valid{' '}
                  {formatDate(currentTenantSub.start_date)} to{' '}
                  {formatDate(currentTenantSub.end_date)}
                </p>
              </div>
            </div>
            <Link href="/billing">
              <Button size="sm" variant="outline">
                Billing History
              </Button>
            </Link>
          </CardContent>
        </Card>
      )}

      {/* Super Admin: Create Plan Form */}
      {isSuperAdmin && showCreateForm && (
        <Card className="border-indigo-200 dark:border-indigo-900/60">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="h-4 w-4 text-indigo-600" />
              Create New Subscription Plan
            </CardTitle>
            <CardDescription>
              Define pricing, user/branch quotas, and default locked/unlocked modules.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreatePlan} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium">Plan Name</label>
                  <Input
                    value={planName}
                    onChange={(e) => {
                      const nextName = e.target.value;
                      setPlanName(nextName);
                      if (!planCodeTouched) {
                        setPlanCode(slugifyPlanCode(nextName, true));
                      }
                    }}
                    placeholder="e.g. Growth Chain"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Plan Code</label>
                  <Input
                    value={planCode}
                    onChange={(e) => {
                      setPlanCodeTouched(true);
                      setPlanCode(slugifyPlanCode(e.target.value));
                    }}
                    placeholder="e.g. growth_chain"
                    required
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Unique slug (a-z, 0-9, -, _).{' '}
                    {plans.length > 0 && (
                      <>
                        Already used:{' '}
                        <span className="font-mono">
                          {plans.map((p) => p.plan_code).join(', ')}
                        </span>
                      </>
                    )}
                  </p>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Monthly Price (BDT)</label>
                  <Input
                    type="number"
                    min="0"
                    value={monthlyPrice}
                    onChange={(e) => setMonthlyPrice(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Yearly Price (BDT)</label>
                  <Input
                    type="number"
                    min="0"
                    value={yearlyPrice}
                    onChange={(e) => setYearlyPrice(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Max Staff Users</label>
                  <Input
                    type="number"
                    min="1"
                    value={maxUsers}
                    onChange={(e) => setMaxUsers(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Max Branches</label>
                  <Input
                    type="number"
                    min="1"
                    value={maxBranches}
                    onChange={(e) => setMaxBranches(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Initial Module Entitlements
                </p>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  {SEED_FEATURES.map((feat) => {
                    const checked = Boolean(featureSelection[feat.feature_key]);
                    return (
                      <label
                        key={feat.feature_key}
                        className={`flex cursor-pointer items-center justify-between rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                          checked
                            ? 'border-teal-500 bg-teal-50/70 text-teal-900 dark:bg-teal-950/30 dark:text-teal-200'
                            : 'border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-900'
                        }`}
                      >
                        <span className="truncate">{feat.feature_name}</span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setFeatureSelection((prev) => ({
                              ...prev,
                              [feat.feature_key]: e.target.checked,
                            }))
                          }
                          className="h-4 w-4 accent-teal-600"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setShowCreateForm(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={creatingPlan}>
                  {creatingPlan ? 'Creating...' : 'Create Plan'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Super Admin: Inline Edit Plan Card */}
      {isSuperAdmin && editingPlanId && (
        <Card className="border-amber-200 bg-amber-50/40 dark:border-amber-900/50 dark:bg-amber-950/20">
          <CardHeader>
            <CardTitle className="flex items-center justify-between text-base">
              <span>Edit Plan Pricing &amp; Limits</span>
              <Button variant="ghost" size="icon" onClick={() => setEditingPlanId(null)}>
                <X className="h-4 w-4" />
              </Button>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveEditPlan} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <div>
                <label className="mb-1 block text-xs font-medium">Plan Name</label>
                <Input value={editName} onChange={(e) => setEditName(e.target.value)} required />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Monthly (BDT)</label>
                <Input
                  type="number"
                  min="0"
                  value={editMonthlyPrice}
                  onChange={(e) => setEditMonthlyPrice(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Yearly (BDT)</label>
                <Input
                  type="number"
                  min="0"
                  value={editYearlyPrice}
                  onChange={(e) => setEditYearlyPrice(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Max Users</label>
                <Input
                  type="number"
                  min="1"
                  value={editMaxUsers}
                  onChange={(e) => setEditMaxUsers(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Max Branches</label>
                <Input
                  type="number"
                  min="1"
                  value={editMaxBranches}
                  onChange={(e) => setEditMaxBranches(e.target.value)}
                  required
                />
              </div>
              <div className="flex items-end gap-2">
                <label className="flex items-center gap-1.5 pb-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={editIsActive}
                    onChange={(e) => setEditIsActive(e.target.checked)}
                    className="h-4 w-4 accent-teal-600"
                  />
                  Active
                </label>
                <Button type="submit" size="sm" disabled={updatingPlan} className="ml-auto">
                  {updatingPlan ? 'Saving...' : 'Save'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Plan Cards Grid */}
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {plansLoading ? (
          <Card>
            <CardContent className="p-6 text-sm text-slate-500">
              Loading subscription plans...
            </CardContent>
          </Card>
        ) : (
          plans.map((plan) => {
            const price =
              billingCycle === 'YEARLY' ? plan.yearly_price : plan.monthly_price;
            const isCurrent = currentTenantSub?.plan_code === plan.plan_code;
            const isRequestedPlan =
              Boolean(requestedPlanCode) && plan.plan_code.toLowerCase() === requestedPlanCode;
            const features = plan.plan_features ?? [];
            return (
              <Card
                key={plan.id}
                className={`flex flex-col justify-between ${
                  isCurrent
                    ? 'border-teal-500 ring-1 ring-teal-500/40'
                    : isRequestedPlan
                      ? 'border-purple-500 ring-2 ring-purple-500/40'
                      : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div>
                  <CardHeader>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <CardTitle className="flex items-center gap-2 text-lg">
                          <Layers className="h-4 w-4 text-teal-600" />
                          {plan.plan_name}
                        </CardTitle>
                        <CardDescription className="font-mono text-xs">
                          {plan.plan_code}
                        </CardDescription>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {isRequestedPlan && !isCurrent && (
                          <Badge variant="info">Selected Plan</Badge>
                        )}
                        {isCurrent && <Badge variant="success">Current</Badge>}
                        {!plan.is_active && <Badge variant="warning">Inactive</Badge>}
                        {isSuperAdmin && (
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => startEditingPlan(plan)}
                            title="Edit plan pricing & quotas"
                          >
                            <Edit3 className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </div>
                  </CardHeader>

                  <CardContent className="space-y-4">
                    <div>
                      <p className="text-3xl font-bold tracking-tight">
                        {formatCurrency(price)}
                        <span className="text-xs font-normal text-slate-500">
                          /{billingCycle === 'YEARLY' ? 'year' : 'month'}
                        </span>
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2 text-xs text-slate-600 dark:text-slate-300">
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 dark:bg-slate-800">
                          Up to <strong>{plan.max_users}</strong> users
                        </span>
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 dark:bg-slate-800">
                          Up to <strong>{plan.max_branches}</strong> branches
                        </span>
                      </div>
                    </div>

                    <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Module Entitlements
                      </p>
                      {features.length === 0 ? (
                        <p className="text-xs text-slate-500">No feature toggles linked yet.</p>
                      ) : (
                        features.map((pf) => (
                          <div
                            key={pf.id}
                            className="flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="flex items-center gap-2 truncate">
                              {pf.is_enabled ? (
                                <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                              ) : (
                                <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                              )}
                              <span
                                className={
                                  pf.is_enabled
                                    ? 'font-medium text-slate-800 dark:text-slate-100'
                                    : 'text-slate-400 line-through'
                                }
                              >
                                {pf.feature_name}
                              </span>
                            </div>

                            {isSuperAdmin && (
                              <button
                                type="button"
                                onClick={() => handleToggleFeature(pf.id, !pf.is_enabled)}
                                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                                  pf.is_enabled
                                    ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300'
                                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                                }`}
                              >
                                {pf.is_enabled ? (
                                  <>
                                    <Unlock className="h-3 w-3" /> Unlocked
                                  </>
                                ) : (
                                  <>
                                    <Lock className="h-3 w-3" /> Locked
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </CardContent>
                </div>

                {!isSuperAdmin && (
                  <CardContent className="pt-0">
                    <Button
                      className="w-full"
                      variant={isCurrent ? 'outline' : 'default'}
                      disabled={subscribing || initiatingCheckout || Boolean(processingPlanCode)}
                      onClick={() => handleSubscribe(plan)}
                    >
                      {processingPlanCode === plan.plan_code
                        ? 'Redirecting to Payment...'
                        : Number(price) <= 0
                          ? isCurrent
                            ? 'Renew Free Plan'
                            : `Start ${plan.plan_name}`
                          : isCurrent
                            ? 'Pay & Renew Plan'
                            : `Pay & Switch to ${plan.plan_name}`}
                    </Button>
                  </CardContent>
                )}
              </Card>
            );
          })
        )}
      </div>
    </div>
  );
}

export default function SubscriptionsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[50vh] items-center justify-center text-sm text-slate-500">
          Loading subscription plans...
        </div>
      }
    >
      <SubscriptionsContent />
    </Suspense>
  );
}
