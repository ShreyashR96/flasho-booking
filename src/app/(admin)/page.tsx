'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import {
  Plus,
  ArrowRight,
  Clock,
  AlertTriangle,
  CalendarCheck,
  Users,
  IndianRupee,
  Wallet,
  ReceiptIndianRupee,
  Download,
} from 'lucide-react';
import { PageHeader, ErrorBanner } from '@/components/StateBlocks';
import { OrderStatusBadge } from '@/components/StatusBadge';
import { formatINR } from '@/lib/money';
import { formatDateIST, formatDateTimeIST, formatTimeIST, addDaysYYYYMMDD } from '@/lib/time';
import { getCached, fastFetchJson } from '@/lib/fast-fetch';
import type { OrderStatus } from '@/lib/types';

interface DashboardData {
  today: string;
  stats: {
    todayJobsCount: number;
    unassignedCount: number;
    activeOrdersCount: number;
    completedOrdersCount: number;
    availableWorkersCount: number;
    totalActiveWorkersCount: number;
    totalCollectionsPaise: number;
    todayCollectionsPaise: number;
    earnedCommissionPaise: number;
    customerDuesPaise: number;
    unpaidWorkerSettlementsPaise: number;
  };
  todayJobs: Array<{
    id: string;
    order_number: string;
    status: OrderStatus;
    scheduled_start: string | null;
    service_name_snapshot: string;
    final_total_paise: number;
    customer: { name: string; phone: string } | null;
    worker: { name: string } | null;
  }>;
  unassignedOrders: Array<{
    id: string;
    order_number: string;
    status: OrderStatus;
    service_name_snapshot: string;
    scheduled_start: string | null;
    customer: { name: string; phone: string } | null;
  }>;
  recentActivity: Array<{
    id: string;
    entity_type: string;
    entity_id: string;
    action: string;
    summary: string;
    created_at: string;
  }>;
}

