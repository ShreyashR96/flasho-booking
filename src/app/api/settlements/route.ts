import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { settlementCreateSchema } from '@/lib/validation';

export async function GET() {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const [workersRes, ordersRes, allocsRes, settlementsRes] = await Promise.all([
    auth.supabase.from('workers').select('id, name, phone, area, active, archived_at').order('name', { ascending: true }),
    auth.supabase
      .from('orders')
      .select('id, order_number, assigned_worker_id, service_name_snapshot, completed_at, final_total_paise, commission_paise_snapshot, worker_entitlement_paise_snapshot, customer:customers(name)')
      .eq('status', 'completed')
      .not('assigned_worker_id', 'is', null)
      .order('completed_at', { ascending: false }),
    auth.supabase.from('worker_settlement_allocations').select('id, settlement_id, order_id, amount_paise'),
    auth.supabase
      .from('worker_settlements')
      .select('*, worker:workers(name)')
      .order('payment_date', { ascending: false })
      .order('created_at', { ascending: false }),
  ]);

  if (workersRes.error) return NextResponse.json({ error: workersRes.error.message }, { status: 500 });

  const settledByOrder = new Map<string, number>();
  for (const a of allocsRes.data ?? []) {
    settledByOrder.set(a.order_id, (settledByOrder.get(a.order_id) ?? 0) + Number(a.amount_paise));
  }

  const orderNumMap = new Map<string, string>();
  for (const o of ordersRes.data ?? []) orderNumMap.set(o.id, o.order_number);

  const workerSummaries = (workersRes.data ?? []).map((w) => {
    const completedOrders = (ordersRes.data ?? [])
      .filter((o) => o.assigned_worker_id === w.id)
      .map((o) => {
        const entitled = Number(o.worker_entitlement_paise_snapshot);
        const settled = settledByOrder.get(o.id) ?? 0;
        const pending = Math.max(0, entitled - settled);
        return {
          order_id: o.id,
          order_number: o.order_number,
          service_name: o.service_name_snapshot,
          customer_name: (o.customer as unknown as { name: string } | null)?.name ?? '',
          completed_at: o.completed_at,
          final_total_paise: Number(o.final_total_paise),
          commission_paise: Number(o.commission_paise_snapshot),
          entitled_paise: entitled,
          settled_paise: settled,
          pending_paise: pending,
        };
      });

    const entitledTotal = completedOrders.reduce((s, o) => s + o.entitled_paise, 0);
    const settledTotal = completedOrders.reduce((s, o) => s + o.settled_paise, 0);
    const pendingTotal = Math.max(0, entitledTotal - settledTotal);

    return {
      worker: w,
      completed_count: completedOrders.length,
      entitled_paise: entitledTotal,
      settled_paise: settledTotal,
      pending_paise: pendingTotal,
      unpaid_orders: completedOrders.filter((o) => o.pending_paise > 0),
    };
  });

  const settlements = (settlementsRes.data ?? []).map((st) => ({
    ...st,
    worker_name: (st.worker as unknown as { name: string } | null)?.name ?? '',
    allocations: (allocsRes.data ?? [])
      .filter((a) => a.settlement_id === st.id)
      .map((a) => ({
        id: a.id,
        order_id: a.order_id,
        order_number: orderNumMap.get(a.order_id) ?? '',
        amount_paise: Number(a.amount_paise),
      })),
    worker: undefined,
  }));

  return NextResponse.json({
    workerSummaries: workerSummaries.filter((ws) => ws.completed_count > 0 || !ws.worker.archived_at),
    settlements,
  });
}

export async function POST(request: NextRequest) {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const body = await request.json().catch(() => null);
  const parsed = settlementCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid settlement payload' }, { status: 400 });
  }

  const { data, error } = await auth.supabase.rpc('record_worker_settlement', {
    p_worker_id: parsed.data.worker_id,
    p_payment_date: parsed.data.payment_date,
    p_method: parsed.data.method,
    p_reference: parsed.data.reference,
    p_notes: parsed.data.notes,
    p_idempotency_key: parsed.data.idempotency_key ?? null,
    p_allocations: parsed.data.allocations,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ settlement: data }, { status: 201 });
}
