import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { createOrderSchema } from '@/lib/validation';
import { calculateCommission } from '@/lib/money';
import { normalizePhone, isValidPhone } from '@/lib/phone';
import { addMinutesISO, istDayRangeISO } from '@/lib/time';
import { findWorkerOverlaps, logActivity } from '@/lib/queries';

export async function GET(request: NextRequest) {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const sp = request.nextUrl.searchParams;
  const status = sp.get('status');
  const workerId = sp.get('worker_id');
  const serviceId = sp.get('service_id');
  const date = sp.get('date');
  const search = (sp.get('q') ?? '').trim().toLowerCase();

  let query = auth.supabase
    .from('orders')
    .select('*, customer:customers(name, phone), worker:workers(name)')
    .order('created_at', { ascending: false });

  if (status && status !== 'all') query = query.eq('status', status);
  if (workerId && workerId !== 'all') {
    if (workerId === 'unassigned') query = query.is('assigned_worker_id', null);
    else query = query.eq('assigned_worker_id', workerId);
  }
  if (serviceId && serviceId !== 'all') query = query.eq('service_id', serviceId);
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const { start, end } = istDayRangeISO(date);
    query = query.gte('scheduled_start', start).lte('scheduled_start', end);
  }

  const [ordersRes, invoicesRes, paymentsRes, allocsRes] = await Promise.all([
    query,
    auth.supabase.from('invoices').select('id, order_id, invoice_number, total_paise'),
    auth.supabase.from('customer_payments').select('order_id, amount_paise'),
    auth.supabase.from('worker_settlement_allocations').select('order_id, amount_paise'),
  ]);

  if (ordersRes.error) return NextResponse.json({ error: ordersRes.error.message }, { status: 500 });

  const invByOrder = new Map<string, { id: string; invoice_number: string; total_paise: number }>();
  for (const inv of invoicesRes.data ?? []) {
    invByOrder.set(inv.order_id, { id: inv.id, invoice_number: inv.invoice_number, total_paise: Number(inv.total_paise) });
  }
  const paidByOrder = new Map<string, number>();
  for (const p of paymentsRes.data ?? []) {
    paidByOrder.set(p.order_id, (paidByOrder.get(p.order_id) ?? 0) + Number(p.amount_paise));
  }
  const settledByOrder = new Map<string, number>();
  for (const a of allocsRes.data ?? []) {
    settledByOrder.set(a.order_id, (settledByOrder.get(a.order_id) ?? 0) + Number(a.amount_paise));
  }

  const enriched = (ordersRes.data ?? []).map((o) => {
    const inv = invByOrder.get(o.id);
    const collected = paidByOrder.get(o.id) ?? 0;
    const billed = inv?.total_paise ?? Number(o.final_total_paise);
    const settled = settledByOrder.get(o.id) ?? 0;
    const customer = o.customer as unknown as { name: string; phone: string } | null;
    const worker = o.worker as unknown as { name: string } | null;

    return {
      ...o,
      customer_name: customer?.name ?? '',
      customer_phone: customer?.phone ?? '',
      worker_name: worker?.name ?? null,
      invoice_id: inv?.id ?? null,
      invoice_number: inv?.invoice_number ?? null,
      invoice_total_paise: inv?.total_paise ?? null,
      collected_paise: collected,
      outstanding_paise: o.status === 'cancelled' ? 0 : Math.max(0, billed - collected),
      worker_settled_paise: settled,
      worker_pending_paise: o.status === 'completed' ? Math.max(0, Number(o.worker_entitlement_paise_snapshot) - settled) : 0,
      customer: undefined,
      worker: undefined,
    };
  });

  const filtered = search
    ? enriched.filter(
        (o) =>
          o.order_number.toLowerCase().includes(search) ||
          o.customer_name.toLowerCase().includes(search) ||
          o.customer_phone.toLowerCase().includes(search) ||
          o.service_name_snapshot.toLowerCase().includes(search) ||
          (o.worker_name ?? '').toLowerCase().includes(search)
      )
    : enriched;

  return NextResponse.json({ orders: filtered });
}

