'use client';

import { BarChart3, CheckCircle2, Clock, Wallet } from 'lucide-react';
import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { AceternityObsidianBanner, AceternitySpotlightCard } from '@/components/ui/aceternity';
import { Badge } from '@/components/ui/badge';
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatCurrency, formatDate } from '@/lib/utils';
import { useAppSelector } from '@/store';
import { useGetAppointmentsQuery } from '@/store/api/pharmacyApi';
import type { TelemedicineAppointment } from '@/types/schema';

export default function DoctorEarningsPage() {
  const { activeTenantId } = useAppSelector((state) => state.workspace);
  const { data: appointments = [], isLoading } = useGetAppointmentsQuery(activeTenantId);

  const earnedAppts = appointments.filter(
    (a) => a.booking_status === 'CONFIRMED' || a.booking_status === 'COMPLETED'
  );
  const pendingAppts = appointments.filter(
    (a) => a.booking_status === 'PENDING' || a.booking_status === 'SCHEDULED'
  );

  const totalEarned = earnedAppts.reduce((s, a) => s + Number(a.consultation_fee || 0), 0);
  const pendingFees = pendingAppts.reduce((s, a) => s + Number(a.consultation_fee || 0), 0);
  const avgFee = earnedAppts.length > 0 ? totalEarned / earnedAppts.length : 0;
  const completionRate =
    appointments.length > 0
      ? Math.round(
          (appointments.filter((a) => a.booking_status === 'COMPLETED').length /
            appointments.length) *
            100
        )
      : 0;

  const modeRevenueData = useMemo(() => {
    const modes: TelemedicineAppointment['consultation_mode'][] = [
      'VIDEO',
      'AUDIO',
      'CHAT',
      'IN_PERSON',
    ];
    return modes.map((mode) => {
      const items = earnedAppts.filter((a) => a.consultation_mode === mode);
      const revenue = items.reduce((sum, a) => sum + Number(a.consultation_fee || 0), 0);
      return {
        mode: mode === 'IN_PERSON' ? 'IN PERSON' : mode,
        revenue,
        count: items.length,
      };
    });
  }, [earnedAppts]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-36 animate-pulse rounded-3xl bg-slate-200/70 dark:bg-slate-800/60" />
        <div className="h-64 animate-pulse rounded-2xl bg-slate-200/60 dark:bg-slate-800/50" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <AceternityObsidianBanner tone="indigo">
        <div className="flex flex-col justify-between gap-5 xl:flex-row xl:items-center">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-indigo-200 backdrop-blur-md">
              <Wallet className="h-3.5 w-3.5 text-emerald-300" />
              Practice Financial Overview
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
              Consultation Earnings &amp; Analytics
            </h1>
            <p className="max-w-2xl text-sm text-slate-300">
              Track confirmed &amp; completed telemedicine consultation fees, pending bookings, and channel-wise analytics.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 rounded-2xl border border-white/15 bg-white/[0.07] px-4 py-3 text-xs tabular-nums backdrop-blur-xl sm:grid-cols-4">
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Total Earned</p>
              <p className="font-display mt-0.5 text-sm font-bold text-emerald-300">
                {formatCurrency(totalEarned)}
              </p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Pending Fees</p>
              <p className="font-display mt-0.5 text-sm font-bold text-amber-300">
                {formatCurrency(pendingFees)}
              </p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Avg Fee</p>
              <p className="font-display mt-0.5 text-sm font-bold text-white">
                {formatCurrency(avgFee)}
              </p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Completion</p>
              <p className="font-display mt-0.5 text-sm font-bold text-indigo-200">
                {completionRate}%
              </p>
            </div>
          </div>
        </div>
      </AceternityObsidianBanner>

      <div className="grid items-start gap-6 lg:grid-cols-12">
        <AceternitySpotlightCard className="lg:col-span-7">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <BarChart3 className="h-4 w-4 text-purple-600 dark:text-purple-400" />
              Revenue by Consultation Mode
            </CardTitle>
            <CardDescription>
              Earned consultation fees across Video, Audio, Chat, and In-Person visits
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={modeRevenueData}
                  margin={{ top: 10, right: 16, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="mode"
                    tick={{ fill: '#64748b', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: '#64748b', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    formatter={(val) => formatCurrency(Number(val ?? 0))}
                    contentStyle={{
                      borderRadius: '12px',
                      border: '1px solid #e2e8f0',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="revenue" name="Earned Fee" radius={[8, 8, 0, 0]} maxBarSize={52}>
                    {modeRevenueData.map((_, idx) => (
                      <Cell
                        key={idx}
                        fill={['#7c3aed', '#0ea5e9', '#10b981', '#f59e0b'][idx % 4]}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </AceternitySpotlightCard>

        <AceternitySpotlightCard className="lg:col-span-5">
          <CardHeader>
            <CardTitle className="text-base">Fee Pipeline Summary</CardTitle>
            <CardDescription>Confirmed &amp; pending revenue status</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 dark:border-emerald-900/60 dark:bg-emerald-950/30">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <p className="font-semibold text-emerald-950 dark:text-emerald-100">
                    Confirmed &amp; Completed Fees
                  </p>
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                    {earnedAppts.length} consultation(s)
                  </p>
                </div>
              </div>
              <span className="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-300">
                {formatCurrency(totalEarned)}
              </span>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 dark:border-amber-900/60 dark:bg-amber-950/30">
              <div className="flex items-center gap-2.5">
                <Clock className="h-5 w-5 text-amber-600 dark:text-amber-400" />
                <div>
                  <p className="font-semibold text-amber-950 dark:text-amber-100">
                    Awaiting Doctor Confirmation
                  </p>
                  <p className="text-[11px] text-amber-700 dark:text-amber-300">
                    {pendingAppts.length} pending booking(s)
                  </p>
                </div>
              </div>
              <span className="font-mono text-sm font-bold text-amber-700 dark:text-amber-300">
                {formatCurrency(pendingFees)}
              </span>
            </div>
          </CardContent>
        </AceternitySpotlightCard>
      </div>

      {/* Consultation Fee Ledger */}
      <AceternitySpotlightCard>
        <CardHeader className="border-b border-slate-100 pb-3.5 dark:border-slate-800">
          <CardTitle className="text-base">
            Consultation Fee Ledger ({appointments.length})
          </CardTitle>
          <CardDescription>Complete history of consultation sessions and fees</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2.5 pt-4 text-xs">
          {appointments.map((appt) => {
            const isEarned =
              appt.booking_status === 'CONFIRMED' || appt.booking_status === 'COMPLETED';
            return (
              <div
                key={appt.id}
                className="flex flex-col justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/60 p-3.5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-800/30"
              >
                <div>
                  <p className="font-display text-sm font-bold text-slate-900 dark:text-white">
                    {appt.patient_name}
                  </p>
                  <p className="text-slate-500 dark:text-slate-400">
                    {formatDate(appt.scheduled_at, 'dd MMM yyyy, hh:mm a')} ·{' '}
                    {appt.consultation_mode} ({appt.duration_minutes}m)
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <Badge
                    variant={
                      isEarned
                        ? 'success'
                        : appt.booking_status === 'CANCELLED'
                          ? 'danger'
                          : 'warning'
                    }
                  >
                    {appt.booking_status}
                  </Badge>
                  <span className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                    {formatCurrency(appt.consultation_fee)}
                  </span>
                </div>
              </div>
            );
          })}
        </CardContent>
      </AceternitySpotlightCard>
    </div>
  );
}
