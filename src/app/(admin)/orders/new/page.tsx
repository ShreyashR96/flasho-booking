'use client';

import { useEffect, useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, AlertTriangle, Loader2, Search, UserPlus } from 'lucide-react';
import { PageHeader, ErrorBanner } from '@/components/StateBlocks';
import {
  calculateCommission,
  formatINR,
  paiseToRupeeInput,
  parsePercentToBps,
  parseRupeesToPaise,
  type CommissionType,
} from '@/lib/money';
import { parseISTDateTimeLocal, todayIST } from '@/lib/time';
import type { AppSettings, Customer, OrderSource, ServiceItem, Worker } from '@/lib/types';

export default function NewOrderPage() {
  const router = useRouter();

  const [services, setServices] = useState<ServiceItem[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerMode, setCustomerMode] = useState<'existing' | 'new'>('new');
  const [selectedCustomerId, setSelectedCustomerId] = useState('');

  // New customer fields
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [address, setAddress] = useState('');

  // Order fields
  const [serviceId, setServiceId] = useState('');
  const [serviceName, setServiceName] = useState('');
  const [source, setSource] = useState<OrderSource>('call');
  const [scheduledLocal, setScheduledLocal] = useState(`${todayIST()}T10:00`);
  const [durationMins, setDurationMins] = useState(60);
  const [quotedRupees, setQuotedRupees] = useState('');
  const [commType, setCommType] = useState<CommissionType>('percent');
  const [commInput, setCommInput] = useState('20');
  const [workerId, setWorkerId] = useState('');
  const [skillFilterOnly, setSkillFilterOnly] = useState(false);
  const [notes, setNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [overlapWarning, setOverlapWarning] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      fetch('/api/services').then((r) => r.json()),
      fetch('/api/workers').then((r) => r.json()),
      fetch('/api/customers').then((r) => r.json()),
      fetch('/api/settings').then((r) => r.json()),
    ])
      .then(([sJson, wJson, cJson, setJson]) => {
        setServices((sJson.services ?? []).filter((s: ServiceItem) => s.active));
        setWorkers((wJson.workers ?? []).filter((w: Worker) => w.active && !w.archived_at));
        setCustomers(cJson.customers ?? []);
        if (setJson.settings) {
          const st: AppSettings = setJson.settings;
          setSettings(st);
          setCommType(st.default_commission_type);
          setCommInput(
            st.default_commission_type === 'percent'
              ? String(st.default_commission_value / 100)
              : paiseToRupeeInput(st.default_commission_value)
          );
        }
      })
      .catch(() => setError('Failed to load form options.'));
  }, []);

  const filteredCustomers = useMemo(() => {
    const term = customerSearch.trim().toLowerCase();
    if (!term) return customers.slice(0, 6);
    return customers
      .filter((c) => c.name.toLowerCase().includes(term) || c.phone.toLowerCase().includes(term))
      .slice(0, 8);
  }, [customers, customerSearch]);

  const eligibleWorkers = useMemo(() => {
    if (!skillFilterOnly || !serviceId) return workers;
    return workers.filter((w) => (w.service_ids ?? []).includes(serviceId));
  }, [workers, skillFilterOnly, serviceId]);

  function handleSelectCustomer(c: Customer) {
    setCustomerMode('existing');
    setSelectedCustomerId(c.id);
    setAddress(c.address || '');
    setCustomerSearch(`${c.name} (${c.phone})`);
  }

  function handleServiceChange(id: string) {
    setServiceId(id);
    const svc = services.find((s) => s.id === id);
    if (!svc) return;
    setServiceName(svc.name);
    setDurationMins(svc.default_duration_mins || 60);
    if (svc.default_price_paise != null) {
      setQuotedRupees(paiseToRupeeInput(svc.default_price_paise));
    }
    if (svc.default_commission_type && svc.default_commission_value != null) {
      setCommType(svc.default_commission_type);
      setCommInput(
        svc.default_commission_type === 'percent'
          ? String(svc.default_commission_value / 100)
          : paiseToRupeeInput(svc.default_commission_value)
      );
    } else if (settings) {
      setCommType(settings.default_commission_type);
      setCommInput(
        settings.default_commission_type === 'percent'
          ? String(settings.default_commission_value / 100)
          : paiseToRupeeInput(settings.default_commission_value)
      );
    }
  }

  const commissionPreview = useMemo(() => {
    const totalPaise = parseRupeesToPaise(quotedRupees);
    if (totalPaise == null) return null;
    const rawVal = commType === 'percent' ? parsePercentToBps(commInput) : parseRupeesToPaise(commInput);
    if (rawVal == null) return { error: 'Enter a valid commission value' };
    try {
      const res = calculateCommission(totalPaise, commType, rawVal);
      return { totalPaise, ...res, error: null };
    } catch (err) {
      return { error: err instanceof Error ? err.message : 'Invalid commission' };
    }
  }, [quotedRupees, commType, commInput]);

  async function submitOrder(allowOverlap = false) {
    setError(null);
    setOverlapWarning(null);

    const totalPaise = parseRupeesToPaise(quotedRupees);
    if (totalPaise == null) {
      setError('Enter a valid quote amount in INR.');
      return;
    }
    const commValue = commType === 'percent' ? parsePercentToBps(commInput) : parseRupeesToPaise(commInput);
    if (commValue == null) {
      setError('Enter a valid commission value.');
      return;
    }
    if (!serviceName.trim()) {
      setError('Select a service or enter a service description.');
      return;
    }
    if (!address.trim()) {
      setError('Service address is required.');
      return;
    }

    const payload: Record<string, unknown> = {
      service_id: serviceId || null,
      service_name_snapshot: serviceName.trim(),
      address: address.trim(),
      source,
      scheduled_start: parseISTDateTimeLocal(scheduledLocal),
      duration_mins: Number(durationMins) || 60,
      notes: notes.trim(),
      quoted_total_paise: totalPaise,
      final_total_paise: totalPaise,
      commission_type: commType,
      commission_value: commValue,
      assigned_worker_id: workerId || null,
      allow_overlap: allowOverlap,
    };

    if (customerMode === 'existing' && selectedCustomerId) {
      payload.customer_id = selectedCustomerId;
    } else {
      if (!custName.trim() || !custPhone.trim()) {
        setError('Select an existing customer or provide name and phone number.');
        return;
      }
      payload.new_customer = {
        name: custName.trim(),
        phone: custPhone.trim(),
        address: address.trim(),
      };
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (res.status === 409 && json.code === 'WORKER_OVERLAP') {
        setOverlapWarning(json.error);
        setSubmitting(false);
        return;
      }
      if (!res.ok) {
        throw new Error(json.error || 'Failed to create order');
      }
      router.push(`/orders/${json.order.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create order');
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-4xl">
      <div className="mb-3">
        <Link href="/orders" className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800">
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Orders
        </Link>
      </div>

      <PageHeader
        title="New Order"
        description="Record a call or WhatsApp booking in one step."
      />

      {error && <ErrorBanner message={error} />}

      {overlapWarning && (
        <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <div className="flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
            <div className="flex-1">
              <p className="font-medium">Overlapping assignment warning</p>
              <p className="mt-0.5 text-xs">{overlapWarning}</p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => submitOrder(true)}
                  disabled={submitting}
                  className="rounded-md bg-amber-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-800"
                >
                  Assign Anyway
                </button>
                <button
                  type="button"
                  onClick={() => setOverlapWarning(null)}
                  className="rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100"
                >
                  Choose Different Worker
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitOrder(false);
        }}
        className="space-y-5 rounded-lg border border-slate-200 bg-white p-5 sm:p-6"
      >
        {/* 1. Customer */}
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-900">1. Customer</h2>
            <div className="inline-flex rounded-md border border-slate-200 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setCustomerMode('existing')}
                className={`rounded px-2.5 py-1 font-medium ${
                  customerMode === 'existing' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Existing
              </button>
              <button
                type="button"
                onClick={() => {
                  setCustomerMode('new');
                  setSelectedCustomerId('');
                }}
                className={`rounded px-2.5 py-1 font-medium inline-flex items-center gap-1 ${
                  customerMode === 'new' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <UserPlus className="h-3 w-3" />
                New
              </button>
            </div>
          </div>

          {customerMode === 'existing' ? (
            <div className="space-y-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={customerSearch}
                  onChange={(e) => {
                    setCustomerSearch(e.target.value);
                    setSelectedCustomerId('');
                  }}
                  placeholder="Search existing customer by name or phone…"
                  className="w-full rounded-md border border-slate-300 pl-8 pr-3 py-2 text-sm focus:border-flasho-500 focus:outline-none focus:ring-1 focus:ring-flasho-500"
                />
              </div>
              {!selectedCustomerId && filteredCustomers.length > 0 && (
                <div className="rounded-md border border-slate-200 divide-y divide-slate-100 max-h-48 overflow-y-auto">
                  {filteredCustomers.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => handleSelectCustomer(c)}
                      className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-slate-50"
                    >
                      <div>
                        <span className="font-medium text-slate-900">{c.name}</span>
                        <span className="ml-2 text-xs text-slate-500">{c.phone}</span>
                      </div>
                      <span className="text-xs text-flasho-700 font-medium">Select</span>
                    </button>
                  ))}
                </div>
              )}
              {selectedCustomerId && (
                <p className="text-xs text-emerald-700 font-medium">Customer selected and linked.</p>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name *</label>
                <input
                  type="text"
                  required={customerMode === 'new'}
                  value={custName}
                  onChange={(e) => setCustName(e.target.value)}
                  placeholder="e.g. Rajesh Sharma"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-flasho-500 focus:outline-none focus:ring-1 focus:ring-flasho-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Phone Number *</label>
                <input
                  type="tel"
                  required={customerMode === 'new'}
                  value={custPhone}
                  onChange={(e) => setCustPhone(e.target.value)}
                  placeholder="+91 98200 00000"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-flasho-500 focus:outline-none focus:ring-1 focus:ring-flasho-500"
                />
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Duplicate phone numbers automatically reuse the existing customer record.
                </p>
              </div>
            </div>
          )}

          <div className="mt-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">Service Address *</label>
            <input
              type="text"
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Flat, building, street, landmark, area"
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-flasho-500 focus:outline-none focus:ring-1 focus:ring-flasho-500"
            />
          </div>
        </section>

        <hr className="border-slate-100" />

        {/* 2. Service & Schedule */}
        <section>
          <h2 className="text-sm font-semibold text-slate-900 mb-3">2. Service &amp; Schedule</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Select Service</label>
              <select
                value={serviceId}
                onChange={(e) => handleServiceChange(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm bg-white focus:border-flasho-500 focus:outline-none"
              >
                <option value="">— Custom / choose service —</option>
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.default_price_paise != null ? ` (${formatINR(s.default_price_paise)})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Job Title / Service Snapshot *</label>
              <input
                type="text"
                required
                value={serviceName}
                onChange={(e) => setServiceName(e.target.value)}
                placeholder="e.g. AC Deep Service"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-flasho-500 focus:outline-none focus:ring-1 focus:ring-flasho-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Booking Source</label>
              <select
                value={source}
                onChange={(e) => setSource(e.target.value as OrderSource)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm bg-white focus:border-flasho-500 focus:outline-none"
              >
                <option value="call">Phone Call</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="other">Other</option>
              </select>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Schedule (IST)</label>
                <input
                  type="datetime-local"
                  value={scheduledLocal}
                  onChange={(e) => setScheduledLocal(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-sm focus:border-flasho-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Duration (m)</label>
                <input
                  type="number"
                  min={15}
                  max={1440}
                  step={15}
                  value={durationMins}
                  onChange={(e) => setDurationMins(Number(e.target.value))}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-sm focus:border-flasho-500 focus:outline-none"
                />
              </div>
            </div>
          </div>
        </section>

        <hr className="border-slate-100" />

        {/* 3. Pricing & Commission */}
        <section>
          <h2 className="text-sm font-semibold text-slate-900 mb-3">3. Pricing &amp; Commission Snapshot</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Quoted Total (INR) *</label>
              <input
                type="text"
                inputMode="decimal"
                required
                value={quotedRupees}
                onChange={(e) => setQuotedRupees(e.target.value)}
                placeholder="1000"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-flasho-500 focus:outline-none focus:ring-1 focus:ring-flasho-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Commission Type</label>
              <select
                value={commType}
                onChange={(e) => setCommType(e.target.value as CommissionType)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm bg-white focus:border-flasho-500 focus:outline-none"
              >
                <option value="percent">Percentage (%)</option>
                <option value="fixed">Fixed (₹)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {commType === 'percent' ? 'Commission (%)' : 'Commission (₹)'}
              </label>
              <input
                type="text"
                inputMode="decimal"
                required
                value={commInput}
                onChange={(e) => setCommInput(e.target.value)}
                placeholder={commType === 'percent' ? '20' : '200'}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-flasho-500 focus:outline-none focus:ring-1 focus:ring-flasho-500"
              />
            </div>
          </div>

          {commissionPreview && (
            <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
              {commissionPreview.error !== null ? (
                <span className="text-rose-700 font-medium">{commissionPreview.error}</span>
              ) : (
                <div className="flex flex-wrap gap-x-6 gap-y-1 text-slate-700 tabular-nums">
                  <span>
                    Total: <strong className="text-slate-900">{formatINR(commissionPreview.totalPaise)}</strong>
                  </span>
                  <span>
                    Flasho Commission:{' '}
                    <strong className="text-emerald-700">{formatINR(commissionPreview.commissionPaise)}</strong>
                  </span>
                  <span>
                    Worker Payable:{' '}
                    <strong className="text-slate-900">{formatINR(commissionPreview.workerEntitlementPaise)}</strong>
                  </span>
                </div>
              )}
            </div>
          )}
        </section>

        <hr className="border-slate-100" />

        {/* 4. Worker assignment & notes */}
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-900">4. Worker Assignment (Optional)</h2>
            {serviceId && (
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={skillFilterOnly}
                  onChange={(e) => setSkillFilterOnly(e.target.checked)}
                  className="rounded border-slate-300 text-flasho-600 focus:ring-flasho-500"
                />
                Match service skill only
              </label>
            )}
          </div>

          <select
            value={workerId}
            onChange={(e) => setWorkerId(e.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm bg-white focus:border-flasho-500 focus:outline-none"
          >
            <option value="">Leave unassigned (assign later)</option>
            {eligibleWorkers.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} · {w.area || 'No area'} ·{' '}
                {w.availability_status === 'busy' ? 'On Job' : 'Available'}
                {w.service_names && w.service_names.length > 0 ? ` (${w.service_names.slice(0, 2).join(', ')})` : ''}
              </option>
            ))}
          </select>

          <div className="mt-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">Job Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Access instructions, issue description, parts needed…"
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-flasho-500 focus:outline-none focus:ring-1 focus:ring-flasho-500"
            />
          </div>
        </section>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
          <Link
            href="/orders"
            className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </Link>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center rounded-md bg-flasho-600 px-4 py-2 text-sm font-medium text-white hover:bg-flasho-700 disabled:opacity-60"
          >
            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Create Order
          </button>
        </div>
      </form>
    </div>
  );
}
