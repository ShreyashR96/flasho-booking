'use client';

import { useEffect, useState, useCallback } from 'react';
import { Plus, Search, X, Loader2, Archive, RotateCcw, Trash2 } from 'lucide-react';
import { PageHeader, LoadingState, ErrorBanner, EmptyState } from '@/components/StateBlocks';
import { useConfirm } from '@/components/ConfirmDialog';
import { WorkerAvailabilityBadge } from '@/components/StatusBadge';
import { formatINR } from '@/lib/money';
import { todayIST } from '@/lib/time';
import { getCached, fastFetchJson } from '@/lib/fast-fetch';
import type { ServiceItem, Worker } from '@/lib/types';

export default function WorkersPage() {
  const { confirm } = useConfirm();
  const cachedW = getCached<{ workers: Worker[] }>('/api/workers');
  const cachedS = getCached<{ services: ServiceItem[] }>('/api/services');
  const [workers, setWorkers] = useState<Worker[]>(cachedW?.workers ?? []);
  const [services, setServices] = useState<ServiceItem[]>(cachedS?.services ?? []);
  const [loading, setLoading] = useState(!cachedW);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);

  // Modal state
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Worker | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [area, setArea] = useState('');
  const [joiningDate, setJoiningDate] = useState(todayIST());
  const [notes, setNotes] = useState('');
  const [active, setActive] = useState(true);
  const [serviceIds, setServiceIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async (force = false) => {
    const params = new URLSearchParams();
    if (includeArchived) params.set('include_archived', 'true');
    if (q.trim()) params.set('q', q.trim());
    const wUrl = `/api/workers${params.toString() ? `?${params.toString()}` : ''}`;
    if (!getCached(wUrl)) setLoading(true);
    setError(null);
    try {
      const [wJson, sJson] = await Promise.all([
        fastFetchJson<{ workers: Worker[] }>(wUrl, { force }),
        fastFetchJson<{ services: ServiceItem[] }>('/api/services', { force }),
      ]);
      setWorkers(wJson.workers ?? []);
      setServices(sJson.services ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load workers');
    } finally {
      setLoading(false);
    }
  }, [q, includeArchived]);

  useEffect(() => {
    if (!q.trim() && !includeArchived && getCached('/api/workers')) {
      load(false);
      return;
    }
    const t = setTimeout(() => load(false), 180);
    return () => clearTimeout(t);
  }, [load, q, includeArchived]);

  function openNew() {
    setEditing(null);
    setName('');
    setPhone('');
    setArea('');
    setJoiningDate(todayIST());
    setNotes('');
    setActive(true);
    setServiceIds([]);
    setFormError(null);
    setShowForm(true);
  }

  function openEdit(w: Worker) {
    setEditing(w);
    setName(w.name);
    setPhone(w.phone);
    setArea(w.area);
    setJoiningDate(w.joining_date || todayIST());
    setNotes(w.notes);
    setActive(w.active);
    setServiceIds(w.service_ids ?? []);
    setFormError(null);
    setShowForm(true);
  }

  function toggleSkill(id: string) {
    setServiceIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      const url = editing ? `/api/workers/${editing.id}` : '/api/workers';
      const method = editing ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, phone, area, joining_date: joiningDate, notes, active, service_ids: serviceIds }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Save failed');
      setShowForm(false);
      await load(true);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save worker');
    } finally {
      setSaving(false);
    }
  }

  async function handleArchiveToggle(w: Worker) {
    const isArchived = Boolean(w.archived_at);
    const res = await fetch(`/api/workers/${w.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(isArchived ? { restore: true } : { archive: true }),
    });
    if (res.ok) await load();
  }

  async function handleDelete(w: Worker) {
    const ok = await confirm({
      title: `Delete worker "${w.name}"?`,
      description:
        'This will permanently delete this worker AND all of their linked orders, invoices, customer payments, and settlements. This action cannot be undone.',
      confirmLabel: 'Delete Worker & Data',
      tone: 'danger',
    });
    if (!ok) return;
    setError(null);
    const res = await fetch(`/api/workers/${w.id}`, { method: 'DELETE' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || 'Failed to delete worker');
      return;
    }
    await load(true);
  }

  return (
    <div>
      <PageHeader
        title="Workers"
        description="Manage technicians, skills, live availability, and payable balances. Archived records are preserved."
        actions={
          <button
            type="button"
            onClick={openNew}
            className="inline-flex items-center gap-1.5 rounded-md bg-flasho-600 px-3 py-2 text-sm font-medium text-white hover:bg-flasho-700"
          >
            <Plus className="h-4 w-4" />
            Add Worker
          </button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name, phone, area, skill…"
            className="w-full rounded-md border border-slate-300 bg-white pl-8 pr-3 py-2 text-sm focus:border-flasho-500 focus:outline-none"
          />
        </div>
        <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
          <input
            type="checkbox"
            checked={includeArchived}
            onChange={(e) => setIncludeArchived(e.target.checked)}
            className="rounded border-slate-300 text-flasho-600 focus:ring-flasho-500"
          />
          Show archived
        </label>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => load(true)} />}
      {loading && workers.length === 0 ? (
        <LoadingState label="Loading workers…" />
      ) : workers.length === 0 ? (
        <EmptyState title="No workers found" description="Add your first technician to start assigning orders." />
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-2.5 text-left">Worker</th>
                  <th className="px-4 py-2.5 text-left">Area</th>
                  <th className="px-4 py-2.5 text-left">Skills</th>
                  <th className="px-4 py-2.5 text-left">Availability</th>
                  <th className="px-4 py-2.5 text-right">Jobs</th>
                  <th className="px-4 py-2.5 text-right">Pending Payable</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {workers.map((w) => (
                  <tr key={w.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{w.name}</div>
                      <div className="text-xs text-slate-500 tabular-nums">{w.phone}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{w.area || '—'}</td>
                    <td className="px-4 py-3 text-xs text-slate-600 max-w-xs">
                      {w.service_names && w.service_names.length > 0 ? w.service_names.join(', ') : '—'}
                    </td>
                    <td className="px-4 py-3">
                      <WorkerAvailabilityBadge status={w.availability_status ?? 'available'} />
                    </td>
                    <td className="px-4 py-3 text-right text-xs text-slate-600 tabular-nums">
                      <div>{w.completed_jobs_count ?? 0} done</div>
                      <div className="text-slate-400">{w.active_jobs_count ?? 0} active</div>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {(w.pending_payable_paise ?? 0) > 0 ? (
                        <span className="font-medium text-rose-700">
                          {formatINR(w.pending_payable_paise ?? 0)}
                        </span>
                      ) : (
                        <span className="text-slate-400">₹0</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {!w.archived_at && (
                          <button
                            type="button"
                            onClick={() => openEdit(w)}
                            className="inline-flex items-center rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                          >
                            Edit
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleArchiveToggle(w)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 transition-colors"
                        >
                          {w.archived_at ? (
                            <>
                              <RotateCcw className="h-3 w-3" /> Restore
                            </>
                          ) : (
                            <>
                              <Archive className="h-3 w-3" /> Archive
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(w)}
                          className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100 transition-colors"
                          title="Delete worker and all linked work"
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

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-slate-900">
                {editing ? 'Edit Worker' : 'Add Worker'}
              </h2>
              <button type="button" onClick={() => setShowForm(false)} className="text-slate-400 hover:text-slate-600">
                <X className="h-4 w-4" />
              </button>
            </div>
            {formError && <ErrorBanner message={formError} />}
            <form onSubmit={handleSave} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                  <label className="block text-xs font-medium text-slate-700 mb-1">Area</label>
                  <input
                    type="text"
                    value={area}
                    onChange={(e) => setArea(e.target.value)}
                    placeholder="e.g. Andheri West"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Joining Date</label>
                  <input
                    type="date"
                    value={joiningDate}
                    onChange={(e) => setJoiningDate(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Skills / Services</label>
                {services.length === 0 ? (
                  <p className="text-xs text-slate-500">Add services first to assign skills.</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto rounded-md border border-slate-200 p-2.5">
                    {services.map((s) => (
                      <label key={s.id} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={serviceIds.includes(s.id)}
                          onChange={() => toggleSkill(s.id)}
                          className="rounded border-slate-300 text-flasho-600 focus:ring-flasho-500"
                        />
                        <span>{s.name}</span>
                      </label>
                    ))}
                  </div>
                )}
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

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                  className="rounded border-slate-300 text-flasho-600 focus:ring-flasho-500"
                />
                Active (available for assignment)
              </label>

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
    </div>
  );
}
