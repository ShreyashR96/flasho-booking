'use client';

import { useEffect, useState, useCallback } from 'react';
import { Plus, X, Loader2, Archive, RotateCcw, Trash2 } from 'lucide-react';
import { PageHeader, LoadingState, ErrorBanner, EmptyState } from '@/components/StateBlocks';
import { useConfirm } from '@/components/ConfirmDialog';
import {
  formatCommissionRule,
  formatINR,
  paiseToRupeeInput,
  parsePercentToBps,
  parseRupeesToPaise,
  type CommissionType,
} from '@/lib/money';
import type { ServiceCategory, ServiceItem } from '@/lib/types';
import { getCached, fastFetchJson } from '@/lib/fast-fetch';

export default function ServicesPage() {
  const { confirm } = useConfirm();
  const cachedSvc = getCached<{ categories: ServiceCategory[]; services: ServiceItem[] }>('/api/services');
  const [categories, setCategories] = useState<ServiceCategory[]>(cachedSvc?.categories ?? []);
  const [services, setServices] = useState<ServiceItem[]>(cachedSvc?.services ?? []);
  const [loading, setLoading] = useState(!cachedSvc);
  const [error, setError] = useState<string | null>(null);
  const [includeArchived, setIncludeArchived] = useState(false);

  // Category quick-add
  const [newCat, setNewCat] = useState('');
  const [catSaving, setCatSaving] = useState(false);

  // Service modal
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<ServiceItem | null>(null);
  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [description, setDescription] = useState('');
  const [priceInput, setPriceInput] = useState('');
  const [commType, setCommType] = useState<CommissionType | ''>('');
  const [commInput, setCommInput] = useState('');
  const [durationMins, setDurationMins] = useState(60);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async (force = false) => {
    const url = `/api/services${includeArchived ? '?include_archived=true' : ''}`;
    if (!getCached(url)) setLoading(true);
    setError(null);
    try {
      const json = await fastFetchJson<{ categories: ServiceCategory[]; services: ServiceItem[] }>(url, { force });
      setCategories(json.categories ?? []);
      setServices(json.services ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load services');
    } finally {
      setLoading(false);
    }
  }, [includeArchived]);

  useEffect(() => {
    load(false);
  }, [load]);

  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!newCat.trim()) return;
    setCatSaving(true);
    try {
      const res = await fetch('/api/services', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'category', name: newCat.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to add category');
      setNewCat('');
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add category');
    } finally {
      setCatSaving(false);
    }
  }

  function openNew() {
    setEditing(null);
    setName('');
    setCategoryId(categories[0]?.id ?? '');
    setDescription('');
    setPriceInput('');
    setCommType('');
    setCommInput('');
    setDurationMins(60);
    setFormError(null);
    setShowForm(true);
  }

  function openEdit(s: ServiceItem) {
    setEditing(s);
    setName(s.name);
    setCategoryId(s.category_id ?? '');
    setDescription(s.description);
    setPriceInput(paiseToRupeeInput(s.default_price_paise));
    setCommType(s.default_commission_type ?? '');
    setCommInput(
      s.default_commission_type === 'percent' && s.default_commission_value != null
        ? String(s.default_commission_value / 100)
        : s.default_commission_type === 'fixed' && s.default_commission_value != null
        ? paiseToRupeeInput(s.default_commission_value)
        : ''
    );
    setDurationMins(s.default_duration_mins || 60);
    setFormError(null);
    setShowForm(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    const pricePaise = priceInput.trim() ? parseRupeesToPaise(priceInput) : null;
    if (priceInput.trim() && pricePaise == null) {
      setFormError('Enter a valid default price in INR.');
      return;
    }

    let commVal: number | null = null;
    if (commType) {
      commVal = commType === 'percent' ? parsePercentToBps(commInput) : parseRupeesToPaise(commInput);
      if (commVal == null) {
        setFormError('Enter a valid default commission value.');
        return;
      }
    }

    setSaving(true);
    try {
      const url = editing ? `/api/services/${editing.id}` : '/api/services';
      const method = editing ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          category_id: categoryId || null,
          description: description.trim(),
          default_price_paise: pricePaise,
          default_commission_type: commType || null,
          default_commission_value: commVal,
          default_duration_mins: Number(durationMins) || 60,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Save failed');
      setShowForm(false);
      await load(true);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save service');
    } finally {
      setSaving(false);
    }
  }

  async function handleArchiveToggle(s: ServiceItem) {
    const res = await fetch(`/api/services/${s.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(s.archived_at ? { restore: true } : { archive: true }),
    });
    if (res.ok) await load();
  }

  async function handleDeleteCategory(c: ServiceCategory) {
    const ok = await confirm({
      title: `Delete category "${c.name}"?`,
      description: 'Services inside this category will not be deleted; they will simply become uncategorized.',
      confirmLabel: 'Delete Category',
      tone: 'danger',
    });
    if (!ok) return;
    setError(null);
    const res = await fetch(`/api/services/categories/${c.id}`, { method: 'DELETE' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || 'Failed to delete category');
      return;
    }
    await load(true);
  }

  async function handleDeleteService(s: ServiceItem) {
    const ok = await confirm({
      title: `Delete service "${s.name}"?`,
      description: 'Services already linked to historical orders cannot be deleted — archive them instead.',
      confirmLabel: 'Delete Service',
      tone: 'danger',
    });
    if (!ok) return;
    setError(null);
    const res = await fetch(`/api/services/${s.id}`, { method: 'DELETE' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || 'Failed to delete service');
      return;
    }
    await load(true);
  }

  return (
    <div>
      <PageHeader
        title="Services"
        description="Manage categories, optional default prices, and commission rules. Changes never alter past orders."
        actions={
          <button
            type="button"
            onClick={openNew}
            className="inline-flex items-center gap-1.5 rounded-md bg-flasho-600 px-3 py-2 text-sm font-medium text-white hover:bg-flasho-700"
          >
            <Plus className="h-4 w-4" />
            Add Service
          </button>
        }
      />

      {/* Categories strip */}
      <div className="mb-5 rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-500 mr-1">Categories:</span>
            {categories.map((c) => (
              <span
                key={c.id}
                className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 pl-2.5 pr-1.5 py-0.5 text-xs font-medium text-slate-700"
              >
                {c.name}
                <button
                  type="button"
                  onClick={() => handleDeleteCategory(c)}
                  className="rounded-full p-0.5 text-slate-400 hover:bg-rose-100 hover:text-rose-700"
                  title={`Delete ${c.name}`}
                  aria-label={`Delete category ${c.name}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
            {categories.length === 0 && <span className="text-xs text-slate-400">None yet</span>}
          </div>
          <form onSubmit={handleAddCategory} className="flex gap-2">
            <input
              type="text"
              value={newCat}
              onChange={(e) => setNewCat(e.target.value)}
              placeholder="New category…"
              className="rounded-md border border-slate-300 px-2.5 py-1 text-xs focus:border-flasho-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={catSaving || !newCat.trim()}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Add
            </button>
          </form>
        </div>
      </div>

      <div className="mb-3 flex justify-end">
        <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
          <input
            type="checkbox"
            checked={includeArchived}
            onChange={(e) => setIncludeArchived(e.target.checked)}
            className="rounded border-slate-300 text-flasho-600"
          />
          Show archived
        </label>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => load(true)} />}
      {loading && services.length === 0 ? (
        <LoadingState label="Loading services…" />
      ) : services.length === 0 ? (
        <EmptyState title="No services yet" description="Add your first service with optional default price and commission." />
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-2.5 text-left">Service</th>
                  <th className="px-4 py-2.5 text-left">Category</th>
                  <th className="px-4 py-2.5 text-right">Default Price</th>
                  <th className="px-4 py-2.5 text-left">Default Commission</th>
                  <th className="px-4 py-2.5 text-right">Duration</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {services.map((s) => (
                  <tr key={s.id} className={`hover:bg-slate-50 ${s.archived_at ? 'opacity-60' : ''}`}>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{s.name}</div>
                      {s.description && <div className="text-xs text-slate-500">{s.description}</div>}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{s.category_name ?? '—'}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-800">
                      {s.default_price_paise != null ? formatINR(s.default_price_paise) : '—'}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {s.default_commission_type && s.default_commission_value != null
                        ? formatCommissionRule(s.default_commission_type, s.default_commission_value)
                        : 'Store default'}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-600">
                      {s.default_duration_mins}m
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {!s.archived_at && (
                          <button
                            type="button"
                            onClick={() => openEdit(s)}
                            className="inline-flex items-center rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                          >
                            Edit
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleArchiveToggle(s)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 transition-colors"
                        >
                          {s.archived_at ? (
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
                          onClick={() => handleDeleteService(s)}
                          className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100 transition-colors"
                          title="Delete service"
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
          <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-slate-900">
                {editing ? 'Edit Service' : 'Add Service'}
              </h2>
              <button type="button" onClick={() => setShowForm(false)} className="text-slate-400 hover:text-slate-600">
                <X className="h-4 w-4" />
              </button>
            </div>
            {formError && <ErrorBanner message={formError} />}
            <form onSubmit={handleSave} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Service Name *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="">Uncategorized</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Default Price (₹)</label>
                  <input
                    type="text"
                    value={priceInput}
                    onChange={(e) => setPriceInput(e.target.value)}
                    placeholder="Optional"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Duration (mins)</label>
                  <input
                    type="number"
                    min={15}
                    max={1440}
                    step={15}
                    value={durationMins}
                    onChange={(e) => setDurationMins(Number(e.target.value))}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Commission Rule</label>
                  <select
                    value={commType}
                    onChange={(e) => setCommType(e.target.value as CommissionType | '')}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    <option value="">Use store default</option>
                    <option value="percent">Percent (%)</option>
                    <option value="fixed">Fixed (₹)</option>
                  </select>
                </div>
                {commType && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      {commType === 'percent' ? 'Percent (%)' : 'Fixed (₹)'}
                    </label>
                    <input
                      type="text"
                      required
                      value={commInput}
                      onChange={(e) => setCommInput(e.target.value)}
                      className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm tabular-nums"
                    />
                  </div>
                )}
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
    </div>
  );
}
