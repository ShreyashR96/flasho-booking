'use client';

import { useEffect, useState, useCallback } from 'react';
import { Download } from 'lucide-react';
import { PageHeader, LoadingState, ErrorBanner } from '@/components/StateBlocks';
import { formatINR } from '@/lib/money';
import { addDaysYYYYMMDD, todayIST } from '@/lib/time';

interface ReportData {
  range: { from: string; to: string };
  summary: {
    totalOrders: number;
    completedCount: number;
    cancelledCount: number;
    billedPaise: number;
    collectedOnOrdersPaise: number;
    collectedInPeriodPaise: number;
    customerDuesPaise: number;
    earnedCommissionPaise: number;
    workerEntitledPaise: number;
    workerPaidInPeriodPaise: number;
    workerPendingPaise: number;
  };
  byWorker: Array<{
    name: string;
    completed: number;
    cancelled: number;
    billed_paise: number;
    commission_paise: number;
    entitled_paise: number;
    pending_paise: number;
  }>;
  byService: Array<{
    name: string;
    orders: number;
    completed: number;
    billed_paise: number;
    commission_paise: number;
  }>;
}

export default function ReportsPage() {
  const [to, setTo] = useState(todayIST());
  const [from, setFrom] = useState(addDaysYYYYMMDD(todayIST(), -30));
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/reports?from=${from}&to=${to}`, { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load reports');
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load reports');
    } finally {
      setLoading(false);
    }
  }, [from, to]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div>
      <PageHeader
        title="Reports & Export"
        description="Performance, collections, commission, and worker payables by date range."
        actions={
          <a
            href={`/api/reports?from=${from}&to=${to}&format=csv`}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </a>
        }
      />

      <div className="mb-5 flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white p-3.5">
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">From</label>
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">To</label>
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
          />
        </div>
        <button
          type="button"
          onClick={load}
          className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800"
        >
          Apply Range
        </button>
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading && !data && <LoadingState label="Generating report…" />}

      {data && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Completed / Cancelled</div>
              <div className="mt-1 text-xl font-semibold text-slate-900 tabular-nums">
                {data.summary.completedCount}{' '}
                <span className="text-sm font-normal text-rose-600">/ {data.summary.cancelledCount}</span>
              </div>
              <div className="text-xs text-slate-500">{data.summary.totalOrders} total orders</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Billed vs Collected</div>
              <div className="mt-1 text-xl font-semibold text-slate-900 tabular-nums">
                {formatINR(data.summary.billedPaise)}
              </div>
              <div className="text-xs text-emerald-700 tabular-nums">
                Collected: {formatINR(data.summary.collectedInPeriodPaise)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Earned Commission</div>
              <div className="mt-1 text-xl font-semibold text-emerald-700 tabular-nums">
                {formatINR(data.summary.earnedCommissionPaise)}
              </div>
              <div className="text-xs text-amber-700 tabular-nums">
                Customer Dues: {formatINR(data.summary.customerDuesPaise)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Worker Paid / Pending</div>
              <div className="mt-1 text-xl font-semibold text-slate-900 tabular-nums">
                {formatINR(data.summary.workerPaidInPeriodPaise)}
              </div>
              <div className="text-xs text-rose-700 tabular-nums">
                Pending: {formatINR(data.summary.workerPendingPaise)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
              <div className="border-b border-slate-100 px-4 py-3">
                <h2 className="text-sm font-semibold text-slate-900">Worker Performance</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-2 text-left">Worker</th>
                      <th className="px-4 py-2 text-right">Done</th>
                      <th className="px-4 py-2 text-right">Billed</th>
                      <th className="px-4 py-2 text-right">Commission</th>
                      <th className="px-4 py-2 text-right">Pending</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.byWorker.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-6 text-center text-slate-500 text-xs">
                          No orders in this range.
                        </td>
                      </tr>
                    ) : (
                      data.byWorker.map((w) => (
                        <tr key={w.name}>
                          <td className="px-4 py-2.5 font-medium text-slate-900">{w.name}</td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">{w.completed}</td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-slate-800">
                            {formatINR(w.billed_paise)}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-emerald-700">
                            {formatINR(w.commission_paise)}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-rose-700">
                            {formatINR(w.pending_paise)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
              <div className="border-b border-slate-100 px-4 py-3">
                <h2 className="text-sm font-semibold text-slate-900">Service Performance</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-2 text-left">Service</th>
                      <th className="px-4 py-2 text-right">Orders</th>
                      <th className="px-4 py-2 text-right">Done</th>
                      <th className="px-4 py-2 text-right">Billed</th>
                      <th className="px-4 py-2 text-right">Commission</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.byService.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-6 text-center text-slate-500 text-xs">
                          No orders in this range.
                        </td>
                      </tr>
                    ) : (
                      data.byService.map((s) => (
                        <tr key={s.name}>
                          <td className="px-4 py-2.5 font-medium text-slate-900">{s.name}</td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">{s.orders}</td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">{s.completed}</td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-slate-800">
                            {formatINR(s.billed_paise)}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-emerald-700">
                            {formatINR(s.commission_paise)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
