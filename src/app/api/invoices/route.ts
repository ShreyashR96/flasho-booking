import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { invoiceCreateSchema } from '@/lib/validation';

export async function GET() {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const [invRes, paymentsRes, ordersRes] = await Promise.all([
    auth.supabase.from('invoices').select('*').order('created_at', { ascending: false }),
    auth.supabase.from('customer_payments').select('order_id, amount_paise'),
    auth.supabase
      .from('orders')
      .select('id, order_number, status, service_name_snapshot, final_total_paise, completed_at, customer:customers(name, phone)'),
  ]);

  if (invRes.error) return NextResponse.json({ error: invRes.error.message }, { status: 500 });

  const paidByOrder = new Map<string, number>();
  for (const p of paymentsRes.data ?? []) {
    paidByOrder.set(p.order_id, (paidByOrder.get(p.order_id) ?? 0) + Number(p.amount_paise));
  }

  const orderMap = new Map<string, { order_number: string; status: string }>();
  const invoicedOrderIds = new Set<string>();
  for (const o of ordersRes.data ?? []) {
    orderMap.set(o.id, { order_number: o.order_number, status: o.status });
  }

  const invoices = (invRes.data ?? []).map((inv) => {
    invoicedOrderIds.add(inv.order_id);
    const collected = paidByOrder.get(inv.order_id) ?? 0;
    const total = Number(inv.total_paise);
    return {
      ...inv,
      order_number: orderMap.get(inv.order_id)?.order_number ?? '',
      collected_paise: collected,
      outstanding_paise: Math.max(0, total - collected),
    };
  });

  // Explicitly distinguish un-invoiced completed orders/receivables vs invoiced revenue & invoice dues
  const uninvoicedCompleted = (ordersRes.data ?? [])
    .filter((o) => o.status === 'completed' && !invoicedOrderIds.has(o.id))
    .map((o) => {
      const total = Number(o.final_total_paise);
      const collected = paidByOrder.get(o.id) ?? 0;
      const cust = o.customer as unknown as { name: string; phone: string } | null;
      return {
        order_id: o.id,
        order_number: o.order_number,
        service_name: o.service_name_snapshot,
        customer_name: cust?.name ?? '',
        customer_phone: cust?.phone ?? '',
        completed_at: o.completed_at,
        total_paise: total,
        collected_paise: collected,
        outstanding_paise: Math.max(0, total - collected),
      };
    });

  // Total customer receivables across active/completed non-cancelled orders (matching Reports)
  const invoicedDuePaise = invoices.reduce((s, i) => s + Number(i.outstanding_paise), 0);
  const uninvoicedDuePaise = uninvoicedCompleted.reduce((s, u) => s + u.outstanding_paise, 0);
  const totalInvoicedPaise = invoices.reduce((s, i) => s + Number(i.total_paise), 0);
  const totalCollectedPaise = (paymentsRes.data ?? []).reduce((s, p) => s + Number(p.amount_paise), 0);
  const collectedOnInvoicedPaise = invoices.reduce((s, i) => s + Number(i.collected_paise), 0);
  const uninvoicedCollectedPaise = Math.max(0, totalCollectedPaise - collectedOnInvoicedPaise);

  return NextResponse.json({
    invoices,
    uninvoicedCompleted,
    summary: {
      totalInvoicedPaise,
      totalCollectedPaise,
      collectedOnInvoicedPaise,
      uninvoicedCollectedPaise,
      invoicedDuePaise,
      uninvoicedTotalPaise: uninvoicedCompleted.reduce((s, u) => s + u.total_paise, 0),
      uninvoicedDuePaise,
      totalCustomerReceivablesPaise: invoicedDuePaise + uninvoicedDuePaise,
    },
  });
}

export async function POST(request: NextRequest) {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const body = await request.json().catch(() => null);
  const parsed = invoiceCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid invoice payload' }, { status: 400 });
  }

  // Verify order status before issuing a final numbered invoice
  const { data: order, error: ordErr } = await auth.supabase
    .from('orders')
    .select('id, status, order_number')
    .eq('id', parsed.data.order_id)
    .maybeSingle();

  if (ordErr) return NextResponse.json({ error: ordErr.message }, { status: 500 });
  if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });

  if (order.status === 'cancelled') {
    return NextResponse.json({ error: 'Cannot generate an invoice for a cancelled order.' }, { status: 400 });
  }
  if (order.status !== 'completed') {
    return NextResponse.json(
      { error: `Complete ${order.order_number} before generating a final invoice (current status: ${order.status.replace('_', ' ')}). Advance payments can still be recorded on the order.` },
      { status: 400 }
    );
  }

  // If caller didn't pass explicit lines, load saved order_lines if the table exists
  let lines = parsed.data.lines ?? null;
  if (!lines) {
    const { data: savedLines, error: linesErr } = await auth.supabase
      .from('order_lines')
      .select('description, quantity, unit_price_paise')
      .eq('order_id', parsed.data.order_id)
      .order('sort_order', { ascending: true });
    if (!linesErr && savedLines && savedLines.length > 0) {
      lines = savedLines.map((l) => ({
        description: l.description,
        quantity: Number(l.quantity),
        unit_price_paise: Number(l.unit_price_paise),
      }));
    }
  }

  const { data, error } = await auth.supabase.rpc('generate_order_invoice', {
    p_order_id: parsed.data.order_id,
    p_lines: lines,
    p_notes: parsed.data.notes ?? '',
  });

  if (error) {
    const isDuplicateKey = error.message.includes('invoices_invoice_number_key');
    return NextResponse.json(
      {
        error: isDuplicateKey
          ? 'Invoice number collision (6-digit LPAD truncation). Apply supabase/migrations/0004_qa_fixes.sql in Supabase SQL Editor and retry.'
          : error.message,
      },
      { status: isDuplicateKey ? 409 : 400 }
    );
  }

  return NextResponse.json({ invoice: data }, { status: 201 });
}
