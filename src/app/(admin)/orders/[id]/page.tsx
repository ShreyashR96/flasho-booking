'use client';

import { useEffect, useState, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, AlertTriangle, Printer, ReceiptIndianRupee, RotateCcw, Loader2, Plus, Trash2 } from 'lucide-react';
import { PageHeader, LoadingState, ErrorBanner } from '@/components/StateBlocks';
import { useConfirm } from '@/components/ConfirmDialog';
import { OrderStatusBadge, PaymentStatusBadge } from '@/components/StatusBadge';
import {
  calculateCommission,
  formatCommissionRule,
  formatINR,
  paiseToRupeeInput,
  parsePercentToBps,
  parseRupeesToPaise,
  type CommissionType,
} from '@/lib/money';
import { formatDateIST, formatDateTimeIST, todayIST } from '@/lib/time';
import {
  ORDER_SOURCE_LABELS,
  PAYMENT_METHOD_LABELS,
  type CustomerPayment,
  type Invoice,
  type Order,
  type OrderLine,
  type OrderStatus,
  type PaymentMethod,
  type Worker,
} from '@/lib/types';

interface EditableLine {
  description: string;
  quantity: string;
  unitPriceRupees: string;
  notes: string;
}

interface OrderDetailPayload {
  order: Order & {
    customer?: { id: string; name: string; phone: string; address: string };
    worker?: { id: string; name: string; phone: string; area: string } | null;
  };
  orderLines: OrderLine[];
  orderLinesAvailable: boolean;
  assignmentHistory: Array<{
    id: string;
    worker_name_snapshot: string;
    action: string;
    note: string;
    changed_at: string;
  }>;
  invoice: Invoice | null;
  payments: CustomerPayment[];
  settlementAllocations: Array<{
    id: string;
    amount_paise: number;
    settlement?: { settlement_number: string; payment_date: string; method: string; reference: string };
  }>;
}

