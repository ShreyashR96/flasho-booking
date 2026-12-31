import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { customerSchema } from '@/lib/validation';
import { normalizePhone, isValidPhone } from '@/lib/phone';
import { logActivity } from '@/lib/queries';

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const { id } = await params;

  const [customerRes, ordersRes, invoicesRes, paymentsRes] = await Promise.all([
    auth.supabase.from('customers').select('*').eq('id', id).maybeSingle(),
    auth.supabase
      .from('orders')
      .select('id, order_number, service_name_snapshot, status, source, scheduled_start, final_total_paise, created_at, worker:workers(name)')
      .eq('customer_id', id)
      .order('created_at', { ascending: false }),
    auth.supabase.from('invoices').select('id, order_id, invoice_number, total_paise'),
    auth.supabase.from('customer_payments').select('order_id, amount_paise'),
  ]);

  if (customerRes.error) return NextResponse.json({ error: customerRes.error.message }, { status: 500 });
  if (!customerRes.data) return NextResponse.json({ error: 'Customer not found' }, { status: 404 });

  const invByOrder = new Map<string, { id: string; invoice_number: string; total_paise: number }>();
  for (const inv of invoicesRes.data ?? []) {
    invByOrder.set(inv.order_id, { id: inv.id, invoice_number: inv.invoice_number, total_paise: Number(inv.total_paise) });
  }
  const paidByOrder = new Map<string, number>();
  for (const p of paymentsRes.data ?? []) {
    paidByOrder.set(p.order_id, (paidByOrder.get(p.order_id) ?? 0) + Number(p.amount_paise));
  }

  const orders = (ordersRes.data ?? []).map((o) => {
    const inv = invByOrder.get(o.id);
    const billed = inv?.total_paise ?? Number(o.final_total_paise);
    const collected = paidByOrder.get(o.id) ?? 0;
    return {
      ...o,
      invoice_id: inv?.id ?? null,
      invoice_number: inv?.invoice_number ?? null,
      collected_paise: collected,
      outstanding_paise: o.status === 'cancelled' ? 0 : Math.max(0, billed - collected),
    };
  });

  return NextResponse.json({ customer: customerRes.data, orders });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const { id } = await params;
  const body = await request.json().catch(() => null);
  const parsed = customerSchema.partial().safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 });
  }

  const updatePayload: Record<string, unknown> = { ...parsed.data };
  if (parsed.data.phone !== undefined) {
    if (!isValidPhone(parsed.data.phone)) {
      return NextResponse.json({ error: 'Enter a valid 10–15 digit phone number' }, { status: 400 });
    }
    updatePayload.normalized_phone = normalizePhone(parsed.data.phone);
  }

  const { data, error } = await auth.supabase
    .from('customers')
    .update(updatePayload)
    .eq('id', id)
    .select('*')
    .single();
  if (error) {
    return NextResponse.json(
      { error: error.code === '23505' ? 'Another customer already uses this phone number' : error.message },
      { status: error.code === '23505' ? 409 : 500 }
    );
  }

  await logActivity(auth.supabase, 'customer', id, 'updated', `Updated customer ${data.name}`);
  return NextResponse.json({ customer: data });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const { id } = await params;

  const { data: existing } = await auth.supabase
    .from('customers')
    .select('id, name, phone')
    .eq('id', id)
    .maybeSingle();

  if (!existing) return NextResponse.json({ error: 'Customer not found' }, { status: 404 });

  const { data: orders } = await auth.supabase
    .from('orders')
    .select('id')
    .eq('customer_id', id)
    .limit(1);

  if ((orders ?? []).length > 0) {
    return NextResponse.json(
      { error: `Cannot delete ${existing.name} because they have existing orders. Delete their orders first.` },
      { status: 409 }
    );
  }

  const { error } = await auth.supabase.from('customers').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  await logActivity(auth.supabase, 'customer', id, 'deleted', `Deleted customer ${existing.name} (${existing.phone})`);
  return NextResponse.json({ deleted: true });
}
