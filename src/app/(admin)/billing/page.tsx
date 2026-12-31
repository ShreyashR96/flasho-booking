'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { Printer, AlertTriangle, RefreshCw, Trash2 } from 'lucide-react';
import { PageHeader, LoadingState, ErrorBanner, EmptyState } from '@/components/StateBlocks';
import { useConfirm } from '@/components/ConfirmDialog';
import { PaymentStatusBadge } from '@/components/StatusBadge';
import { formatINR } from '@/lib/money';
import { formatDateIST } from '@/lib/time';
import { getCached, fastFetchJson } from '@/lib/fast-fetch';
import { PAYMENT_METHOD_LABELS, type CustomerPayment, type Invoice } from '@/lib/types';

interface UninvoicedOrder {
  order_id: string;
  order_number: string;
  service_name: string;
  customer_name: string;
  customer_phone: string;
  completed_at: string | null;
  total_paise: number;
  collected_paise: number;
  outstanding_paise: number;
}

interface BillingSummary {
  totalInvoicedPaise: number;
  totalCollectedPaise: number;
  collectedOnInvoicedPaise: number;
  uninvoicedCollectedPaise: number;
  invoicedDuePaise: number;
  uninvoicedTotalPaise: number;
  uninvoicedDuePaise: number;
  totalCustomerReceivablesPaise: number;
}