export default function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(() =>
    getCached<DashboardData>('/api/dashboard')
  );
  const [loading, setLoading] = useState(() => !getCached<DashboardData>('/api/dashboard'));
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (force = false) => {
    if (!getCached<DashboardData>('/api/dashboard')) setLoading(true);
    setError(null);
    try {
      const json = await fastFetchJson<DashboardData>('/api/dashboard', { force });
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(false);
  }, [load]);

  const exportUrl = data
    ? `/api/reports?from=${addDaysYYYYMMDD(data.today, -30)}&to=${data.today}&format=csv`
    : '/api/reports?format=csv';

  return (
    <div>
      <PageHeader
        title="Dashboard"
        description={
          data
            ? `Operations overview · ${formatDateIST(data.today)} (IST)`
            : 'Operations overview (IST)'
        }
        actions={
          <>
            <a
              href={exportUrl}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <Download className="h-4 w-4 text-slate-500" />
              Export CSV
            </a>
            <Link
              href="/orders/new"
              className="inline-flex items-center gap-1.5 rounded-lg bg-flasho-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-flasho-700 transition-colors"
            >
              <Plus className="h-4 w-4" strokeWidth={2.3} />
              New Order
            </Link>
          </>
        }
      />

      {error && <ErrorBanner message={error} onRetry={load} />}

      {loading && !data && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
                <div className="skeleton h-3.5 w-24 rounded" />
                <div className="skeleton h-7 w-16 rounded" />
                <div className="skeleton h-3 w-28 rounded" />
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-5 space-y-3">
              <div className="skeleton h-4 w-40 rounded" />
              <div className="skeleton h-10 w-full rounded-lg" />
              <div className="skeleton h-10 w-full rounded-lg" />
              <div className="skeleton h-10 w-full rounded-lg" />
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
              <div className="skeleton h-4 w-28 rounded" />
              <div className="skeleton h-8 w-full rounded" />
              <div className="skeleton h-8 w-full rounded" />
            </div>
          </div>
        </div>
      )}

      {data && (
        <div className="space-y-5">
          {/* Primary KPI Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <Link
              href={`/orders?date=${data.today}`}
              className="group rounded-xl border border-slate-200/90 bg-white p-4 hover:border-flasho-300 transition-colors"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">Today&apos;s Jobs</span>
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-flasho-50 text-flasho-600">
                  <CalendarCheck className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-2 text-2xl font-semibold text-[#1a1a2e] tabular-nums">
                {data.stats.todayJobsCount}
              </div>
              <div className="mt-0.5 text-xs text-slate-500">
                {data.stats.activeOrdersCount} active overall
              </div>
            </Link>

            <Link
              href="/orders?worker_id=unassigned"
              className={`group rounded-xl border bg-white p-4 transition-colors ${
                data.stats.unassignedCount > 0
                  ? 'border-amber-200 hover:border-amber-300'
                  : 'border-slate-200/90 hover:border-flasho-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">Unassigned Orders</span>
                <span
                  className={`inline-flex h-7 w-7 items-center justify-center rounded-lg ${
                    data.stats.unassignedCount > 0
                      ? 'bg-amber-50 text-amber-600'
                      : 'bg-slate-100 text-slate-400'
                  }`}
                >
                  <AlertTriangle className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-2 text-2xl font-semibold text-[#1a1a2e] tabular-nums">
                {data.stats.unassignedCount}
              </div>
              <div className="mt-0.5 text-xs text-slate-500">
                {data.stats.unassignedCount > 0 ? 'Needs worker assignment' : 'All caught up'}
              </div>
            </Link>

            <Link
              href="/workers"
              className="group rounded-xl border border-slate-200/90 bg-white p-4 hover:border-flasho-300 transition-colors"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">Available Workers</span>
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                  <Users className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-2 text-2xl font-semibold text-[#1a1a2e] tabular-nums">
                {data.stats.availableWorkersCount}
                <span className="text-sm font-normal text-slate-400">
                  {' '}
                  / {data.stats.totalActiveWorkersCount}
                </span>
              </div>
              <div className="mt-0.5 text-xs text-slate-500">Active &amp; free right now</div>
            </Link>

            <Link
              href="/billing"
              className="group rounded-xl border border-slate-200/90 bg-white p-4 hover:border-flasho-300 transition-colors"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">Collections</span>
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-flasho-50 text-flasho-600">
                  <IndianRupee className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-2 text-2xl font-semibold text-[#1a1a2e] tabular-nums">
                {formatINR(data.stats.totalCollectionsPaise)}
              </div>
              <div className="mt-0.5 text-xs text-flasho-700 font-medium tabular-nums">
                Today: {formatINR(data.stats.todayCollectionsPaise)}
              </div>
            </Link>
          </div>

          {/* Financial Health Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <Link
              href="/reports"
              className="rounded-xl border border-slate-200/90 bg-white px-4 py-3.5 flex items-center justify-between hover:border-flasho-300 transition-colors"
            >
              <div>
                <div className="text-xs font-medium text-slate-500">Earned Commission</div>
                <div className="mt-0.5 text-lg font-semibold text-flasho-700 tabular-nums">
                  {formatINR(data.stats.earnedCommissionPaise)}
                </div>
              </div>
              <ArrowRight className="h-4 w-4 text-slate-400" />
            </Link>

            <Link
              href="/billing"
              className="rounded-xl border border-slate-200/90 bg-white px-4 py-3.5 flex items-center justify-between hover:border-amber-300 transition-colors"
            >
              <div>
                <div className="text-xs font-medium text-slate-500">Customer Dues</div>
                <div className="mt-0.5 text-lg font-semibold text-amber-700 tabular-nums">
                  {formatINR(data.stats.customerDuesPaise)}
                </div>
              </div>
              <ReceiptIndianRupee className="h-4 w-4 text-amber-500" />
            </Link>

            <Link
              href="/settlements"
              className="rounded-xl border border-slate-200/90 bg-white px-4 py-3.5 flex items-center justify-between hover:border-rose-300 transition-colors"
            >
              <div>
                <div className="text-xs font-medium text-slate-500">Unpaid Worker Settlements</div>
                <div className="mt-0.5 text-lg font-semibold text-rose-700 tabular-nums">
                  {formatINR(data.stats.unpaidWorkerSettlementsPaise)}
                </div>
              </div>
              <Wallet className="h-4 w-4 text-rose-500" />
            </Link>
          </div>

          {/* Schedule + Activity Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 space-y-5">
              {/* Today's jobs */}
              <div className="rounded-xl border border-slate-200/90 bg-white overflow-hidden">
                <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                  <h2 className="text-sm font-semibold text-[#1a1a2e]">Today&apos;s Scheduled Jobs</h2>
                  <Link
                    href="/orders"
                    className="text-xs font-medium text-flasho-700 hover:underline"
                  >
                    View all orders
                  </Link>
                </div>
                {data.todayJobs.length === 0 ? (
                  <div className="px-4 py-10 text-center">
                    <p className="text-sm font-medium text-slate-700">No jobs scheduled for today</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Create a new order or check the unassigned queue.
                    </p>
                    <Link
                      href="/orders/new"
                      className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-flasho-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-flasho-700"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      New Order
                    </Link>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50/80 text-xs font-medium text-slate-500">
                        <tr>
                          <th className="px-4 py-2.5 text-left">Time</th>
                          <th className="px-4 py-2.5 text-left">Order / Service</th>
                          <th className="px-4 py-2.5 text-left">Worker</th>
                          <th className="px-4 py-2.5 text-right">Amount</th>
                          <th className="px-4 py-2.5 text-left">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.todayJobs.map((job) => (
                          <tr key={job.id} className="hover:bg-flasho-50/35 transition-colors">
                            <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap tabular-nums">
                              {formatTimeIST(job.scheduled_start)}
                            </td>
                            <td className="px-4 py-2.5">
                              <Link
                                href={`/orders/${job.id}`}
                                className="font-medium text-[#1a1a2e] hover:text-flasho-700"
                              >
                                {job.service_name_snapshot}
                              </Link>
                              <div className="text-xs text-slate-500">
                                {job.order_number} · {job.customer?.name ?? 'Customer'}
                              </div>
                            </td>
                            <td className="px-4 py-2.5 text-slate-600">
                              {job.worker?.name ?? (
                                <span className="text-amber-700 font-medium text-xs">Unassigned</span>
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums font-medium text-[#1a1a2e]">
                              {formatINR(job.final_total_paise)}
                            </td>
                            <td className="px-4 py-2.5">
                              <OrderStatusBadge status={job.status} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Unassigned Queue */}
              {data.unassignedOrders.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-white overflow-hidden">
                  <div className="flex items-center justify-between border-b border-amber-100 bg-amber-50/70 px-4 py-2.5">
                    <h2 className="text-sm font-semibold text-amber-900">Needs Worker Assignment</h2>
                    <Link
                      href="/orders?worker_id=unassigned"
                      className="text-xs font-medium text-amber-800 hover:underline"
                    >
                      Open queue
                    </Link>
                  </div>
                  <ul className="divide-y divide-slate-100">
                    {data.unassignedOrders.map((ord) => (
                      <li key={ord.id} className="flex items-center justify-between px-4 py-3 text-sm">
                        <div>
                          <Link
                            href={`/orders/${ord.id}`}
                            className="font-medium text-[#1a1a2e] hover:text-flasho-700"
                          >
                            {ord.order_number} · {ord.service_name_snapshot}
                          </Link>
                          <div className="text-xs text-slate-500">
                            {ord.customer?.name ?? 'Customer'} ·{' '}
                            {ord.scheduled_start
                              ? formatDateTimeIST(ord.scheduled_start)
                              : 'Unscheduled'}
                          </div>
                        </div>
                        <Link
                          href={`/orders/${ord.id}`}
                          className="shrink-0 rounded-lg border border-flasho-200 bg-flasho-50 px-3 py-1 text-xs font-medium text-flasho-700 hover:bg-flasho-100 transition-colors"
                        >
                          Assign
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {/* Recent activity */}
            <div className="rounded-xl border border-slate-200/90 bg-white overflow-hidden h-fit">
              <div className="border-b border-slate-100 px-4 py-3">
                <h2 className="text-sm font-semibold text-[#1a1a2e]">Recent Activity</h2>
              </div>
              {data.recentActivity.length === 0 ? (
                <div className="px-4 py-8 text-center text-sm text-slate-500">No activity yet.</div>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {data.recentActivity.map((act) => (
                    <li key={act.id} className="px-4 py-2.5 text-sm">
                      <p className="text-slate-800 leading-snug">{act.summary}</p>
                      <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-400">
                        <Clock className="h-3 w-3" />
                        {formatDateTimeIST(act.created_at)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
