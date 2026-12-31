import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { paymentCreateSchema } from '@/lib/validation';

export async function GET() {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const { data, error } = await auth.supabase
    .from('customer_payments')
    .select('*, order:orders(order_number, customer:customers(name))')
    .order('payment_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(200);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const payments = (data ?? []).map((p) => {
    const ord = p.order as unknown as { order_number: string; customer: { name: string } | null } | null;
    return {
      ...p,
      order_number: ord?.order_number ?? '',
      customer_name: ord?.customer?.name ?? '',
      order: undefined,
    };
  });

  return NextResponse.json({ payments });
}

export async function POST(request: NextRequest) {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const body = await request.json().catch(() => null);
  const parsed = paymentCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid payment payload' }, { status: 400 });
  }

  const { data, error } = await auth.supabase.rpc('record_customer_payment', {
    p_order_id: parsed.data.order_id,
    p_amount_paise: parsed.data.amount_paise,
    p_method: parsed.data.method,
    p_payment_date: parsed.data.payment_date,
    p_reference: parsed.data.reference,
    p_notes: parsed.data.notes,
    p_idempotency_key: parsed.data.idempotency_key ?? null,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ payment: data }, { status: 201 });
}