export default function BillingPage() {
  const { confirm } = useConfirm();
  const cachedInv = getCached<{ invoices: Invoice[]; uninvoicedCompleted: UninvoicedOrder[]; summary: BillingSummary }>('/api/invoices');
  const cachedPay = getCached<{ payments: CustomerPayment[] }>('/api/payments');
  const [invoices, setInvoices] = useState<Invoice[]>(cachedInv?.invoices ?? []);
  const [uninvoiced, setUninvoiced] = useState<UninvoicedOrder[]>(cachedInv?.uninvoicedCompleted ?? []);
  const [summary, setSummary] = useState<BillingSummary | null>(cachedInv?.summary ?? null);
  const [payments, setPayments] = useState<CustomerPayment[]>(cachedPay?.payments ?? []);
  const [tab, setTab] = useState<'invoices' | 'uninvoiced' | 'payments'>('invoices');
  const [loading, setLoading] = useState(!cachedInv && !cachedPay);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (force = false) => {
    if (!getCached('/api/invoices')) setLoading(true);
    setError(null);
    try {
      const [invJson, payJson] = await Promise.all([
        fastFetchJson<{ invoices: Invoice[]; uninvoicedCompleted: UninvoicedOrder[]; summary: BillingSummary }>('/api/invoices', { force }),
        fastFetchJson<{ payments: CustomerPayment[] }>('/api/payments', { force }),
      ]);
      setInvoices(invJson.invoices ?? []);
      setUninvoiced(invJson.uninvoicedCompleted ?? []);
      setSummary(invJson.summary ?? null);
      setPayments(payJson.payments ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load billing');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(false);
  }, [load]);

  const totalInvoiced = summary?.totalInvoicedPaise ?? invoices.reduce((s, i) => s + Number(i.total_paise), 0);
  const totalCollected = summary?.totalCollectedPaise ?? payments.reduce((s, p) => s + Number(p.amount_paise), 0);
  const invoicedDue = summary?.invoicedDuePaise ?? invoices.reduce((s, i) => s + Number(i.outstanding_paise ?? 0), 0);
  const uninvoicedDue = summary?.uninvoicedDuePaise ?? 0;
  const totalReceivables = summary?.totalCustomerReceivablesPaise ?? invoicedDue + uninvoicedDue;

  async function handleDeletePayment(p: CustomerPayment) {
    const ok = await confirm({
      title: `Delete payment of ${formatINR(p.amount_paise)}?`,
      description: `Method: ${PAYMENT_METHOD_LABELS[p.method]}. This removes the transaction and logs the deletion in activity history.`,
      confirmLabel: 'Delete Payment',
      tone: 'danger',
    });
    if (!ok) return;
    setError(null);
    const res = await fetch(`/api/payments/${p.id}`, { method: 'DELETE' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || 'Failed to delete payment');
      return;
    }
    await load(true);
  }

  return (
    <div>
      <PageHeader
        title="Billing & Payments"
        description="Distinguishes invoiced revenue, actual cash collected, invoice dues, and un-invoiced completed orders."
        actions={
          <button
            type="button"
            onClick={() => load(true)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        }
      />

      <div className="mb-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200/90 bg-white px-4 py-3.5">
          <div className="text-xs font-medium text-slate-500">Invoiced Revenue</div>
          <div className="mt-0.5 text-xl font-semibold text-[#1a1a2e] tabular-nums">{formatINR(totalInvoiced)}</div>
          <div className="mt-0.5 text-[11px] text-slate-500">{invoices.length} finalized invoice(s)</div>
        </div>

        <div className="rounded-xl border border-slate-200/90 bg-white px-4 py-3.5">
          <div className="text-xs font-medium text-slate-500">Actual Cash Collected</div>
          <div className="mt-0.5 text-xl font-semibold text-flasho-700 tabular-nums">{formatINR(totalCollected)}</div>
          <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
            {summary && summary.uninvoicedCollectedPaise > 0
              ? `Includes ${formatINR(summary.uninvoicedCollectedPaise)} pre-invoice / advance`
              : 'All cash matches ledger'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/90 bg-white px-4 py-3.5">
          <div className="text-xs font-medium text-slate-500">Invoice Outstanding</div>
          <div className="mt-0.5 text-xl font-semibold text-amber-700 tabular-nums">{formatINR(invoicedDue)}</div>
          <div className="mt-0.5 text-[11px] text-slate-500">Due on issued invoices</div>
        </div>

        <div className={`rounded-xl border px-4 py-3.5 ${uninvoicedDue > 0 ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200/90 bg-white'}`}>
          <div className="text-xs font-medium text-slate-600 flex items-center justify-between">
            <span>Un-invoiced Receivables</span>
            {uninvoicedDue > 0 && <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />}
          </div>
          <div className="mt-0.5 text-xl font-semibold text-amber-800 tabular-nums">{formatINR(uninvoicedDue)}</div>
          <div className="mt-0.5 text-[11px] text-slate-600 tabular-nums">
            Total due (all): {formatINR(totalReceivables)}
          </div>
        </div>
      </div>

      <div className="mb-4 flex gap-1 border-b border-slate-200 overflow-x-auto">
        <button
          type="button"
          onClick={() => setTab('invoices')}
          className={`px-3 py-2 text-sm font-medium border-b-2 whitespace-nowrap transition-colors ${
            tab === 'invoices'
              ? 'border-flasho-600 text-flasho-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Invoices ({invoices.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('uninvoiced')}
          className={`px-3 py-2 text-sm font-medium border-b-2 whitespace-nowrap transition-colors ${
            tab === 'uninvoiced'
              ? 'border-flasho-600 text-flasho-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Un-invoiced Completed ({uninvoiced.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('payments')}
          className={`px-3 py-2 text-sm font-medium border-b-2 whitespace-nowrap transition-colors ${
            tab === 'payments'
              ? 'border-flasho-600 text-flasho-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Payment Ledger ({payments.length})
        </button>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => load(true)} />}

      {loading && invoices.length === 0 && payments.length === 0 ? (
        <LoadingState label="Loading billing…" />
      ) : tab === 'invoices' ? (
        invoices.length === 0 ? (
          <EmptyState
            title="No invoices generated yet"
            description="Open a completed order and click Generate Invoice to create a numbered printable invoice."
          />
        ) : (
          <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5 text-left">Invoice #</th>
                    <th className="px-4 py-2.5 text-left">Date</th>
                    <th className="px-4 py-2.5 text-left">Customer</th>
                    <th className="px-4 py-2.5 text-right">Total</th>
                    <th className="px-4 py-2.5 text-right">Collected</th>
                    <th className="px-4 py-2.5 text-right">Due</th>
                    <th className="px-4 py-2.5 text-left">Status</th>
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {invoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <Link href={`/billing/${inv.id}`} className="font-medium text-flasho-700 hover:underline">
                          {inv.invoice_number}
                        </Link>
                        <div className="text-xs text-slate-500">{inv.order_number}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                        {formatDateIST(inv.issue_date)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{inv.customer_name_snapshot}</div>
                        <div className="text-xs text-slate-500">{inv.customer_phone_snapshot}</div>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums font-medium text-slate-900">
                        {formatINR(inv.total_paise)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-emerald-700">
                        {formatINR(inv.collected_paise ?? 0)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-amber-700">
                        {formatINR(inv.outstanding_paise ?? 0)}
                      </td>
                      <td className="px-4 py-3">
                        <PaymentStatusBadge
                          billedPaise={Number(inv.total_paise)}
                          collectedPaise={Number(inv.collected_paise ?? 0)}
                        />
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <Link
                          href={`/billing/${inv.id}`}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-flasho-700"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          View / Share
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : tab === 'uninvoiced' ? (
        uninvoiced.length === 0 ? (
          <EmptyState
            title="All completed orders are invoiced"
            description="No pending un-invoiced completed orders."
          />
        ) : (
          <div className="overflow-hidden rounded-xl border border-amber-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-amber-50/70 text-xs font-medium text-amber-900 border-b border-amber-200">
                  <tr>
                    <th className="px-4 py-2.5 text-left">Order #</th>
                    <th className="px-4 py-2.5 text-left">Customer</th>
                    <th className="px-4 py-2.5 text-left">Service</th>
                    <th className="px-4 py-2.5 text-right">Order Total</th>
                    <th className="px-4 py-2.5 text-right">Collected</th>
                    <th className="px-4 py-2.5 text-right">Receivable Due</th>
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {uninvoiced.map((u) => (
                    <tr key={u.order_id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-medium text-flasho-700 whitespace-nowrap">
                        <Link href={`/orders/${u.order_id}`} className="hover:underline">
                          {u.order_number}
                        </Link>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{u.customer_name}</div>
                        <div className="text-xs text-slate-500">{u.customer_phone}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-700">{u.service_name}</td>
                      <td className="px-4 py-3 text-right tabular-nums font-medium text-slate-900">
                        {formatINR(u.total_paise)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-emerald-700">
                        {formatINR(u.collected_paise)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums font-semibold text-amber-800">
                        {formatINR(u.outstanding_paise)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <Link
                          href={`/orders/${u.order_id}`}
                          className="rounded-md bg-flasho-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-flasho-700"
                        >
                          Open &amp; Invoice
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : payments.length === 0 ? (
        <EmptyState title="No payments recorded yet" description="Record customer payments from any order page." />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-2.5 text-left">Date</th>
                  <th className="px-4 py-2.5 text-left">Order</th>
                  <th className="px-4 py-2.5 text-left">Customer</th>
                  <th className="px-4 py-2.5 text-left">Method</th>
                  <th className="px-4 py-2.5 text-left">Reference</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payments.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{formatDateIST(p.payment_date)}</td>
                    <td className="px-4 py-3">
                      <Link href={`/orders/${p.order_id}`} className="font-medium text-flasho-700 hover:underline">
                        {p.order_number}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-slate-800">{p.customer_name}</td>
                    <td className="px-4 py-3 text-slate-600">
                      {PAYMENT_METHOD_LABELS[p.method]}
                      {p.is_reversal && <span className="ml-1.5 text-xs text-rose-600">(Reversal)</span>}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">{p.reference || '—'}</td>
                    <td
                      className={`px-4 py-3 text-right tabular-nums font-medium ${
                        p.amount_paise < 0 ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    >
                      {formatINR(p.amount_paise)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleDeletePayment(p)}
                        className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100 transition-colors"
                        title="Delete payment"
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
        </div>
      )}
    </div>
  );
}
