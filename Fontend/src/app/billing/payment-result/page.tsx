'use client';

import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { apiClient } from '@/lib/api';
import { useAppDispatch } from '@/store';
import { pharmacyApi, useVerifyGatewayPaymentMutation } from '@/store/api/pharmacyApi';
import { updateAuthSession, type AuthSessionPayload } from '@/store/slices/authSlice';

type ResultState = 'verifying' | 'paid' | 'pending' | 'cancelled' | 'failed';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function PaymentResultContent() {
  const params = useSearchParams();
  const dispatch = useAppDispatch();
  const provider = params.get('provider') || 'gateway';
  const rawStatus = (params.get('status') || '').toLowerCase();
  const queryMessage = params.get('message') || '';
  const scope = params.get('scope') === 'store' ? 'store' : 'platform';
  const rawOrderId = params.get('order_id') || '';
  const orderUuid = UUID_RE.test(rawOrderId) ? rawOrderId : '';
  const appointmentId = params.get('appointment_id') || '';
  const invoiceId = params.get('invoice_id') || params.get('saas_invoice_id') || '';
  const targetType =
    params.get('target_type') ||
    (appointmentId ? 'appointment' : orderUuid ? 'order' : scope === 'store' ? 'order' : 'invoice');
  const targetId = invoiceId || orderUuid || appointmentId;
  const txId = params.get('tx_id') || '';
  const sessionId =
    params.get('session_id') ||
    params.get('sp_order_id') ||
    (!orderUuid && rawOrderId ? rawOrderId : '') ||
    '';
  const valId = params.get('val_id') || '';
  const paymentID = params.get('paymentID') || '';

  const [verifyPayment, { isLoading: verifyingNow }] = useVerifyGatewayPaymentMutation();
  const triggeredRef = useRef(false);

  const initialState: ResultState =
    rawStatus === 'paid'
      ? 'paid'
      : rawStatus === 'cancelled' || rawStatus === 'cancel'
        ? 'cancelled'
        : rawStatus === 'failed' || rawStatus === 'fail'
          ? 'failed'
          : targetId || txId || sessionId
            ? 'verifying'
            : 'pending';

  const [resultState, setResultState] = useState<ResultState>(initialState);
  const [message, setMessage] = useState<string>(
    queryMessage ||
      (rawStatus === 'paid'
        ? 'Your payment has been confirmed and settled.'
        : rawStatus === 'cancelled' || rawStatus === 'cancel'
          ? 'Payment checkout was cancelled before completion.'
          : rawStatus === 'failed' || rawStatus === 'fail'
            ? 'The payment provider reported a failed transaction.'
            : 'Confirming transaction status with the payment gateway...')
  );
  const [gatewayRef, setGatewayRef] = useState<string>(txId || sessionId);
  const [resolvedTargetId, setResolvedTargetId] = useState<string>(targetId);

  useEffect(() => {
    if (resultState !== 'paid') return;
    dispatch(
      pharmacyApi.util.invalidateTags([
        'SubscriptionInvoice',
        'TenantSubscription',
        'SuperAdminOverview',
        'DashboardSummary',
        'SalesOrder',
        'Appointment',
        'PatientPortal',
      ])
    );
    apiClient
      .get<AuthSessionPayload>('/auth/me/')
      .then((res) => {
        if (res.data) {
          dispatch(
            updateAuthSession({
              user: res.data.user,
              tenant: res.data.tenant,
              branch: res.data.branch,
              permissions: res.data.permissions,
              plan_features: res.data.plan_features,
            })
          );
        }
      })
      .catch(() => {
        // Ignore if session refresh fails in demo/public context
      });
  }, [resultState, dispatch]);

  const runVerification = useCallback(
    (showSpinner = true) => {
      if (showSpinner) {
        setResultState('verifying');
        setMessage('Confirming transaction status with the payment gateway...');
      }
      verifyPayment({
      scope,
      provider,
      target_type: targetType,
      target_id: resolvedTargetId || targetId,
      tx_id: txId,
      session_id: sessionId,
      val_id: valId,
      paymentID,
    })
      .unwrap()
      .then((res) => {
        if (res.target_id) {
          setResolvedTargetId(res.target_id);
        }
        if (res.paid) {
          setResultState('paid');
          setMessage(res.message || 'Payment verified and settled successfully.');
          setGatewayRef(res.gateway_ref || txId || sessionId);
          if (res.plan_features) {
            dispatch(updateAuthSession({ plan_features: res.plan_features }));
          }
        } else if (res.status === 'pending') {
          setResultState('pending');
          setMessage(res.message || 'Payment is still pending confirmation.');
        } else {
          setResultState('failed');
          setMessage(res.message || 'Payment could not be verified.');
        }
      })
      .catch((err) => {
        setResultState('failed');
        setMessage(
          err && typeof err === 'object' && 'message' in err
            ? String((err as { message: string }).message)
            : 'Failed to verify payment status with server.'
        );
      });
  }, [
    verifyPayment,
    scope,
    provider,
    targetType,
    resolvedTargetId,
    targetId,
    txId,
    sessionId,
    valId,
    paymentID,
    dispatch,
  ]);

  useEffect(() => {
    if (triggeredRef.current) return;
    if (resultState !== 'verifying') return;
    triggeredRef.current = true;
    runVerification(false);
  }, [resultState, runVerification]);

  const resolvedOrderForLink = resolvedTargetId || targetId;
  const primaryBackHref =
    scope === 'store'
      ? targetType === 'appointment'
        ? '/patient-portal/doctors'
        : `/patient-portal/my-orders${
            resolvedOrderForLink ? `?order=${encodeURIComponent(resolvedOrderForLink)}` : ''
          }`
      : '/billing';

  const secondaryBackHref = scope === 'store' ? '/patient-portal/prescriptions' : '/subscriptions';
  const canRetryVerify =
    (resultState === 'pending' || resultState === 'failed') &&
    Boolean(resolvedTargetId || targetId || txId || sessionId);

  return (
    <div className="mx-auto flex min-h-[65vh] max-w-lg items-center justify-center px-4 py-10">
      <Card className="w-full border-slate-200 shadow-sm dark:border-slate-800">
        <CardHeader className="items-center text-center">
          <div className="mb-2 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 dark:bg-slate-800">
            {resultState === 'verifying' && <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />}
            {resultState === 'paid' && <CheckCircle2 className="h-8 w-8 text-emerald-600" />}
            {resultState === 'pending' && <Clock className="h-8 w-8 text-amber-500" />}
            {resultState === 'cancelled' && <AlertTriangle className="h-8 w-8 text-amber-600" />}
            {resultState === 'failed' && <XCircle className="h-8 w-8 text-rose-600" />}
          </div>
          <CardTitle className="text-xl capitalize">
            {resultState === 'verifying'
              ? 'Verifying Payment...'
              : resultState === 'paid'
                ? 'Payment Successful'
                : resultState === 'pending'
                  ? 'Payment Pending'
                  : resultState === 'cancelled'
                    ? 'Payment Cancelled'
                    : 'Payment Failed'}
          </CardTitle>
          <CardDescription className="text-xs uppercase tracking-wider">
            Gateway: {provider.toUpperCase()} • {scope === 'store' ? 'Pharmacy Checkout' : 'SaaS Billing'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-center">
          <p className="text-sm text-slate-600 dark:text-slate-300">{message}</p>

          {(gatewayRef || resolvedTargetId) && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-left text-xs dark:border-slate-800 dark:bg-slate-900/60">
              {gatewayRef && (
                <div className="flex justify-between gap-2 py-0.5">
                  <span className="text-slate-500">Transaction Ref</span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-white">{gatewayRef}</span>
                </div>
              )}
              {resolvedTargetId && (
                <div className="flex justify-between gap-2 py-0.5">
                  <span className="text-slate-500 capitalize">{targetType} ID</span>
                  <span className="font-mono text-slate-700 dark:text-slate-300">{resolvedTargetId}</span>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
            {canRetryVerify && (
              <Button
                size="sm"
                variant="secondary"
                disabled={verifyingNow}
                onClick={() => runVerification(true)}
              >
                <RefreshCw className={`h-4 w-4 ${verifyingNow ? 'animate-spin' : ''}`} />
                Verify Payment Again
              </Button>
            )}
            <Link href={primaryBackHref}>
              <Button size="sm">
                <ArrowLeft className="h-4 w-4" />
                {scope === 'store' ? 'Back to Patient Portal' : 'Back to Billing'}
              </Button>
            </Link>
            <Link href={secondaryBackHref}>
              <Button variant="outline" size="sm">
                {scope === 'store' ? 'My Prescriptions' : 'Subscription Plans'}
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default function PaymentResultPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[50vh] items-center justify-center text-sm text-slate-500">
          Loading payment status...
        </div>
      }
    >
      <PaymentResultContent />
    </Suspense>
  );
}
