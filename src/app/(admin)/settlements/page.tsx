'use client';

import { useEffect, useState, useCallback } from 'react';
import { X, Loader2, Trash2 } from 'lucide-react';
import { PageHeader, LoadingState, ErrorBanner, EmptyState } from '@/components/StateBlocks';
import { useConfirm } from '@/components/ConfirmDialog';
import { formatINR, paiseToRupeeInput, parseRupeesToPaise } from '@/lib/money';
import { formatDateIST, todayIST } from '@/lib/time';
import { getCached, fastFetchJson } from '@/lib/fast-fetch';
import { PAYMENT_METHOD_LABELS, type PaymentMethod, type WorkerSettlement } from '@/lib/types';

interface WorkerSummary {
  worker: { id: string; name: string; phone: string; area: string; active: boolean; archived_at: string | null };
  completed_count: number;
  entitled_paise: number;
  settled_paise: number;
  pending_paise: number;
  unpaid_orders: Array<{
    order_id: string;
    order_number: string;
    service_name: string;
    customer_name: string;
    completed_at: string | null;
    entitled_paise: number;
    settled_paise: number;
    pending_paise: number;
  }>;
}

export default function SettlementsPage() {
  const { confirm } = useConfirm();
  const cachedSett = getCached<{ workerSummaries: WorkerSummary[]; settlements: WorkerSettlement[] }>('/api/settlements');
  const [summaries, setSummaries] = useState<WorkerSummary[]>(cachedSett?.workerSummaries ?? []);
  const [settlements, setSettlements] = useState<WorkerSettlement[]>(cachedSett?.settlements ?? []);
  const [loading, setLoading] = useState(!cachedSett);
  const [error, setError] = useState<string | null>(null);

  // Settlement modal
  const [activeWorker, setActiveWorker] = useState<WorkerSummary | null>(null);
  const [allocInputs, setAllocInputs] = useState<Record<string, string>>({});
  const [payDate, setPayDate] = useState(todayIST());
  const [method, setMethod] = useState<PaymentMethod>('upi');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const load = useCallback(async (force = false) => {
    if (!getCached('/api/settlements')) setLoading(true);
    setError(null);
    try {
      const json = await fastFetchJson<{ workerSummaries: WorkerSummary[]; settlements: WorkerSettlement[] }>('/api/settlements', { force });
      setSummaries(json.workerSummaries ?? []);
      setSettlements(json.settlements ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load settlements');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(false);
  }, [load]);

  function openSettle(ws: WorkerSummary) {
    setActiveWorker(ws);
    const initial: Record<string, string> = {};
    for (const o of ws.unpaid_orders) {
      initial[o.order_id] = paiseToRupeeInput(o.pending_paise);
    }
    setAllocInputs(initial);
    setPayDate(todayIST());
    setMethod('upi');
    setReference('');
    setNotes('');
    setIdempotencyKey(crypto.randomUUID());
    setModalError(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorker) return;
    setModalError(null);

    const allocations: Array<{ order_id: string; amount_paise: number }> = [];
    for (const o of activeWorker.unpaid_orders) {
      const raw = (allocInputs[o.order_id] ?? '').trim();
      if (!raw || raw === '0') continue;
      const paise = parseRupeesToPaise(raw);
      if (paise == null || paise <= 0) {
        setModalError(`Invalid amount for ${o.order_number}`);
        return;
      }
      if (paise > o.pending_paise) {
        setModalError(`Amount for ${o.order_number} exceeds pending ${formatINR(o.pending_paise)}`);
        return;
      }
      allocations.push({ order_id: o.order_id, amount_paise: paise });
    }

    if (allocations.length === 0) {
      setModalError('Enter a positive amount for at least one completed order.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/settlements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          worker_id: activeWorker.worker.id,
          payment_date: payDate,
          method,
          reference: reference.trim(),
          notes: notes.trim(),
          idempotency_key: idempotencyKey,
          allocations,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Settlement failed');
      setActiveWorker(null);
      await load(true);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Unable to record settlement');
    } finally {
      setSubmitting(false);
    }
  }

  const totalEntitled = summaries.reduce((s, w) => s + w.entitled_paise, 0);
  const totalSettled = summaries.reduce((s, w) => s + w.settled_paise, 0);
  const totalPending = summaries.reduce((s, w) => s + w.pending_paise, 0);

  async function handleDeleteSettlement(st: WorkerSettlement) {
    const ok = await confirm({
      title: `Delete settlement ${st.settlement_number}?`,
      description: `Amount: ${formatINR(st.total_amount_paise)}. Its order allocations will be removed and logged in activity history.`,
      confirmLabel: 'Delete Settlement',
      tone: 'danger',
    });
    if (!ok) return;
    setError(null);
    const res = await fetch(`/api/settlements/${st.id}`, { method: 'DELETE' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || 'Failed to delete settlement');
      return;
    }
    await load(true);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Worker Settlements"
        description="Track worker entitlement from completed orders and allocate partial or full payouts."
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
          <div className="text-xs font-medium text-slate-500">Total Worker Entitlement</div>
          <div className="mt-0.5 text-xl font-semibold text-slate-900 tabular-nums">{formatINR(totalEntitled)}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
          <div className="text-xs font-medium text-slate-500">Actual Payments Made</div>
          <div className="mt-0.5 text-xl font-semibold text-emerald-700 tabular-nums">{formatINR(totalSettled)}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
          <div className="text-xs font-medium text-slate-500">Pending Payable</div>
          <div className="mt-0.5 text-xl font-semibold text-rose-700 tabular-nums">{formatINR(totalPending)}</div>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => load(true)} />}
      {loading && summaries.length === 0 ? (
        <LoadingState label="Loading settlements…" />
      ) : (
        <>
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="border-b border-slate-100 px-4 py-3">
              <h2 className="text-sm font-semibold text-slate-900">Worker Balances</h2>
            </div>
            {summaries.length === 0 ? (
              <EmptyState title="No completed worker jobs yet" description="Complete assigned orders to calculate worker payables." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-2.5 text-left">Worker</th>
                      <th className="px-4 py-2.5 text-right">Completed Jobs</th>
                      <th className="px-4 py-2.5 text-right">Entitlement</th>
                      <th className="px-4 py-2.5 text-right">Paid</th>
                      <th className="px-4 py-2.5 text-right">Pending Payable</th>
                      <th className="px-4 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {summaries.map((ws) => (
                      <tr key={ws.worker.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">{ws.worker.name}</div>
                          <div className="text-xs text-slate-500">{ws.worker.phone}</div>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-slate-700">{ws.completed_count}</td>
                        <td className="px-4 py-3 text-right tabular-nums text-slate-800">{formatINR(ws.entitled_paise)}</td>
                        <td className="px-4 py-3 text-right tabular-nums text-emerald-700">{formatINR(ws.settled_paise)}</td>
                        <td className="px-4 py-3 text-right tabular-nums font-semibold">
                          {ws.pending_paise > 0 ? (
                            <span className="text-rose-700">{formatINR(ws.pending_paise)}</span>
                          ) : (
                            <span className="text-slate-400">₹0</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {ws.pending_paise > 0 && (
                            <button
                              type="button"
                              onClick={() => openSettle(ws)}
                              className="rounded-md bg-flasho-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-flasho-700"
                            >
                              Record Settlement
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Settlement history */}
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="border-b border-slate-100 px-4 py-3">
              <h2 className="text-sm font-semibold text-slate-900">Settlement History</h2>
            </div>
            {settlements.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-slate-500">No settlements recorded yet.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-2.5 text-left">Settlement #</th>
                      <th className="px-4 py-2.5 text-left">Date</th>
                      <th className="px-4 py-2.5 text-left">Worker</th>
                      <th className="px-4 py-2.5 text-left">Method / Ref</th>
                      <th className="px-4 py-2.5 text-left">Orders Allocated</th>
                      <th className="px-4 py-2.5 text-right">Amount</th>
                      <th className="px-4 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {settlements.map((st) => (
                      <tr key={st.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">{st.settlement_number}</td>
                        <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{formatDateIST(st.payment_date)}</td>
                        <td className="px-4 py-3 text-slate-800">{st.worker_name}</td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {PAYMENT_METHOD_LABELS[st.method]}
                          {st.reference ? ` · ${st.reference}` : ''}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {(st.allocations ?? []).map((a) => `${a.order_number} (${formatINR(a.amount_paise)})`).join(', ')}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums font-medium text-emerald-700">
                          {formatINR(st.total_amount_paise)}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleDeleteSettlement(st)}
                            className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100 transition-colors"
                            title="Delete settlement"
                          >
                            <Trash2 className="h-3 w-3" />
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {activeWorker && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Settle {activeWorker.worker.name}
                </h2>
                <p className="text-xs text-slate-500">
                  Total Pending: {formatINR(activeWorker.pending_paise)}
                </p>
              </div>
              <button type="button" onClick={() => setActiveWorker(null)} className="text-slate-400 hover:text-slate-600">
                <X className="h-4 w-4" />
              </button>
            </div>
            {modalError && <ErrorBanner message={modalError} />}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="rounded-md border border-slate-200 overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-3 py-2 text-left">Order</th>
                      <th className="px-3 py-2 text-right">Entitled</th>
                      <th className="px-3 py-2 text-right">Pending</th>
                      <th className="px-3 py-2 text-right w-32">Pay Now (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeWorker.unpaid_orders.map((o) => (
                      <tr key={o.order_id}>
                        <td className="px-3 py-2">
                          <div className="font-medium text-slate-900">{o.order_number}</div>
                          <div className="text-slate-500">{o.service_name} · {o.customer_name}</div>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-slate-600">
                          {formatINR(o.entitled_paise)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums font-medium text-rose-700">
                          {formatINR(o.pending_paise)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <input
                            type="text"
                            value={allocInputs[o.order_id] ?? ''}
                            onChange={(e) =>
                              setAllocInputs((prev) => ({ ...prev, [o.order_id]: e.target.value }))
                            }
                            className="w-24 rounded border border-slate-300 px-2 py-1 text-right text-xs tabular-nums"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Payment Date</label>
                  <input
                    type="date"
                    required
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Method</label>
                  <select
                    value={method}
                    onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    <option value="upi">UPI</option>
                    <option value="cash">Cash</option>
                    <option value="bank">Bank Transfer</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Reference</label>
                  <input
                    type="text"
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    placeholder="UTR / Cash voucher"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setActiveWorker(null)}
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center rounded-md bg-flasho-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-flasho-700 disabled:opacity-60"
                >
                  {submitting && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                  Confirm Settlement
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