export default function OrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { confirm, prompt } = useConfirm();
  const [data, setData] = useState<OrderDetailPayload | null>(null);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Worker assignment
  const [selectedWorkerId, setSelectedWorkerId] = useState('');
  const [overlapWarning, setOverlapWarning] = useState<string | null>(null);

  // Itemized line-item editor + commission
  const [lines, setLines] = useState<EditableLine[]>([]);
  const [editCommType, setEditCommType] = useState<CommissionType>('percent');
  const [editCommVal, setEditCommVal] = useState('');

  // Payment form
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('upi');
  const [payDate, setPayDate] = useState(todayIST());
  const [payRef, setPayRef] = useState('');
  const [payKey, setPayKey] = useState(() => crypto.randomUUID());

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ordRes, wRes] = await Promise.all([
        fetch(`/api/orders/${id}`, { cache: 'no-store' }),
        fetch('/api/workers', { cache: 'no-store' }),
      ]);
      const ordJson = await ordRes.json();
      const wJson = await wRes.json();
      if (!ordRes.ok) throw new Error(ordJson.error || 'Failed to load order');
      setData(ordJson);
      setWorkers((wJson.workers ?? []).filter((w: Worker) => w.active && !w.archived_at));
      setSelectedWorkerId(ordJson.order.assigned_worker_id ?? '');

      if (ordJson.orderLines && ordJson.orderLines.length > 0) {
        setLines(
          ordJson.orderLines.map((l: OrderLine) => ({
            description: l.description,
            quantity: String(Number(l.quantity)),
            unitPriceRupees: paiseToRupeeInput(l.unit_price_paise),
            notes: l.notes ?? '',
          }))
        );
      } else {
        setLines([
          {
            description: ordJson.order.service_name_snapshot,
            quantity: '1',
            unitPriceRupees: paiseToRupeeInput(ordJson.order.final_total_paise),
            notes: '',
          },
        ]);
      }

      setEditCommType(ordJson.order.commission_type_snapshot);
      setEditCommVal(
        ordJson.order.commission_type_snapshot === 'percent'
          ? String(ordJson.order.commission_value_snapshot / 100)
          : paiseToRupeeInput(ordJson.order.commission_value_snapshot)
      );
      if (ordJson.order.outstanding_paise > 0) {
        setPayAmount(paiseToRupeeInput(ordJson.order.outstanding_paise));
      } else {
        setPayAmount('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load order');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  async function patchOrder(body: Record<string, unknown>) {
    setActionError(null);
    setOverlapWarning(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/orders/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (res.status === 409 && json.code === 'WORKER_OVERLAP') {
        setOverlapWarning(json.error);
        setBusy(false);
        return;
      }
      if (!res.ok) throw new Error(json.error || 'Update failed');
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update order');
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerateInvoice() {
    if (!data) return;
    setActionError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order_id: data.order.id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to generate invoice');
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to generate invoice');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveLines(e: React.FormEvent) {
    e.preventDefault();
    setActionError(null);

    const parsedLines = [];
    for (const l of lines) {
      const desc = l.description.trim();
      const qty = Number(l.quantity);
      const unitPaise = parseRupeesToPaise(l.unitPriceRupees);
      if (!desc) {
        setActionError('Every line item needs a description.');
        return;
      }
      if (!Number.isFinite(qty) || qty <= 0) {
        setActionError(`Quantity must be greater than 0 for "${desc}".`);
        return;
      }
      if (unitPaise == null || unitPaise < 0) {
        setActionError(`Enter a valid unit price for "${desc}".`);
        return;
      }
      parsedLines.push({
        description: desc,
        quantity: qty,
        unit_price_paise: unitPaise,
        notes: l.notes.trim(),
      });
    }

    const commVal =
      editCommType === 'percent' ? parsePercentToBps(editCommVal) : parseRupeesToPaise(editCommVal);
    if (commVal == null) {
      setActionError('Enter a valid commission value.');
      return;
    }

    await patchOrder({
      order_lines: parsedLines,
      commission_type: editCommType,
      commission_value: commVal,
    });
  }

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!data) return;
    const amt = parseRupeesToPaise(payAmount);
    if (!amt || amt <= 0) {
      setActionError('Enter a valid positive payment amount.');
      return;
    }
    setActionError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_id: data.order.id,
          amount_paise: amt,
          method: payMethod,
          payment_date: payDate,
          reference: payRef.trim(),
          idempotency_key: payKey,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Payment failed');
      setPayRef('');
      setPayKey(crypto.randomUUID());
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to record payment');
    } finally {
      setBusy(false);
    }
  }

  async function handleReversePayment(paymentId: string) {
    const reason = await prompt({
      title: 'Reverse customer payment',
      description: 'An auditable reversal entry will be added to the ledger instead of silently deleting the payment.',
      inputLabel: 'Reason for reversal',
      placeholder: 'e.g. Entered wrong amount / duplicate receipt',
      confirmLabel: 'Reverse Payment',
      tone: 'warning',
    });
    if (!reason) return;
    setActionError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/payments/${paymentId}/reverse`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Reversal failed');
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to reverse payment');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeletePayment(paymentId: string) {
    const ok = await confirm({
      title: 'Delete payment transaction?',
      description: 'This removes the payment record and logs the deletion in activity history.',
      confirmLabel: 'Delete Payment',
      tone: 'danger',
    });
    if (!ok) return;
    setActionError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/payments/${paymentId}`, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Delete failed');
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to delete payment');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteOrder() {
    if (!data) return;
    const ok = await confirm({
      title: `Delete order ${data.order.order_number}?`,
      description: 'Only orders without a finalized invoice, customer payments, or worker settlements can be deleted.',
      confirmLabel: 'Delete Order',
      tone: 'danger',
    });
    if (!ok) return;
    setActionError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/orders/${id}`, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Delete failed');
      router.push('/orders');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to delete order');
      setBusy(false);
    }
  }

  if (loading && !data) return <LoadingState label="Loading order…" />;
  if (error || !data) return <ErrorBanner message={error || 'Order not found'} onRetry={load} />;

  const { order, invoice, payments, assignmentHistory, settlementAllocations } = data;
  const billed = invoice ? Number(invoice.total_paise) : Number(order.final_total_paise);
  const collected = Number(order.collected_paise ?? 0);
  const outstanding = Number(order.outstanding_paise ?? 0);
  const reversedIds = new Set(payments.filter((p) => p.reverses_payment_id).map((p) => p.reverses_payment_id));
  const isLocked = Boolean(invoice) || settlementAllocations.length > 0 || order.status === 'cancelled';

  const draftTotalPaise = lines.reduce((sum, l) => {
    const qty = Number(l.quantity);
    const unit = parseRupeesToPaise(l.unitPriceRupees);
    if (!Number.isFinite(qty) || qty <= 0 || unit == null) return sum;
    return sum + Math.round(qty * unit);
  }, 0);

  let draftCommPreview: { commissionPaise: number; workerEntitlementPaise: number } | null = null;
  let draftCommError: string | null = null;
  const parsedDraftComm =
    editCommType === 'percent' ? parsePercentToBps(editCommVal) : parseRupeesToPaise(editCommVal);
  if (parsedDraftComm != null) {
    try {
      draftCommPreview = calculateCommission(draftTotalPaise, editCommType, parsedDraftComm);
    } catch (err) {
      draftCommError = err instanceof Error ? err.message : 'Invalid commission';
    }
  }

  const nextStatuses: OrderStatus[] = [];
  if (order.status === 'new') nextStatuses.push('assigned', 'in_progress', 'cancelled');
  if (order.status === 'assigned') nextStatuses.push('in_progress', 'completed', 'cancelled');
  if (order.status === 'in_progress') nextStatuses.push('completed', 'cancelled');

  return (
    <div className="space-y-5">
      <div>
        <Link href="/orders" className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800">
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Orders
        </Link>
      </div>

      <PageHeader
        title={`${order.order_number} · ${order.service_name_snapshot}`}
        description={`Source: ${ORDER_SOURCE_LABELS[order.source]} · Created ${formatDateTimeIST(order.created_at)}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <OrderStatusBadge status={order.status} />
            {invoice ? (
              <Link
                href={`/billing/${invoice.id}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <Printer className="h-4 w-4" />
                Invoice {invoice.invoice_number}
              </Link>
            ) : order.status === 'completed' ? (
              <button
                type="button"
                onClick={handleGenerateInvoice}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-flasho-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-flasho-700 disabled:opacity-60"
              >
                <ReceiptIndianRupee className="h-4 w-4" />
                Generate Invoice
              </button>
            ) : order.status !== 'cancelled' ? (
              <span
                title="Mark order completed before generating a final invoice"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-400 cursor-not-allowed"
              >
                <ReceiptIndianRupee className="h-3.5 w-3.5" />
                Complete job to invoice
              </span>
            ) : null}
            {!invoice && (
              <button
                type="button"
                onClick={handleDeleteOrder}
                disabled={busy}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                title="Delete order"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            )}
          </div>
        }
      />

      {actionError && <ErrorBanner message={actionError} />}

      {overlapWarning && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <div className="flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
            <div className="flex-1">
              <p className="font-medium">Overlapping assignment warning</p>
              <p className="text-xs mt-0.5">{overlapWarning}</p>
              <div className="mt-2.5 flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    patchOrder({ assigned_worker_id: selectedWorkerId || null, allow_overlap: true })
                  }
                  className="rounded-md bg-amber-700 px-3 py-1 text-xs font-medium text-white hover:bg-amber-800"
                >
                  Override &amp; Assign
                </button>
                <button
                  type="button"
                  onClick={() => setOverlapWarning(null)}
                  className="rounded-md border border-amber-300 bg-white px-3 py-1 text-xs font-medium text-amber-900"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {nextStatuses.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/90 bg-white px-4 py-3">
          <span className="text-xs font-medium text-slate-500 mr-2">Move status to:</span>
          {nextStatuses.map((st) => (
            <button
              key={st}
              type="button"
              disabled={busy}
              onClick={() => patchOrder({ status: st })}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium border transition-colors disabled:opacity-50 ${
                st === 'completed'
                  ? 'border-flasho-600 bg-flasho-600 text-white hover:bg-flasho-700'
                  : st === 'cancelled'
                  ? 'border-rose-200 bg-white text-rose-700 hover:bg-rose-50'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {st === 'in_progress'
                ? 'Start Job'
                : st === 'completed'
                ? 'Mark Completed'
                : st === 'assigned'
                ? 'Mark Assigned'
                : 'Cancel Order'}
            </button>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-5">
          {/* Summary */}
          <div className="rounded-xl border border-slate-200/90 bg-white p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div>
                <div className="text-xs font-medium text-slate-500">Customer</div>
                <div className="mt-0.5 font-medium text-slate-900">{order.customer?.name ?? '—'}</div>
                <div className="text-xs text-slate-600">{order.customer?.phone}</div>
                <div className="mt-1 text-xs text-slate-600">{order.address}</div>
              </div>
              <div>
                <div className="text-xs font-medium text-slate-500">Schedule (IST)</div>
                <div className="mt-0.5 text-slate-900">
                  {order.scheduled_start ? formatDateTimeIST(order.scheduled_start) : 'Unscheduled'}
                </div>
                <div className="text-xs text-slate-500">Duration: {order.duration_mins} mins</div>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
                  {order.assigned_at && <span>Assigned: {formatDateTimeIST(order.assigned_at)}</span>}
                  {order.started_at && <span>Started: {formatDateTimeIST(order.started_at)}</span>}
                  {order.completed_at && <span>Completed: {formatDateTimeIST(order.completed_at)}</span>}
                  {order.cancelled_at && <span>Cancelled: {formatDateTimeIST(order.cancelled_at)}</span>}
                </div>
              </div>
            </div>
            {order.notes && (
              <div className="border-t border-slate-100 pt-3 text-sm">
                <div className="text-xs font-medium text-slate-500 mb-0.5">Notes</div>
                <p className="text-slate-700 whitespace-pre-line">{order.notes}</p>
              </div>
            )}
          </div>

          {/* Itemized Line-Item Editor & Commission Snapshot */}
          <div className="rounded-xl border border-slate-200/90 bg-white p-5">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-sm font-semibold text-[#1a1a2e]">Itemized Services &amp; Commission</h2>
                <p className="text-xs text-slate-500">
                  Original quote: <span className="tabular-nums font-medium">{formatINR(order.quoted_total_paise)}</span>
                  {isLocked && ' · Locked after invoice/settlement'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm mb-4">
              <div className="rounded-lg bg-slate-50 p-3">
                <div className="text-xs text-slate-500">Final / Billed</div>
                <div className="mt-0.5 font-semibold text-[#1a1a2e] tabular-nums">{formatINR(billed)}</div>
              </div>
              <div className="rounded-lg bg-flasho-50 p-3">
                <div className="text-xs text-flasho-700">
                  Flasho ({formatCommissionRule(order.commission_type_snapshot, order.commission_value_snapshot)})
                </div>
                <div className="mt-0.5 font-semibold text-flasho-800 tabular-nums">
                  {formatINR(order.commission_paise_snapshot)}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <div className="text-xs text-slate-500">Worker Payable</div>
                <div className="mt-0.5 font-semibold text-[#1a1a2e] tabular-nums">
                  {formatINR(order.worker_entitlement_paise_snapshot)}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <div className="text-xs text-slate-500">Collected</div>
                <div className="mt-0.5 font-semibold text-[#1a1a2e] tabular-nums">{formatINR(collected)}</div>
              </div>
            </div>

            {!isLocked && (
              <form onSubmit={handleSaveLines} className="space-y-3 pt-3 border-t border-slate-100">
                <div className="space-y-2">
                  {lines.map((line, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <input
                        type="text"
                        placeholder="Service or extra material"
                        value={line.description}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, description: e.target.value } : row))
                          )
                        }
                        className="col-span-5 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        placeholder="Qty"
                        value={line.quantity}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, quantity: e.target.value } : row))
                          )
                        }
                        className="col-span-2 rounded-md border border-slate-300 px-2 py-1.5 text-xs tabular-nums text-right"
                      />
                      <input
                        type="text"
                        placeholder="Unit ₹"
                        value={line.unitPriceRupees}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, unitPriceRupees: e.target.value } : row))
                          )
                        }
                        className="col-span-2 rounded-md border border-slate-300 px-2 py-1.5 text-xs tabular-nums text-right"
                      />
                      <input
                        type="text"
                        placeholder="Note"
                        value={line.notes}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, notes: e.target.value } : row))
                          )
                        }
                        className="col-span-2 rounded-md border border-slate-300 px-2 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        disabled={lines.length <= 1}
                        onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                        className="col-span-1 flex justify-center text-slate-400 hover:text-rose-600 disabled:opacity-30"
                        aria-label="Remove line item"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setLines((prev) => [
                        ...prev,
                        { description: '', quantity: '1', unitPriceRupees: '', notes: '' },
                      ])
                    }
                    className="inline-flex items-center gap-1 text-xs font-medium text-flasho-700 hover:underline"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add extra service / material
                  </button>
                  <div className="text-xs text-slate-600 tabular-nums">
                    Draft total: <strong className="text-[#1a1a2e]">{formatINR(draftTotalPaise)}</strong>
                    {draftCommPreview && (
                      <>
                        {' · '}Flasho <strong className="text-flasho-700">{formatINR(draftCommPreview.commissionPaise)}</strong>
                        {' · '}Worker <strong>{formatINR(draftCommPreview.workerEntitlementPaise)}</strong>
                      </>
                    )}
                    {draftCommError && <span className="ml-2 text-rose-600">{draftCommError}</span>}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end pt-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Commission Type</label>
                    <select
                      value={editCommType}
                      onChange={(e) => setEditCommType(e.target.value as CommissionType)}
                      className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm bg-white"
                    >
                      <option value="percent">Percent (%)</option>
                      <option value="fixed">Fixed (₹)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      {editCommType === 'percent' ? 'Percent (%)' : 'Fixed (₹)'}
                    </label>
                    <input
                      type="text"
                      value={editCommVal}
                      onChange={(e) => setEditCommVal(e.target.value)}
                      className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm tabular-nums"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy || Boolean(draftCommError)}
                    className="rounded-lg bg-[#1a1a2e] px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    Save Line Items
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Customer Payments */}
          <div className="rounded-xl border border-slate-200/90 bg-white overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-[#1a1a2e]">Customer Payments</h2>
                <PaymentStatusBadge billedPaise={billed} collectedPaise={collected} />
              </div>
              <span className="text-xs font-medium text-slate-600 tabular-nums">
                Due: {formatINR(outstanding)}
              </span>
            </div>

            {payments.length > 0 && (
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-100">
                  <tr>
                    <th className="px-5 py-2 text-left">Date</th>
                    <th className="px-5 py-2 text-left">Method</th>
                    <th className="px-5 py-2 text-left">Reference</th>
                    <th className="px-5 py-2 text-right">Amount</th>
                    <th className="px-5 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payments.map((p) => {
                    const alreadyReversed = reversedIds.has(p.id);
                    return (
                      <tr key={p.id}>
                        <td className="px-5 py-2.5 text-slate-600">{formatDateIST(p.payment_date)}</td>
                        <td className="px-5 py-2.5 text-slate-700">
                          {PAYMENT_METHOD_LABELS[p.method]}
                          {p.is_reversal && <span className="ml-1.5 text-xs text-rose-600">(Reversal)</span>}
                        </td>
                        <td className="px-5 py-2.5 text-slate-500 text-xs">{p.reference || '—'}</td>
                        <td
                          className={`px-5 py-2.5 text-right tabular-nums font-medium ${
                            p.amount_paise < 0 ? 'text-rose-700' : 'text-emerald-700'
                          }`}
                        >
                          {formatINR(p.amount_paise)}
                        </td>
                        <td className="px-5 py-2.5 text-right whitespace-nowrap space-x-2">
                          {!p.is_reversal && !alreadyReversed && (
                            <button
                              type="button"
                              onClick={() => handleReversePayment(p.id)}
                              className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-amber-700"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Reverse
                            </button>
                          )}
                          {!alreadyReversed && (
                            <button
                              type="button"
                              onClick={() => handleDeletePayment(p.id)}
                              className="inline-flex items-center gap-0.5 text-xs text-rose-600 hover:text-rose-800"
                              title="Delete payment"
                            >
                              <Trash2 className="h-3 w-3" />
                              Delete
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}

            {order.status !== 'cancelled' && outstanding > 0 && (
              <form onSubmit={handleRecordPayment} className="border-t border-slate-100 bg-slate-50/50 p-4 grid grid-cols-1 sm:grid-cols-5 gap-2.5 items-end">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Amount (₹)</label>
                  <input
                    type="text"
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Method</label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                  >
                    <option value="upi">UPI</option>
                    <option value="cash">Cash</option>
                    <option value="bank">Bank Transfer</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Date</label>
                  <input
                    type="date"
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Reference</label>
                  <input
                    type="text"
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    placeholder="UTR / Receipt #"
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center justify-center rounded-lg bg-flasho-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-flasho-700 disabled:opacity-60"
                >
                  {busy && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                  Record Pay
                </button>
              </form>
            )}
          </div>
        </div>

        {/* Right column */}
        <div className="space-y-5">
          <div className="rounded-xl border border-slate-200/90 bg-white p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[#1a1a2e]">Worker Assignment</h2>
            <select
              value={selectedWorkerId}
              onChange={(e) => setSelectedWorkerId(e.target.value)}
              disabled={order.status === 'cancelled' || order.status === 'completed'}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm bg-white disabled:bg-slate-50"
            >
              <option value="">Unassigned</option>
              {workers.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({w.availability_status === 'busy' ? 'On Job' : 'Available'})
                </option>
              ))}
            </select>
            {order.status !== 'cancelled' && order.status !== 'completed' && (
              <button
                type="button"
                disabled={busy || (selectedWorkerId || null) === order.assigned_worker_id}
                onClick={() => patchOrder({ assigned_worker_id: selectedWorkerId || null })}
                className="w-full rounded-lg bg-[#1a1a2e] px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-40"
              >
                {order.assigned_worker_id ? 'Reassign Worker' : 'Assign Worker'}
              </button>
            )}

            {assignmentHistory.length > 0 && (
              <div className="pt-3 border-t border-slate-100">
                <div className="text-xs font-medium text-slate-500 mb-2">Assignment History</div>
                <ul className="space-y-1.5 text-xs">
                  {assignmentHistory.map((h) => (
                    <li key={h.id} className="text-slate-600">
                      <span className="font-medium text-slate-800 capitalize">{h.action}</span>{' '}
                      {h.worker_name_snapshot} ·{' '}
                      <span className="text-slate-400">{formatDateTimeIST(h.changed_at)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200/90 bg-white p-5 space-y-2 text-sm">
            <h2 className="text-sm font-semibold text-[#1a1a2e] mb-2">Worker Settlement</h2>
            <div className="flex justify-between">
              <span className="text-slate-500">Entitlement</span>
              <span className="font-medium tabular-nums">
                {formatINR(order.status === 'completed' ? order.worker_entitlement_paise_snapshot : 0)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Settled</span>
              <span className="font-medium text-emerald-700 tabular-nums">
                {formatINR(order.worker_settled_paise ?? 0)}
              </span>
            </div>
            <div className="flex justify-between border-t border-slate-100 pt-2">
              <span className="text-slate-700 font-medium">Pending Payable</span>
              <span className="font-semibold text-rose-700 tabular-nums">
                {formatINR(order.worker_pending_paise ?? 0)}
              </span>
            </div>
            {settlementAllocations.length > 0 && (
              <ul className="pt-2 space-y-1 text-xs text-slate-500">
                {settlementAllocations.map((a) => (
                  <li key={a.id} className="flex justify-between">
                    <span>{a.settlement?.settlement_number ?? 'Settlement'}</span>
                    <span className="tabular-nums">{formatINR(a.amount_paise)}</span>
                  </li>
                ))}
              </ul>
            )}
            {(order.worker_pending_paise ?? 0) > 0 && (
              <Link
                href="/settlements"
                className="mt-2 block w-full text-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Go to Settlements
              </Link>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