export async function POST(request: NextRequest) {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const body = await request.json().catch(() => null);
  const parsed = createOrderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid order payload' }, { status: 400 });
  }

  const d = parsed.data;
  const finalTotal = d.final_total_paise ?? d.quoted_total_paise;

  let comm;
  try {
    comm = calculateCommission(finalTotal, d.commission_type, d.commission_value);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Invalid commission' }, { status: 400 });
  }

  // Resolve or create customer without creating duplicates
  let customerId = d.customer_id;
  if (!customerId) {
    if (!d.new_customer) {
      return NextResponse.json({ error: 'Select an existing customer or enter new customer details' }, { status: 400 });
    }
    if (!isValidPhone(d.new_customer.phone)) {
      return NextResponse.json({ error: 'Enter a valid 10–15 digit customer phone number' }, { status: 400 });
    }
    const norm = normalizePhone(d.new_customer.phone);
    const { data: existing } = await auth.supabase
      .from('customers')
      .select('id')
      .eq('normalized_phone', norm)
      .maybeSingle();

    if (existing) {
      customerId = existing.id;
    } else {
      const { data: created, error: custErr } = await auth.supabase
        .from('customers')
        .insert({
          name: d.new_customer.name,
          phone: d.new_customer.phone,
          normalized_phone: norm,
          address: d.new_customer.address || d.address,
          notes: d.new_customer.notes || '',
        })
        .select('id')
        .single();
      if (custErr) return NextResponse.json({ error: custErr.message }, { status: 500 });
      customerId = created.id;
    }
  }

  const scheduledStart = d.scheduled_start || null;
  const scheduledEnd = scheduledStart ? addMinutesISO(scheduledStart, d.duration_mins) : null;

  // Check overlapping assignments for selected worker
  let workerName: string | null = null;
  if (d.assigned_worker_id) {
    const { data: workerRow } = await auth.supabase
      .from('workers')
      .select('id, name, active, archived_at')
      .eq('id', d.assigned_worker_id)
      .maybeSingle();

    if (!workerRow || workerRow.archived_at || !workerRow.active) {
      return NextResponse.json({ error: 'Selected worker is inactive or archived' }, { status: 400 });
    }
    workerName = workerRow.name;

    const conflicts = await findWorkerOverlaps(auth.supabase, d.assigned_worker_id, scheduledStart, scheduledEnd);
    if (conflicts.length > 0 && !d.allow_overlap) {
      return NextResponse.json(
        {
          error: `${workerName} has an overlapping job (${conflicts.map((c) => c.order_number).join(', ')}). Confirm to override.`,
          code: 'WORKER_OVERLAP',
          conflicts,
        },
        { status: 409 }
      );
    }
  }

  // Allocate atomic unique order number
  const { data: orderNumberData, error: numErr } = await auth.supabase.rpc('allocate_order_number');
  if (numErr) return NextResponse.json({ error: numErr.message }, { status: 500 });

  const now = new Date().toISOString();
  const status = d.assigned_worker_id ? 'assigned' : 'new';

  const { data: order, error } = await auth.supabase
    .from('orders')
    .insert({
      order_number: orderNumberData,
      customer_id: customerId,
      service_id: d.service_id ?? null,
      service_name_snapshot: d.service_name_snapshot,
      address: d.address,
      source: d.source,
      status,
      scheduled_start: scheduledStart,
      scheduled_end: scheduledEnd,
      duration_mins: d.duration_mins,
      notes: d.notes,
      quoted_total_paise: d.quoted_total_paise,
      final_total_paise: finalTotal,
      commission_type_snapshot: d.commission_type,
      commission_value_snapshot: d.commission_value,
      commission_paise_snapshot: comm.commissionPaise,
      worker_entitlement_paise_snapshot: comm.workerEntitlementPaise,
      assigned_worker_id: d.assigned_worker_id ?? null,
      assigned_at: d.assigned_worker_id ? now : null,
    })
    .select('*')
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  if (d.assigned_worker_id && workerName) {
    await auth.supabase.from('order_assignment_history').insert({
      order_id: order.id,
      worker_id: d.assigned_worker_id,
      worker_name_snapshot: workerName,
      action: 'assigned',
      note: 'Assigned on order creation',
    });
  }

  await logActivity(
    auth.supabase,
    'order',
    order.id,
    'created',
    `Created order ${order.order_number} (${order.service_name_snapshot})`,
    { source: d.source, total_paise: finalTotal }
  );

  return NextResponse.json({ order }, { status: 201 });
}
