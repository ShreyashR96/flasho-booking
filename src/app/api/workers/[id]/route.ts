import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { workerSchema } from '@/lib/validation';
import { normalizePhone, isValidPhone } from '@/lib/phone';
import { logActivity } from '@/lib/queries';

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const { id } = await params;

  const [workerRes, skillsRes, ordersRes, settlementsRes, allocsRes] = await Promise.all([
    auth.supabase.from('workers').select('*').eq('id', id).maybeSingle(),
    auth.supabase.from('worker_services').select('service_id, service:services(name)').eq('worker_id', id),
    auth.supabase
      .from('orders')
      .select('id, order_number, status, service_name_snapshot, scheduled_start, completed_at, final_total_paise, commission_paise_snapshot, worker_entitlement_paise_snapshot, customer:customers(name, phone)')
      .eq('assigned_worker_id', id)
      .order('created_at', { ascending: false }),
    auth.supabase
      .from('worker_settlements')
      .select('*')
      .eq('worker_id', id)
      .order('payment_date', { ascending: false }),
    auth.supabase.from('worker_settlement_allocations').select('order_id, amount_paise'),
  ]);

  if (workerRes.error) return NextResponse.json({ error: workerRes.error.message }, { status: 500 });
  if (!workerRes.data) return NextResponse.json({ error: 'Worker not found' }, { status: 404 });

  const settledByOrder = new Map<string, number>();
  for (const a of allocsRes.data ?? []) {
    settledByOrder.set(a.order_id, (settledByOrder.get(a.order_id) ?? 0) + Number(a.amount_paise));
  }

  const orders = (ordersRes.data ?? []).map((o) => {
    const settled = settledByOrder.get(o.id) ?? 0;
    const entitled = o.status === 'completed' ? Number(o.worker_entitlement_paise_snapshot) : 0;
    return {
      ...o,
      settled_paise: settled,
      pending_payable_paise: Math.max(0, entitled - settled),
    };
  });

  return NextResponse.json({
    worker: {
      ...workerRes.data,
      service_ids: (skillsRes.data ?? []).map((s) => s.service_id),
      service_names: (skillsRes.data ?? []).map((s) => (s.service as unknown as { name: string } | null)?.name).filter(Boolean),
    },
    orders,
    settlements: settlementsRes.data ?? [],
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
  if (!body) return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });

  if (body.archive === true) {
    const { data, error } = await auth.supabase
      .from('workers')
      .update({ active: false, archived_at: new Date().toISOString() })
      .eq('id', id)
      .select('*')
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    await logActivity(auth.supabase, 'worker', id, 'archived', `Archived worker ${data.name}`);
    return NextResponse.json({ worker: data });
  }

  if (body.restore === true) {
    const { data, error } = await auth.supabase
      .from('workers')
      .update({ active: true, archived_at: null })
      .eq('id', id)
      .select('*')
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    await logActivity(auth.supabase, 'worker', id, 'restored', `Restored worker ${data.name}`);
    return NextResponse.json({ worker: data });
  }

  const parsed = workerSchema.partial().safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 });
  }

  const { service_ids, ...workerFields } = parsed.data;
  const updatePayload: Record<string, unknown> = { ...workerFields };

  if (workerFields.phone !== undefined) {
    if (!isValidPhone(workerFields.phone)) {
      return NextResponse.json({ error: 'Enter a valid 10–15 digit phone number' }, { status: 400 });
    }
    updatePayload.normalized_phone = normalizePhone(workerFields.phone);
  }

  const { data, error } = await auth.supabase
    .from('workers')
    .update(updatePayload)
    .eq('id', id)
    .select('*')
    .single();
  if (error) {
    return NextResponse.json(
      { error: error.code === '23505' ? 'Another active worker uses this phone number' : error.message },
      { status: error.code === '23505' ? 409 : 500 }
    );
  }

  if (service_ids !== undefined) {
    await auth.supabase.from('worker_services').delete().eq('worker_id', id);
    if (service_ids.length > 0) {
      await auth.supabase.from('worker_services').insert(
        service_ids.map((service_id) => ({ worker_id: id, service_id }))
      );
    }
  }

  await logActivity(auth.supabase, 'worker', id, 'updated', `Updated worker ${data.name}`);
  return NextResponse.json({ worker: data });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const { id } = await params;

  const { data: existing } = await auth.supabase
    .from('workers')
    .select('id, name, phone')
    .eq('id', id)
    .maybeSingle();

  if (!existing) return NextResponse.json({ error: 'Worker not found' }, { status: 404 });

  // 1. Find all orders assigned to this worker
  const { data: workerOrders } = await auth.supabase
    .from('orders')
    .select('id')
    .eq('assigned_worker_id', id);
  const orderIds = (workerOrders ?? []).map((o) => o.id);

  // 2. Delete all worker settlements & allocations (by worker_id AND by order_id)
  if (orderIds.length > 0) {
    await auth.supabase.from('worker_settlement_allocations').delete().in('order_id', orderIds);
  }
  const { data: workerSettlements } = await auth.supabase
    .from('worker_settlements')
    .select('id')
    .eq('worker_id', id);
  const settlementIds = (workerSettlements ?? []).map((s) => s.id);
  if (settlementIds.length > 0) {
    await auth.supabase.from('worker_settlement_allocations').delete().in('settlement_id', settlementIds);
    await auth.supabase.from('worker_settlements').delete().in('id', settlementIds);
  }

  // 3. Delete payments, invoices, line items, assignment history, and orders for this worker
  if (orderIds.length > 0) {
    await auth.supabase.from('customer_payments').delete().in('order_id', orderIds);
    const { data: invs } = await auth.supabase.from('invoices').select('id').in('order_id', orderIds);
    const invIds = (invs ?? []).map((inv) => inv.id);
    if (invIds.length > 0) {
      await auth.supabase.from('invoice_lines').delete().in('invoice_id', invIds);
      await auth.supabase.from('invoices').delete().in('id', invIds);
    }
    // order_lines may not exist before migration 0004
    await auth.supabase.from('order_lines').delete().in('order_id', orderIds);
    await auth.supabase.from('order_assignment_history').delete().in('order_id', orderIds);
    const { error: ordDelErr } = await auth.supabase.from('orders').delete().in('id', orderIds);
    if (ordDelErr) return NextResponse.json({ error: ordDelErr.message }, { status: 500 });
  }

  // 4. Clean remaining history references and worker skills, then delete worker
  await auth.supabase.from('order_assignment_history').delete().eq('worker_id', id);
  await auth.supabase.from('worker_services').delete().eq('worker_id', id);

  const { error } = await auth.supabase.from('workers').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  await logActivity(
    auth.supabase,
    'worker',
    id,
    'deleted',
    `Deleted worker ${existing.name} and ${orderIds.length} linked order(s)`
  );
  return NextResponse.json({ deleted: true, deletedOrders: orderIds.length });
}
