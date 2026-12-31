'use client';

import type { OrderStatus } from '@/lib/types';

const ORDER_STYLES: Record<OrderStatus, string> = {
  new: 'bg-slate-100 text-slate-700 border-slate-200',
  assigned: 'bg-blue-50 text-blue-700 border-blue-200',
  in_progress: 'bg-amber-50 text-amber-800 border-amber-200',
  completed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  cancelled: 'bg-rose-50 text-rose-700 border-rose-200',
};

const ORDER_LABELS: Record<OrderStatus, string> = {
  new: 'New',
  assigned: 'Assigned',
  in_progress: 'In Progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${
        ORDER_STYLES[status] ?? ORDER_STYLES.new
      }`}
    >
      {ORDER_LABELS[status] ?? status}
    </span>
  );
}

export function WorkerAvailabilityBadge({
  status,
}: {
  status: 'available' | 'busy' | 'inactive' | 'archived';
}) {
  const styles = {
    available: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    busy: 'bg-amber-50 text-amber-800 border-amber-200',
    inactive: 'bg-slate-100 text-slate-600 border-slate-200',
    archived: 'bg-slate-100 text-slate-500 border-slate-200',
  };
  const labels = {
    available: 'Available',
    busy: 'On Job',
    inactive: 'Inactive',
    archived: 'Archived',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${styles[status]}`}
    >
      {labels[status]}
    </span>
  );
}

export function PaymentStatusBadge({
  billedPaise,
  collectedPaise,
}: {
  billedPaise: number;
  collectedPaise: number;
}) {
  if (billedPaise <= 0) {
    return (
      <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-600">
        Pending
      </span>
    );
  }
  if (collectedPaise >= billedPaise) {
    return (
      <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
        Paid
      </span>
    );
  }
  if (collectedPaise > 0) {
    return (
      <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">
        Partial
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-xs font-medium text-rose-700">
      Unpaid
    </span>
  );
}
