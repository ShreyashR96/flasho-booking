import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { updateOrderSchema } from '@/lib/validation';
import { calculateCommission, computeLineTotalPaise } from '@/lib/money';
import { addMinutesISO } from '@/lib/time';
import { findWorkerOverlaps, logActivity } from '@/lib/queries';

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const { id } = await params;

  const [orderRes, historyRes, invoiceRes, paymentsRes, allocsRes, linesRes] = await Promise.all([
    auth.supabase
      .from('orders')
      .select('*, customer:customers(*), worker:workers(id, name, phone, area)')
      .eq('id', id)
      .maybeSingle(),
    auth.supabase
      .from('order_assignment_history')
      .select('*')
      .eq('order_id', id)
      .order('changed_at', { ascending: false }),
    auth.supabase
      .from('invoices')
      .select('*, lines:invoice_lines(*)')
      .eq('order_id', id)
      .maybeSingle(),
    auth.supabase
      .from('customer_payments')
      .select('*')
      .eq('order_id', id)
      .order('created_at', { ascending: false }),
    auth.supabase
      .from('worker_settlement_allocations')
      .select('*, settlement:worker_settlements(settlement_number, payment_date, method, reference)')
      .eq('order_id', id),
    auth.supabase
      .from('order_lines')
      .select('*')
      .eq('order_id', id)
      .order('sort_order', { ascending: true }),
  ]);

  if (orderRes.error) return NextResponse.json({ error: orderRes.error.message }, { status: 500 });
  if (!orderRes.data) return NextResponse.json({ error: 'Order not found' }, { status: 404 });

  // Gracefully ignore missing order_lines table if migration 0004 hasn't been applied yet
  const orderLines = linesRes.error ? [] : linesRes.data ?? [];
  const orderLinesAvailable = !linesRes.error;

  const collectedPaise = (paymentsRes.data ?? []).reduce((sum, p) => sum + Number(p.amount_paise), 0);
  const settledPaise = (allocsRes.data ?? []).reduce((sum, a) => sum + Number(a.amount_paise), 0);
  const billedTotal = invoiceRes.data ? Number(invoiceRes.data.total_paise) : Number(orderRes.data.final_total_paise);

  return NextResponse.json({
    order: {
      ...orderRes.data,
      collected_paise: collectedPaise,
      outstanding_paise: orderRes.data.status === 'cancelled' ? 0 : Math.max(0, billedTotal - collectedPaise),
      worker_settled_paise: settledPaise,
      worker_pending_paise:
        orderRes.data.status === 'completed'
          ? Math.max(0, Number(orderRes.data.worker_entitlement_paise_snapshot) - settledPaise)
          : 0,
    },
    orderLines,
    orderLinesAvailable,
    assignmentHistory: historyRes.data ?? [],
    invoice: invoiceRes.data ?? null,
    payments: paymentsRes.data ?? [],
    settlementAllocations: allocsRes.data ?? [],
  });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const { id } = await params;
  const body = await request.json().catch(() => null);
  const parsed = updateOrderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid update payload' }, { status: 400 });
  }

  const { data: existing, error: fetchErr } = await auth.supabase
    .from('orders')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (fetchErr) return NextResponse.json({ error: fetchErr.message }, { status: 500 });
  if (!existing) return NextResponse.json({ error: 'Order not found' }, { status: 404 });

  const d = parsed.data;
  const updates: Record<string, unknown> = {};
  const now = new Date().toISOString();

  const wantsPricingChange =
    d.order_lines !== undefined ||
    d.final_total_paise !== undefined ||
    d.commission_type !== undefined ||
    d.commission_value !== undefined;

  if (wantsPricingChange) {
    const [invCheck, allocCheck] = await Promise.all([
      auth.supabase.from('invoices').select('id, invoice_number').eq('order_id', id).maybeSingle(),
      auth.supabase.from('worker_settlement_allocations').select('id').eq('order_id', id).limit(1),
    ]);
    if (invCheck.data) {
      return NextResponse.json(
        {
          error: `Order is already finalized on invoice ${invCheck.data.invoice_number}. Finalized invoices and commission snapshots cannot be silently altered.`,
        },
        { status: 409 }
      );
    }
    if ((allocCheck.data ?? []).length > 0) {
      return NextResponse.json(
        {
          error: 'Worker settlements have already been allocated to this order. Pricing and commission cannot be modified.',
        },
        { status: 409 }
      );
    }
  }

  if (d.address !== undefined) updates.address = d.address;
  if (d.source !== undefined) updates.source = d.source;
  if (d.notes !== undefined) updates.notes = d.notes;
  if (d.cancel_reason !== undefined) updates.cancel_reason = d.cancel_reason;
  if (d.quoted_total_paise !== undefined) updates.quoted_total_paise = d.quoted_total_paise;

  const durationMins = d.duration_mins ?? existing.duration_mins;
  const scheduledStart = d.scheduled_start !== undefined ? d.scheduled_start : existing.scheduled_start;
  const scheduledEnd = scheduledStart ? addMinutesISO(scheduledStart, durationMins) : null;

  if (d.scheduled_start !== undefined || d.duration_mins !== undefined) {
    updates.duration_mins = durationMins;
    updates.scheduled_start = scheduledStart;
    updates.scheduled_end = scheduledEnd;
  }

  // Handle itemized order_lines (derives final_total_paise from line items)
  let preparedLines: Array<{
    order_id: string;
    description: string;
    quantity: number;
    unit_price_paise: number;
    line_total_paise: number;
    notes: string;
    sort_order: number;
  }> | null = null;

  if (d.order_lines !== undefined) {
    try {
      preparedLines = d.order_lines.map((line, idx) => ({
        order_id: id,
        description: line.description,
        quantity: line.quantity,
        unit_price_paise: line.unit_price_paise,
        line_total_paise: computeLineTotalPaise(line.quantity, line.unit_price_paise),
        notes: line.notes ?? '',
        sort_order: idx,
      }));
    } catch (err) {
      return NextResponse.json({ error: err instanceof Error ? err.message : 'Invalid line item' }, { status: 400 });
    }
  }

  // Recompute commission snapshot if line items, final total, or commission rule changed
  if (preparedLines !== null || d.final_total_paise !== undefined || d.commission_type !== undefined || d.commission_value !== undefined) {
    const newTotal =
      preparedLines !== null
        ? preparedLines.reduce((sum, l) => sum + l.line_total_paise, 0)
        : d.final_total_paise ?? Number(existing.final_total_paise);
    const newType = d.commission_type ?? existing.commission_type_snapshot;
    const newVal = d.commission_value ?? Number(existing.commission_value_snapshot);
    try {
      const comm = calculateCommission(newTotal, newType, newVal);
      updates.final_total_paise = newTotal;
      updates.commission_type_snapshot = newType;
      updates.commission_value_snapshot = newVal;
      updates.commission_paise_snapshot = comm.commissionPaise;
      updates.worker_entitlement_paise_snapshot = comm.workerEntitlementPaise;
    } catch (err) {
      return NextResponse.json({ error: err instanceof Error ? err.message : 'Invalid commission' }, { status: 400 });
    }
  }

  // Handle worker assignment / reassignment
  let assignmentHistoryRow: {
    worker_id: string | null;
    worker_name_snapshot: string;
    action: 'assigned' | 'reassigned' | 'unassigned';
    note: string;
  } | null = null;

  if (d.assigned_worker_id !== undefined && d.assigned_worker_id !== existing.assigned_worker_id) {
    if (d.assigned_worker_id === null) {
      updates.assigned_worker_id = null;
      assignmentHistoryRow = {
        worker_id: null,
        worker_name_snapshot: 'Unassigned',
        action: 'unassigned',
        note: d.assignment_note ?? 'Unassigned worker',
      };
    } else {
      const { data: workerRow } = await auth.supabase
        .from('workers')
        .select('id, name, active, archived_at')
        .eq('id', d.assigned_worker_id)
        .maybeSingle();

      if (!workerRow || workerRow.archived_at || !workerRow.active) {
        return NextResponse.json({ error: 'Selected worker is inactive or archived' }, { status: 400 });
      }

      const conflicts = await findWorkerOverlaps(auth.supabase, d.assigned_worker_id, scheduledStart, scheduledEnd, id);
      if (conflicts.length > 0 && !d.allow_overlap) {
        return NextResponse.json(
          {
            error: `${workerRow.name} has an overlapping job (${conflicts.map((c) => c.order_number).join(', ')}). Confirm to override.`,
            code: 'WORKER_OVERLAP',
            conflicts,
          },
          { status: 409 }
        );
      }

      updates.assigned_worker_id = d.assigned_worker_id;
      updates.assigned_at = now;
      if (existing.status === 'new' && !d.status) {
        updates.status = 'assigned';
      }
      assignmentHistoryRow = {
        worker_id: d.assigned_worker_id,
        worker_name_snapshot: workerRow.name,
        action: existing.assigned_worker_id ? 'reassigned' : 'assigned',
        note: d.assignment_note ?? '',
      };
    }
  }

  // Handle status transitions & timestamps (require assigned worker before starting OR completing)
  const effectiveWorkerId =
    updates.assigned_worker_id !== undefined ? updates.assigned_worker_id : existing.assigned_worker_id;

  if (d.status && d.status !== existing.status) {
    if ((d.status === 'in_progress' || d.status === 'completed') && !effectiveWorkerId) {
      return NextResponse.json(
        { error: `Assign a worker before marking this order ${d.status === 'in_progress' ? 'in progress' : 'completed'}.` },
        { status: 400 }
      );
    }
    updates.status = d.status;
    if (d.status === 'assigned' && !existing.assigned_at) updates.assigned_at = now;
    if (d.status === 'in_progress' && !existing.started_at) updates.started_at = now;
    if (d.status === 'completed' && !existing.completed_at) updates.completed_at = now;
    if (d.status === 'cancelled' && !existing.cancelled_at) updates.cancelled_at = now;
  }

  // Persist order_lines first if supplied so we fail cleanly if migration 0004 isn't applied
  if (preparedLines !== null) {
    const { error: delErr } = await auth.supabase.from('order_lines').delete().eq('order_id', id);
    if (delErr) {
      return NextResponse.json(
        {
          error: delErr.message.includes('order_lines')
            ? 'Line-item table not yet installed. Apply supabase/migrations/0004_qa_fixes.sql in Supabase SQL Editor first.'
            : delErr.message,
        },
        { status: 400 }
      );
    }
    const { error: insErr } = await auth.supabase.from('order_lines').insert(preparedLines);
    if (insErr) {
      return NextResponse.json({ error: insErr.message }, { status: 500 });
    }
  }

  const { data: updated, error } = await auth.supabase
    .from('orders')
    .update(updates)
    .eq('id', id)
    .select('*')
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  if (preparedLines !== null) {
    await logActivity(
      auth.supabase,
      'order',
      id,
      'lines_updated',
      `Updated ${preparedLines.length} line item(s) on ${existing.order_number}`,
      { final_total_paise: updates.final_total_paise }
    );
  }

  if (assignmentHistoryRow) {
    await auth.supabase.from('order_assignment_history').insert({
      order_id: id,
      ...assignmentHistoryRow,
    });
    await logActivity(
      auth.supabase,
      'order',
      id,
      assignmentHistoryRow.action,
      `${assignmentHistoryRow.action === 'unassigned' ? 'Unassigned' : `Assigned ${assignmentHistoryRow.worker_name_snapshot} to`} ${existing.order_number}`
    );
  }

  if (d.status && d.status !== existing.status) {
    await logActivity(
      auth.supabase,
      'order',
      id,
      'status_changed',
      `${existing.order_number} marked ${d.status.replace('_', ' ')}`
    );
  }

  return NextResponse.json({ order: updated });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const { id } = await params;

  const { data: existing } = await auth.supabase
    .from('orders')
    .select('id, order_number')
    .eq('id', id)
    .maybeSingle();

  if (!existing) return NextResponse.json({ error: 'Order not found' }, { status: 404 });

  const [invRes, payRes, allocRes] = await Promise.all([
    auth.supabase.from('invoices').select('id, invoice_number').eq('order_id', id).maybeSingle(),
    auth.supabase.from('customer_payments').select('id').eq('order_id', id).limit(1),
    auth.supabase.from('worker_settlement_allocations').select('id').eq('order_id', id).limit(1),
  ]);

  if (invRes.data) {
    return NextResponse.json(
      { error: `Cannot delete ${existing.order_number} because invoice ${invRes.data.invoice_number} is issued for it.` },
      { status: 409 }
    );
  }
  if ((payRes.data ?? []).length > 0) {
    return NextResponse.json(
      { error: `Cannot delete ${existing.order_number} while customer payments exist. Delete payments first.` },
      { status: 409 }
    );
  }
  if ((allocRes.data ?? []).length > 0) {
    return NextResponse.json(
      { error: `Cannot delete ${existing.order_number} while worker settlements are allocated. Delete the settlement first.` },
      { status: 409 }
    );
  }

  const { error } = await auth.supabase.from('orders').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  await logActivity(auth.supabase, 'order', id, 'deleted', `Deleted order ${existing.order_number}`);
  return NextResponse.json({ deleted: true });
}
