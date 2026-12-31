'use client';

import { useEffect, useState, useCallback } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Printer, MessageCircle, Info } from 'lucide-react';
import { LoadingState, ErrorBanner } from '@/components/StateBlocks';
import { formatINR } from '@/lib/money';
import { toWhatsAppPhone } from '@/lib/phone';
import { formatDateIST } from '@/lib/time';
import { PAYMENT_METHOD_LABELS, type CustomerPayment, type Invoice } from '@/lib/types';

export default function InvoicePrintPage() {
  const { id } = useParams<{ id: string }>();
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [payments, setPayments] = useState<CustomerPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [waNotice, setWaNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    let lastErr: unknown = null;
    // Retry once on transient network / cold-start fetch errors
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(`/api/invoices/${id}`, { cache: 'no-store' });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || `Failed to load invoice (${res.status})`);
        setInvoice(json.invoice);
        setPayments(json.payments ?? []);
        setLoading(false);
        return;
      } catch (err) {
        lastErr = err;
        if (attempt === 0) await new Promise((r) => setTimeout(r, 350));
      }
    }
    setError(
      lastErr instanceof Error
        ? `${lastErr.message}. Check your connection and click Retry.`
        : 'Unable to load invoice.'
    );
    setLoading(false);
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  function handleWhatsAppDraft() {
    if (!invoice) return;
    const phone = toWhatsAppPhone(invoice.customer_phone_snapshot);
    const businessName =
      invoice.store_name_snapshot === 'Flasho Operations'
        ? 'Flasho Services'
        : invoice.store_name_snapshot || 'Flasho Services';
    const message = [
      `Hello ${invoice.customer_name_snapshot},`,
      `Here are your invoice details from ${businessName}:`,
      ``,
      `Invoice #: ${invoice.invoice_number}`,
      `Order #: ${invoice.order_number ?? '—'}`,
      `Date: ${formatDateIST(invoice.issue_date)}`,
      `Total: ${formatINR(invoice.total_paise)}`,
      `Paid: ${formatINR(invoice.collected_paise ?? 0)}`,
      `Balance Due: ${formatINR(invoice.outstanding_paise ?? 0)}`,
      ``,
      `Thank you for choosing ${businessName}!`,
    ].join('\n');

    setWaNotice(
      'WhatsApp draft opened in a new tab. To share the PDF copy, click "Download / Save PDF" above and attach the saved file manually (no public link is exposed).'
    );
    const waUrl = `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
  }

  if (loading) return <LoadingState label="Loading invoice…" />;
  if (error || !invoice) {
    return (
      <div className="max-w-3xl mx-auto">
        <div className="mb-4">
          <Link href="/billing" className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800">
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Billing
          </Link>
        </div>
        <ErrorBanner message={error || 'Invoice not found'} onRetry={load} />
      </div>
    );
  }

  const displayStoreName =
    invoice.store_name_snapshot === 'Flasho Operations'
      ? 'Flasho Services'
      : invoice.store_name_snapshot || 'Flasho Services';

  return (
    <div className="max-w-3xl mx-auto">
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link href="/billing" className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800">
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Billing
        </Link>
        <div className="flex flex-wrap gap-2">
          <Link
            href={`/orders/${invoice.order_id}`}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Open Order
          </Link>
          <button
            type="button"
            onClick={handleWhatsAppDraft}
            className="inline-flex items-center gap-1.5 rounded-lg border border-flasho-300 bg-flasho-50 px-3 py-1.5 text-xs font-medium text-flasho-800 hover:bg-flasho-100"
          >
            <MessageCircle className="h-3.5 w-3.5" />
            WhatsApp Draft
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-flasho-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-flasho-700"
          >
            <Printer className="h-3.5 w-3.5" />
            Download / Save PDF
          </button>
        </div>
      </div>

      {waNotice && (
        <div className="no-print mb-4 flex items-start gap-2 rounded-lg border border-flasho-200 bg-flasho-50 px-3.5 py-2.5 text-xs text-flasho-900">
          <Info className="h-4 w-4 shrink-0 text-flasho-600 mt-0.5" />
          <span>{waNotice}</span>
        </div>
      )}

      <div className="print-sheet rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="h-1.5 bg-flasho-600" />
        <div className="p-8">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 border-b border-slate-200 pb-6">
            <div>
              <img
                src="/flasho-logo.png"
                alt="Flasho Services"
                className="h-9 w-auto object-contain mb-2"
              />
              <h1 className="text-base font-bold text-[#1a1a2e]">{displayStoreName}</h1>
              {invoice.store_contact_snapshot && (
                <p className="text-xs text-slate-600 mt-1">{invoice.store_contact_snapshot}</p>
              )}
              {invoice.store_address_snapshot && (
                <p className="text-xs text-slate-500 mt-0.5 max-w-sm">{invoice.store_address_snapshot}</p>
              )}
              {invoice.gst_enabled_snapshot && invoice.gst_number_snapshot && (
                <p className="text-xs text-slate-600 mt-1">GSTIN: {invoice.gst_number_snapshot}</p>
              )}
            </div>
            <div className="sm:text-right">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">Invoice</div>
              <div className="text-lg font-bold text-[#1a1a2e] tabular-nums">{invoice.invoice_number}</div>
              <div className="text-xs text-slate-500 mt-1">Date: {formatDateIST(invoice.issue_date)}</div>
              {invoice.order_number && (
                <div className="text-xs text-slate-500">Order: {invoice.order_number}</div>
              )}
            </div>
          </div>

          <div className="py-5 border-b border-slate-100">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1">Bill To</div>
            <div className="text-sm font-semibold text-[#1a1a2e]">{invoice.customer_name_snapshot}</div>
            <div className="text-xs text-slate-600">{invoice.customer_phone_snapshot}</div>
            <div className="text-xs text-slate-600 mt-0.5">{invoice.customer_address_snapshot}</div>
          </div>

          <table className="w-full text-sm my-6">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500 uppercase">
                <th className="py-2 text-left">Description</th>
                <th className="py-2 text-right w-20">Qty</th>
                <th className="py-2 text-right w-28">Unit Price</th>
                <th className="py-2 text-right w-28">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(invoice.lines ?? []).map((line, i) => (
                <tr key={line.id ?? i}>
                  <td className="py-3 text-slate-800">{line.description}</td>
                  <td className="py-3 text-right tabular-nums text-slate-600">{Number(line.quantity)}</td>
                  <td className="py-3 text-right tabular-nums text-slate-600">
                    {formatINR(line.unit_price_paise)}
                  </td>
                  <td className="py-3 text-right tabular-nums font-medium text-[#1a1a2e]">
                    {formatINR(line.line_total_paise)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="flex justify-end border-t border-slate-200 pt-4">
            <div className="w-64 space-y-1.5 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="tabular-nums">{formatINR(invoice.subtotal_paise)}</span>
              </div>
              {invoice.gst_enabled_snapshot && invoice.gst_paise > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>GST ({(invoice.gst_rate_bps_snapshot / 100).toFixed(2).replace(/\.?0+$/, '')}%)</span>
                  <span className="tabular-nums">{formatINR(invoice.gst_paise)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-bold text-[#1a1a2e]">
                <span>Total</span>
                <span className="tabular-nums">{formatINR(invoice.total_paise)}</span>
              </div>
              <div className="flex justify-between text-xs text-emerald-700 pt-1">
                <span>Paid</span>
                <span className="tabular-nums">{formatINR(invoice.collected_paise ?? 0)}</span>
              </div>
              <div className="flex justify-between text-xs font-semibold text-amber-700">
                <span>Balance Due</span>
                <span className="tabular-nums">{formatINR(invoice.outstanding_paise ?? 0)}</span>
              </div>
            </div>
          </div>

          {payments.length > 0 && (
            <div className="mt-8 pt-5 border-t border-slate-100">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                Payment History
              </div>
              <ul className="space-y-1 text-xs text-slate-600">
                {payments.map((p) => (
                  <li key={p.id} className="flex justify-between">
                    <span>
                      {formatDateIST(p.payment_date)} · {PAYMENT_METHOD_LABELS[p.method]}
                      {p.reference ? ` (${p.reference})` : ''}
                      {p.is_reversal ? ' [Reversal]' : ''}
                    </span>
                    <span className="tabular-nums font-medium">{formatINR(p.amount_paise)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {invoice.notes && (
            <div className="mt-6 text-xs text-slate-500 border-t border-slate-100 pt-4">
              <span className="font-medium text-slate-700">Notes:</span> {invoice.notes}
            </div>
          )}

          <p className="mt-8 text-center text-[11px] text-slate-400">
            Thank you for choosing {displayStoreName}.
          </p>
        </div>
      </div>
    </div>
  );
}
