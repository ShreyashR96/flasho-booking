'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { Plus, Search, X, Loader2, Trash2 } from 'lucide-react';
import { PageHeader, LoadingState, ErrorBanner, EmptyState } from '@/components/StateBlocks';
import { useConfirm } from '@/components/ConfirmDialog';
import { OrderStatusBadge } from '@/components/StatusBadge';
import { formatINR } from '@/lib/money';
import { formatDateTimeIST } from '@/lib/time';
import { getCached, fastFetchJson } from '@/lib/fast-fetch';
import type { Customer, OrderStatus } from '@/lib/types';

interface CustomerOrder {
  id: string;
  order_number: string;
  service_name_snapshot: string;
  status: OrderStatus;
  scheduled_start: string | null;
  final_total_paise: number;
  collected_paise: number;
  outstanding_paise: number;
}

export default function CustomersPage() {
  const { confirm } = useConfirm();
  const cachedCustomers = getCached<{ customers: Customer[] }>('/api/customers');
  const [customers, setCustomers] = useState<Customer[]>(cachedCustomers?.customers ?? []);
  const [loading, setLoading] = useState(!cachedCustomers);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');

  // Modal state
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Detail drawer
  const [selected, setSelected] = useState<Customer | null>(null);
  const [history, setHistory] = useState<CustomerOrder[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const load = useCallback(async (force = false) => {
    const url = `/api/customers${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`;
    if (!getCached(url)) setLoading(true);
    setError(null);
    try {
      const json = await fastFetchJson<{ customers: Customer[] }>(url, { force });
      setCustomers(json.customers ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load customers');
    } finally {
      setLoading(false);
    }
  }, [q]);

  useEffect(() => {
    if (!q.trim() && getCached('/api/customers')) {
      load(false);
      return;
    }
    const t = setTimeout(() => load(false), 180);
    return () => clearTimeout(t);
  }, [load, q]);

  function openNew() {
    setEditing(null);
    setName('');
    setPhone('');
    setAddress('');
    setNotes('');
    setFormError(null);
    setShowForm(true);
  }

  function openEdit(c: Customer) {
    setEditing(c);
    setName(c.name);
    setPhone(c.phone);
    setAddress(c.address);
    setNotes(c.notes);
    setFormError(null);
    setShowForm(true);
  }

  async function openHistory(c: Customer) {
    setSelected(c);
    setHistoryLoading(true);
    try {
      const res = await fetch(`/api/customers/${c.id}`, { cache: 'no-store' });
      const json = await res.json();
      setHistory(json.orders ?? []);
    } finally {
      setHistoryLoading(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      const url = editing ? `/api/customers/${editing.id}` : '/api/customers';
      const method = editing ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, phone, address, notes }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Save failed');
      setShowForm(false);
      await load(true);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save customer');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(c: Customer) {
    const ok = await confirm({
      title: `Delete customer "${c.name}"?`,
      description: `Phone: ${c.phone}. Customers with existing orders cannot be deleted until their orders are removed.`,
      confirmLabel: 'Delete Customer',
      tone: 'danger',
    });
    if (!ok) return;
    setError(null);
    const res = await fetch(`/api/customers/${c.id}`, { method: 'DELETE' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || 'Failed to delete customer');
      return;
    }
    await load(true);
  }

  return (
    <div>
      <PageHeader
        title="Customers"
        description="Searchable directory with duplicate phone protection and service history."
        actions={
          <button
            type="button"
            onClick={openNew}
            className="inline-flex items-center gap-1.5 rounded-md bg-flasho-600 px-3 py-2 text-sm font-medium text-white hover:bg-flasho-700"
          >
            <Plus className="h-4 w-4" />
            Add Customer
          </button>
        }
      />

      <div className="mb-4 max-w-md relative">
        <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
        <input
          type="text"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search by name or phone number…"
          className="w-full rounded-md border border-slate-300 bg-white pl-8 pr-3 py-2 text-sm focus:border-flasho-500 focus:outline-none focus:ring-1 focus:ring-flasho-500"
        />
      </div>

      {error && <ErrorBanner message={error} onRetry={() => load(true)} />}
      {loading && customers.length === 0 ? (
        <LoadingState label="Loading customers…" />
      ) : customers.length === 0 ? (
        <EmptyState
          title="No customers found"
          description="Add a customer or create a new order to save one automatically."
        />
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-2.5 text-left">Customer</th>
                  <th className="px-4 py-2.5 text-left">Phone</th>
                  <th className="px-4 py-2.5 text-left">Address</th>
                  <th className="px-4 py-2.5 text-right">Jobs</th>
                  <th className="px-4 py-2.5 text-right">Total Billed</th>
                  <th className="px-4 py-2.5 text-right">Due</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customers.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium text-slate-900">{c.name}</td>
                    <td className="px-4 py-3 text-slate-600 whitespace-nowrap tabular-nums">{c.phone}</td>
                    <td className="px-4 py-3 text-slate-600 max-w-xs truncate">{c.address || '—'}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-700">{c.order_count ?? 0}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-800">
                      {formatINR(c.total_billed_paise ?? 0)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {(c.outstanding_paise ?? 0) > 0 ? (
                        <span className="font-medium text-amber-700">{formatINR(c.outstanding_paise ?? 0)}</span>
                      ) : (
                        <span className="text-slate-400">₹0</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openHistory(c)}
                          className="inline-flex items-center rounded-md border border-flasho-200 bg-flasho-50 px-2.5 py-1 text-xs font-medium text-flasho-700 hover:bg-flasho-100 transition-colors"
                        >
                          History
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(c)}
                          className="inline-flex items-center rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(c)}
                          className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100 transition-colors"
                          title="Delete customer"
                        >
                          <Trash2 className="h-3 w-3" />
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add/Edit Modal */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4">
          <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-slate-900">
                {editing ? 'Edit Customer' : 'Add Customer'}
              </h2>
              <button type="button" onClick={() => setShowForm(false)} className="text-slate-400 hover:text-slate-600">
                <X className="h-4 w-4" />
              </button>
            </div>
            {formError && <ErrorBanner message={formError} />}
            <form onSubmit={handleSave} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Phone *</label>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Address</label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center rounded-md bg-flasho-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-flasho-700"
                >
                  {saving && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* History Drawer */}
      {selected && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/30">
          <div className="w-full max-w-lg bg-white h-full border-l border-slate-200 flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">{selected.name}</h2>
                <p className="text-xs text-slate-500">{selected.phone}</p>
              </div>
              <button type="button" onClick={() => setSelected(null)} className="text-slate-400 hover:text-slate-600">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5">
              {selected.address && (
                <p className="mb-4 text-xs text-slate-600 bg-slate-50 rounded-md p-3">{selected.address}</p>
              )}
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-3">
                Service History
              </h3>
              {historyLoading ? (
                <LoadingState label="Loading history…" />
              ) : history.length === 0 ? (
                <p className="text-sm text-slate-500">No orders yet for this customer.</p>
              ) : (
                <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
                  {history.map((h) => (
                    <li key={h.id} className="p-3 text-sm">
                      <div className="flex items-center justify-between">
                        <Link
                          href={`/orders/${h.id}`}
                          className="font-medium text-flasho-700 hover:underline"
                        >
                          {h.order_number} · {h.service_name_snapshot}
                        </Link>
                        <OrderStatusBadge status={h.status} />
                      </div>
                      <div className="mt-1 flex items-center justify-between text-xs text-slate-500">
                        <span>{h.scheduled_start ? formatDateTimeIST(h.scheduled_start) : 'Unscheduled'}</span>
                        <span className="tabular-nums font-medium text-slate-700">
                          {formatINR(h.final_total_paise)}
                        </span>
                      </div>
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
