'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, LogOut, CheckCircle2, Trash2, AlertTriangle, X } from 'lucide-react';
import { PageHeader, LoadingState, ErrorBanner } from '@/components/StateBlocks';
import { createClient } from '@/lib/supabase/client';
import { invalidateCache } from '@/lib/fast-fetch';
import { paiseToRupeeInput, parsePercentToBps, parseRupeesToPaise, type CommissionType } from '@/lib/money';
import type { AppSettings } from '@/lib/types';

export default function SettingsPage() {
  const router = useRouter();
  const [adminEmail, setAdminEmail] = useState('');
  const [storeName, setStoreName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [storeAddress, setStoreAddress] = useState('');
  const [commType, setCommType] = useState<CommissionType>('percent');
  const [commInput, setCommInput] = useState('20');
  const [invoicePrefix, setInvoicePrefix] = useState('FLO');
  const [nextInvoiceNumber, setNextInvoiceNumber] = useState(1001);
  const [gstEnabled, setGstEnabled] = useState(false);
  const [gstRateInput, setGstRateInput] = useState('18');
  const [gstNumber, setGstNumber] = useState('');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  // Danger zone reset modal
  const [showResetModal, setShowResetModal] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetDone, setResetDone] = useState(false);

  useEffect(() => {
    fetch('/api/settings', { cache: 'no-store' })
      .then((r) => r.json().then((j) => ({ ok: r.ok, j })))
      .then(({ ok, j }) => {
        if (!ok) throw new Error(j.error || 'Failed to load settings');
        const st: AppSettings = j.settings;
        setAdminEmail(j.adminEmail || '');
        setStoreName(st.store_name);
        setContactPhone(st.contact_phone);
        setContactEmail(st.contact_email);
        setStoreAddress(st.store_address);
        setCommType(st.default_commission_type);
        setCommInput(
          st.default_commission_type === 'percent'
            ? String(st.default_commission_value / 100)
            : paiseToRupeeInput(st.default_commission_value)
        );
        setInvoicePrefix(st.invoice_prefix);
        setNextInvoiceNumber(st.next_invoice_number);
        setGstEnabled(st.gst_enabled);
        setGstRateInput(String(st.gst_rate_bps / 100));
        setGstNumber(st.gst_number);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load settings'))
      .finally(() => setLoading(false));
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);

    const commVal = commType === 'percent' ? parsePercentToBps(commInput) : parseRupeesToPaise(commInput);
    if (commVal == null) {
      setError('Enter a valid default commission value.');
      return;
    }
    const gstBps = gstEnabled ? parsePercentToBps(gstRateInput) ?? 0 : 0;

    setSaving(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          store_name: storeName.trim(),
          contact_phone: contactPhone.trim(),
          contact_email: contactEmail.trim(),
          store_address: storeAddress.trim(),
          default_commission_type: commType,
          default_commission_value: commVal,
          invoice_prefix: invoicePrefix.trim().toUpperCase(),
          next_invoice_number: Number(nextInvoiceNumber),
          gst_enabled: gstEnabled,
          gst_rate_bps: gstBps,
          gst_number: gstNumber.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to save settings');
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save settings');
    } finally {
      setSaving(false);
    }
  }

  async function handleLogout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push('/login');
    router.refresh();
  }

  async function handleResetAllData(e: React.FormEvent) {
    e.preventDefault();
    setResetError(null);
    setResetting(true);
    try {
      const res = await fetch('/api/settings/reset-data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmation: resetConfirmText.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to reset database');
      invalidateCache();
      setNextInvoiceNumber(1001);
      setShowResetModal(false);
      setResetConfirmText('');
      setResetDone(true);
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Unable to clear database');
    } finally {
      setResetting(false);
    }
  }

  if (loading) return <LoadingState label="Loading settings…" />;

  return (
    <div className="max-w-2xl">
      <PageHeader
        title="Settings"
        description="Store details, default commission, invoice numbering, and optional GST configuration."
      />

      {error && <ErrorBanner message={error} />}
      {saved && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          Settings saved.
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-5 rounded-lg border border-slate-200 bg-white p-5 sm:p-6">
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-900">Store Profile</h2>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Store / Business Name</label>
            <input
              type="text"
              required
              value={storeName}
              onChange={(e) => setStoreName(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Contact Phone</label>
              <input
                type="text"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Contact Email</label>
              <input
                type="email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Business Address</label>
            <textarea
              rows={2}
              value={storeAddress}
              onChange={(e) => setStoreAddress(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </section>

        <hr className="border-slate-100" />

        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-900">Default Commission</h2>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Type</label>
              <select
                value={commType}
                onChange={(e) => setCommType(e.target.value as CommissionType)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="percent">Percentage (%)</option>
                <option value="fixed">Fixed (₹)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {commType === 'percent' ? 'Percent (%)' : 'Fixed Amount (₹)'}
              </label>
              <input
                type="text"
                required
                value={commInput}
                onChange={(e) => setCommInput(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>
          </div>
        </section>

        <hr className="border-slate-100" />

        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-900">Invoice Numbering &amp; Tax</h2>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Invoice Prefix</label>
              <input
                type="text"
                required
                value={invoicePrefix}
                onChange={(e) => setInvoicePrefix(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono uppercase"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Next Invoice Number</label>
              <input
                type="number"
                min={1}
                required
                value={nextInvoiceNumber}
                onChange={(e) => setNextInvoiceNumber(Number(e.target.value))}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={gstEnabled}
              onChange={(e) => setGstEnabled(e.target.checked)}
              className="rounded border-slate-300 text-flasho-600 focus:ring-flasho-500"
            />
            Apply GST automatically on new invoices (off by default)
          </label>

          {gstEnabled && (
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">GST Rate (%)</label>
                <input
                  type="text"
                  value={gstRateInput}
                  onChange={(e) => setGstRateInput(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">GSTIN</label>
                <input
                  type="text"
                  value={gstNumber}
                  onChange={(e) => setGstNumber(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono uppercase"
                />
              </div>
            </div>
          )}
        </section>

        <div className="flex justify-end pt-3 border-t border-slate-100">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center rounded-md bg-flasho-600 px-4 py-2 text-sm font-medium text-white hover:bg-flasho-700 disabled:opacity-60"
          >
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Save Settings
          </button>
        </div>
      </form>

      <div className="mt-5 flex items-center justify-between rounded-lg border border-slate-200 bg-white px-5 py-4">
        <div>
          <div className="text-xs font-medium text-slate-500">Signed in as</div>
          <div className="text-sm font-medium text-slate-900">{adminEmail || 'Authorized Admin'}</div>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <LogOut className="h-4 w-4" />
          Sign out
        </button>
      </div>

      {resetDone && (
        <div className="mt-5 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          All business data has been cleared and document counters reset to 1001. Your admin login is still active.
        </div>
      )}

      {/* Danger Zone: Delete Whole Data */}
      <div className="mt-6 rounded-xl border border-rose-200 bg-rose-50/40 p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-rose-900 flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 text-rose-600" />
              Danger Zone — Delete Whole Data
            </h2>
            <p className="mt-1 text-xs text-rose-800/80 max-w-lg">
              Permanently deletes all orders, invoices, payments, settlements, customers, workers,
              services, categories, and activity logs, and resets document counters. Your admin
              login and store branding are preserved.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setResetError(null);
              setResetConfirmText('');
              setShowResetModal(true);
            }}
            className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete All Data
          </button>
        </div>
      </div>

      {showResetModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-xl border border-rose-200 bg-white p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-semibold text-rose-900 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-rose-600" />
                Confirm Full Database Reset
              </h3>
              <button
                type="button"
                onClick={() => setShowResetModal(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 mb-3">
              This will permanently erase <strong>every</strong> order, invoice, payment, settlement,
              customer, worker, service, and category from Supabase. This action cannot be undone.
            </p>
            {resetError && <ErrorBanner message={resetError} />}
            <form onSubmit={handleResetAllData} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Type <code className="font-mono font-bold text-rose-700">DELETE ALL DATA</code> to confirm
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={resetConfirmText}
                  onChange={(e) => setResetConfirmText(e.target.value)}
                  placeholder="DELETE ALL DATA"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowResetModal(false)}
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={resetting || resetConfirmText.trim() !== 'DELETE ALL DATA'}
                  className="inline-flex items-center gap-1.5 rounded-md bg-rose-600 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-rose-700 disabled:opacity-50"
                >
                  {resetting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Delete Whole Database
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
