import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { istDayRangeISO, todayIST, addDaysYYYYMMDD } from '@/lib/time';
import { toCsv } from '@/lib/csv';

export async function GET(request: NextRequest) {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const sp = request.nextUrl.searchParams;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(sp.get('to') ?? '') ? (sp.get('to') as string) : todayIST();
  const from = /^\d{4}-\d{2}-\d{2}$/.test(sp.get('from') ?? '')
    ? (sp.get('from') as string)
    : addDaysYYYYMMDD(to, -30);
  const format = sp.get('format');

  const { start } = istDayRangeISO(from);
  const { end } = istDayRangeISO(to);

  const [ordersRes, invoicesRes, paymentsRes, settlementsRes, allocsRes] = await Promise.all([
    auth.supabase
      .from('orders')
      .select('id, order_number, status, service_name_snapshot, source, created_at, completed_at, cancelled_at, final_total_paise, commission_paise_snapshot, worker_entitlement_paise_snapshot, assigned_worker_id, customer:customers(name, phone), worker:workers(name)')
      .gte('created_at', start)
      .lte('created_at', end)
      .order('created_at', { ascending: false }),
    auth.supabase.from('invoices').select('order_id, invoice_number, total_paise, subtotal_paise, gst_paise'),
    auth.supabase.from('customer_payments').select('order_id, amount_paise, payment_date, method'),
    auth.supabase.from('worker_settlements').select('id, settlement_number, worker_id, payment_date, total_amount_paise, method').gte('payment_date', from).lte('payment_date', to),
    auth.supabase.from('worker_settlement_allocations').select('order_id, amount_paise'),
  ]);

  if (ordersRes.error) return NextResponse.json({ error: ordersRes.error.message }, { status: 500 });

  const orders = ordersRes.data ?? [];
  const invByOrder = new Map<string, { invoice_number: string; total_paise: number }>();
  for (const inv of invoicesRes.data ?? []) {
    invByOrder.set(inv.order_id, { invoice_number: inv.invoice_number, total_paise: Number(inv.total_paise) });
  }
  const paidByOrder = new Map<string, number>();
  for (const p of paymentsRes.data ?? []) {
    paidByOrder.set(p.order_id, (paidByOrder.get(p.order_id) ?? 0) + Number(p.amount_paise));
  }
  const settledByOrder = new Map<string, number>();
  for (const a of allocsRes.data ?? []) {
    settledByOrder.set(a.order_id, (settledByOrder.get(a.order_id) ?? 0) + Number(a.amount_paise));
  }

  let completedCount = 0;
  let cancelledCount = 0;
  let billedPaise = 0;
  let collectedOnOrdersPaise = 0;
  let customerDuesPaise = 0;
  let earnedCommissionPaise = 0;
  let workerEntitledPaise = 0;
  let workerPendingPaise = 0;

  const byWorker = new Map<string, { name: string; completed: number; cancelled: number; billed_paise: number; commission_paise: number; entitled_paise: number; pending_paise: number }>();
  const byService = new Map<string, { name: string; orders: number; completed: number; billed_paise: number; commission_paise: number }>();

  for (const o of orders) {
    const inv = invByOrder.get(o.id);
    const workerName = (o.worker as unknown as { name: string } | null)?.name ?? 'Unassigned';
    const wKey = o.assigned_worker_id ?? 'unassigned';
    const wRow = byWorker.get(wKey) ?? { name: workerName, completed: 0, cancelled: 0, billed_paise: 0, commission_paise: 0, entitled_paise: 0, pending_paise: 0 };

    const sRow = byService.get(o.service_name_snapshot) ?? { name: o.service_name_snapshot, orders: 0, completed: 0, billed_paise: 0, commission_paise: 0 };
    sRow.orders += 1;

    if (o.status === 'cancelled') {
      cancelledCount += 1;
      wRow.cancelled += 1;
    } else {
      const billed = inv?.total_paise ?? (o.status === 'completed' ? Number(o.final_total_paise) : 0);
      const collected = paidByOrder.get(o.id) ?? 0;
      billedPaise += billed;
      collectedOnOrdersPaise += collected;
      if (billed > collected) customerDuesPaise += billed - collected;

      if (o.status === 'completed') {
        completedCount += 1;
        const comm = Number(o.commission_paise_snapshot);
        const entitled = Number(o.worker_entitlement_paise_snapshot);
        const settled = settledByOrder.get(o.id) ?? 0;
        const pending = Math.max(0, entitled - settled);

        earnedCommissionPaise += comm;
        workerEntitledPaise += entitled;
        workerPendingPaise += pending;

        wRow.completed += 1;
        wRow.billed_paise += billed;
        wRow.commission_paise += comm;
        wRow.entitled_paise += entitled;
        wRow.pending_paise += pending;

        sRow.completed += 1;
        sRow.billed_paise += billed;
        sRow.commission_paise += comm;
      }
    }

    byWorker.set(wKey, wRow);
    byService.set(o.service_name_snapshot, sRow);
  }

  const collectedInPeriodPaise = (paymentsRes.data ?? [])
    .filter((p) => p.payment_date >= from && p.payment_date <= to)
    .reduce((sum, p) => sum + Number(p.amount_paise), 0);

  const workerPaidInPeriodPaise = (settlementsRes.data ?? []).reduce(
    (sum, s) => sum + Number(s.total_amount_paise),
    0
  );

  if (format === 'csv') {
    const csv = toCsv(
      [
        'Order #',
        'Invoice #',
        'Status',
        'Source',
        'Customer',
        'Phone',
        'Service',
        'Worker',
        'Created At',
        'Total (INR)',
        'Commission (INR)',
        'Worker Entitlement (INR)',
        'Collected (INR)',
        'Customer Due (INR)',
        'Worker Settled (INR)',
        'Worker Pending (INR)',
      ],
      orders.map((o) => {
        const inv = invByOrder.get(o.id);
        const customer = o.customer as unknown as { name: string; phone: string } | null;
        const worker = o.worker as unknown as { name: string } | null;
        const total = inv?.total_paise ?? Number(o.final_total_paise);
        const collected = paidByOrder.get(o.id) ?? 0;
        const settled = settledByOrder.get(o.id) ?? 0;
        const entitled = o.status === 'completed' ? Number(o.worker_entitlement_paise_snapshot) : 0;
        const fmt = (p: number) => (p / 100).toFixed(2);
        return [
          o.order_number,
          inv?.invoice_number ?? '',
          o.status,
          o.source,
          customer?.name ?? '',
          customer?.phone ?? '',
          o.service_name_snapshot,
          worker?.name ?? 'Unassigned',
          o.created_at,
          fmt(total),
          fmt(Number(o.commission_paise_snapshot)),
          fmt(entitled),
          fmt(collected),
          fmt(o.status === 'cancelled' ? 0 : Math.max(0, total - collected)),
          fmt(settled),
          fmt(Math.max(0, entitled - settled)),
        ];
      })
    );

    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="flasho-services-report-${from}-to-${to}.csv"`,
      },
    });
  }

  return NextResponse.json({
    range: { from, to },
    summary: {
      totalOrders: orders.length,
      completedCount,
      cancelledCount,
      billedPaise,
      collectedOnOrdersPaise,
      collectedInPeriodPaise,
      customerDuesPaise,
      earnedCommissionPaise,
      workerEntitledPaise,
      workerPaidInPeriodPaise,
      workerPendingPaise,
    },
    byWorker: Array.from(byWorker.values()).sort((a, b) => b.billed_paise - a.billed_paise),
    byService: Array.from(byService.values()).sort((a, b) => b.billed_paise - a.billed_paise),
  });
}
