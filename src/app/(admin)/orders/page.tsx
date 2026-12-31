'use client';

import { useEffect, useState, useCallback, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Plus, Search } from 'lucide-react';
import { PageHeader, LoadingState, ErrorBanner, EmptyState } from '@/components/StateBlocks';
import { OrderStatusBadge, PaymentStatusBadge } from '@/components/StatusBadge';
import { formatINR } from '@/lib/money';
import { formatDateTimeIST } from '@/lib/time';
import { getCached, fastFetchJson } from '@/lib/fast-fetch';
import { ORDER_SOURCE_LABELS, type Order, type ServiceItem, type Worker } from '@/lib/types';

function OrdersListContent() {
  const searchParams = useSearchParams();
  const cachedOrders = getCached<{ orders: Order[] }>('/api/orders');
  const [orders, setOrders] = useState<Order[]>(cachedOrders?.orders ?? []);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [loading, setLoading] = useState(!cachedOrders);
  const [error, setError] = useState<string | null>(null);

  const [q, setQ] = useState('');
  const [status, setStatus] = useState(searchParams.get('status') ?? 'all');
  const [workerId, setWorkerId] = useState(searchParams.get('worker_id') ?? 'all');
  const [serviceId, setServiceId] = useState('all');
  const [date, setDate] = useState(searchParams.get('date') ?? '');

  useEffect(() => {
    Promise.all([
      fastFetchJson<{ workers: Worker[] }>('/api/workers?include_archived=true'),
      fastFetchJson<{ services: ServiceItem[] }>('/api/services?include_archived=true'),
    ])
      .then(([wJson, sJson]) => {
        if (wJson.workers) setWorkers(wJson.workers);
        if (sJson.services) setServices(sJson.services);
      })
      .catch(() => {});
  }, []);

  const load = useCallback(async (force = false) => {
    const params = new URLSearchParams();
    if (status !== 'all') params.set('status', status);
    if (workerId !== 'all') params.set('worker_id', workerId);
    if (serviceId !== 'all') params.set('service_id', serviceId);
    if (date) params.set('date', date);
    if (q.trim()) params.set('q', q.trim());

    const url = `/api/orders${params.toString() ? `?${params.toString()}` : ''}`;
    if (!getCached(url)) setLoading(true);
    setError(null);

    try {
      const json = await fastFetchJson<{ orders: Order[] }>(url, { force });
      setOrders(json.orders ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load orders');
    } finally {
      setLoading(false);
    }
  }, [status, workerId, serviceId, date, q]);

  useEffect(() => {
    const isDefault = status === 'all' && workerId === 'all' && serviceId === 'all' && !date && !q.trim();
    if (isDefault && getCached('/api/orders')) {
      load(false);
      return;
    }
    const t = setTimeout(() => load(false), 180);
    return () => clearTimeout(t);
  }, [load, status, workerId, serviceId, date, q]);

  return (
    <div>
      <PageHeader
        title="Orders"
        description="Track, assign, complete, and bill home-service jobs."
        actions={
          <Link
            href="/orders/new"
            className="inline-flex items-center gap-1.5 rounded-md bg-flasho-600 px-3 py-2 text-sm font-medium text-white hover:bg-flasho-700"
          >
            <Plus className="h-4 w-4" />
            New Order
          </Link>
        }
      />

      {/* Filters */}
      <div className="mb-4 rounded-lg border border-slate-200 bg-white p-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search order #, customer, phone…"
              className="w-full rounded-md border border-slate-300 pl-8 pr-3 py-1.5 text-sm focus:border-flasho-500 focus:outline-none focus:ring-1 focus:ring-flasho-500"
            />
          </div>

          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm bg-white focus:border-flasho-500 focus:outline-none"
          >
            <option value="all">All Statuses</option>
            <option value="new">New</option>
            <option value="assigned">Assigned</option>
            <option value="in_progress">In Progress</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
          </select>

          <select
            value={workerId}
            onChange={(e) => setWorkerId(e.target.value)}
            className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm bg-white focus:border-flasho-500 focus:outline-none"
          >
            <option value="all">All Workers</option>
            <option value="unassigned">Unassigned Only</option>
            {workers.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} {w.archived_at ? '(Archived)' : !w.active ? '(Inactive)' : ''}
              </option>
            ))}
          </select>

          <select
            value={serviceId}
            onChange={(e) => setServiceId(e.target.value)}
            className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm bg-white focus:border-flasho-500 focus:outline-none"
          >
            <option value="all">All Services</option>
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <div className="flex gap-1.5">
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="flex-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-sm focus:border-flasho-500 focus:outline-none"
            />
            {date && (
              <button
                type="button"
                onClick={() => setDate('')}
                className="rounded-md border border-slate-300 px-2 text-xs text-slate-600 hover:bg-slate-50"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => load(true)} />}
      {loading && orders.length === 0 ? (
        <LoadingState label="Loading orders…" />
      ) : orders.length === 0 ? (
        <EmptyState
          title="No orders found"
          description="Try adjusting your filters or create a new order."
          action={
            <Link
              href="/orders/new"
              className="inline-flex items-center gap-1.5 rounded-md bg-flasho-600 px-3 py-2 text-sm font-medium text-white hover:bg-flasho-700"
            >
              <Plus className="h-4 w-4" />
              New Order
            </Link>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-2.5 text-left">Order</th>
                  <th className="px-4 py-2.5 text-left">Customer</th>
                  <th className="px-4 py-2.5 text-left">Service</th>
                  <th className="px-4 py-2.5 text-left">Schedule (IST)</th>
                  <th className="px-4 py-2.5 text-left">Worker</th>
                  <th className="px-4 py-2.5 text-right">Total</th>
                  <th className="px-4 py-2.5 text-left">Payment</th>
                  <th className="px-4 py-2.5 text-left">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.map((ord) => {
                  const billed = ord.invoice_total_paise ?? ord.final_total_paise;
                  return (
                    <tr key={ord.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <Link
                          href={`/orders/${ord.id}`}
                          className="font-medium text-flasho-700 hover:underline"
                        >
                          {ord.order_number}
                        </Link>
                        <div className="text-xs text-slate-500">
                          {ORDER_SOURCE_LABELS[ord.source]}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{ord.customer_name}</div>
                        <div className="text-xs text-slate-500">{ord.customer_phone}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-800">{ord.service_name_snapshot}</td>
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap text-xs">
                        {ord.scheduled_start ? formatDateTimeIST(ord.scheduled_start) : 'Unscheduled'}
                      </td>
                      <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                        {ord.worker_name ?? (
                          <span className="text-xs font-medium text-amber-700">Unassigned</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">
                        <div className="font-medium text-slate-900">{formatINR(billed)}</div>
                        <div className="text-xs text-slate-500">
                          Comm: {formatINR(ord.commission_paise_snapshot)}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {ord.status === 'cancelled' ? (
                          <span className="text-xs text-slate-400">—</span>
                        ) : (
                          <div>
                            <PaymentStatusBadge
                              billedPaise={billed}
                              collectedPaise={ord.collected_paise ?? 0}
                            />
                            {(ord.outstanding_paise ?? 0) > 0 && (
                              <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                                Due {formatINR(ord.outstanding_paise ?? 0)}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <OrderStatusBadge status={ord.status} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export default function OrdersPage() {
  return (
    <Suspense fallback={<LoadingState label="Loading orders…" />}>
      <OrdersListContent />
    </Suspense>
  );
}
