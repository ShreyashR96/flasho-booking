import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { istDayRangeISO, todayIST } from '@/lib/time';

export async function GET() {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const { supabase } = auth;
  const today = todayIST();
  const { start: todayStart, end: todayEnd } = istDayRangeISO(today);

  const [
    ordersRes,
    workersRes,
    invoicesRes,
    paymentsRes,
    allocationsRes,
    activityRes,
  ] = await Promise.all([
    supabase
      .from('orders')
      .select('id, order_number, status, scheduled_start, scheduled_end, assigned_worker_id, service_name_snapshot, final_total_paise, commission_paise_snapshot, worker_entitlement_paise_snapshot, created_at, customer:customers(name, phone), worker:workers(name)')
      .order('created_at', { ascending: false }),
    supabase
      .from('workers')
      .select('id, name, active, archived_at')
      .is('archived_at', null),
    supabase
      .from('invoices')
      .select('order_id, total_paise'),
    supabase
      .from('customer_payments')
      .select('order_id, amount_paise, payment_date'),
    supabase
      .from('worker_settlement_allocations')
      .select('order_id, amount_paise'),
    supabase
      .from('activity_logs')
      .select('id, entity_type, entity_id, action, summary, created_at')
      .order('created_at', { ascending: false })
      .limit(12),
  ]);

  if (ordersRes.error) {
    return NextResponse.json({ error: ordersRes.error.message }, { status: 500 });
  }

  const orders = ordersRes.data ?? [];
  const workers = workersRes.data ?? [];
  const invoiceMap = new Map<string, number>();
  for (const inv of invoicesRes.data ?? []) {
    invoiceMap.set(inv.order_id, Number(inv.total_paise));
  }

  const paidByOrder = new Map<string, number>();
  let totalCollections = 0;
  let todayCollections = 0;
  for (const p of paymentsRes.data ?? []) {
    const amt = Number(p.amount_paise);
    paidByOrder.set(p.order_id, (paidByOrder.get(p.order_id) ?? 0) + amt);
    totalCollections += amt;
    if (p.payment_date === today) {
      todayCollections += amt;
    }
  }

  const settledByOrder = new Map<string, number>();
  for (const a of allocationsRes.data ?? []) {
    settledByOrder.set(a.order_id, (settledByOrder.get(a.order_id) ?? 0) + Number(a.amount_paise));
  }

  const todayJobs = orders.filter((o) => {
    if (!o.scheduled_start) return false;
    return o.scheduled_start >= todayStart && o.scheduled_start <= todayEnd && o.status !== 'cancelled';
  });

  const unassignedOrders = orders.filter((o) => o.status === 'new' || (!o.assigned_worker_id && o.status !== 'cancelled' && o.status !== 'completed'));
  const activeOrders = orders.filter((o) => o.status === 'assigned' || o.status === 'in_progress');
  const completedOrders = orders.filter((o) => o.status === 'completed');

  const busyWorkerIds = new Set(
    orders
      .filter((o) => o.status === 'in_progress' && o.assigned_worker_id)
      .map((o) => o.assigned_worker_id as string)
  );
  const activeWorkers = workers.filter((w) => w.active);
  const availableWorkers = activeWorkers.filter((w) => !busyWorkerIds.has(w.id));

  let earnedCommission = 0;
  let customerDues = 0;
  let unpaidWorkerSettlements = 0;

  for (const o of orders) {
    if (o.status === 'cancelled') continue;
    const billed = invoiceMap.get(o.id) ?? (o.status === 'completed' ? Number(o.final_total_paise) : 0);
    const collected = paidByOrder.get(o.id) ?? 0;
    if (billed > collected) {
      customerDues += billed - collected;
    }
    if (o.status === 'completed') {
      earnedCommission += Number(o.commission_paise_snapshot);
      if (o.assigned_worker_id) {
        const entitled = Number(o.worker_entitlement_paise_snapshot);
        const settled = settledByOrder.get(o.id) ?? 0;
        if (entitled > settled) {
          unpaidWorkerSettlements += entitled - settled;
        }
      }
    }
  }

  return NextResponse.json({
    today,
    stats: {
      todayJobsCount: todayJobs.length,
      unassignedCount: unassignedOrders.length,
      activeOrdersCount: activeOrders.length,
      completedOrdersCount: completedOrders.length,
      availableWorkersCount: availableWorkers.length,
      totalActiveWorkersCount: activeWorkers.length,
      totalCollectionsPaise: totalCollections,
      todayCollectionsPaise: todayCollections,
      earnedCommissionPaise: earnedCommission,
      customerDuesPaise: customerDues,
      unpaidWorkerSettlementsPaise: unpaidWorkerSettlements,
    },
    todayJobs: todayJobs.slice(0, 8),
    unassignedOrders: unassignedOrders.slice(0, 6),
    recentActivity: activityRes.data ?? [],
  });
}
