import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { customerSchema } from '@/lib/validation';
import { normalizePhone, isValidPhone } from '@/lib/phone';
import { logActivity } from '@/lib/queries';

export async function GET(request: NextRequest) {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const search = (request.nextUrl.searchParams.get('q') ?? '').trim().toLowerCase();
  const normSearch = normalizePhone(search);

  const [customersRes, ordersRes, invoicesRes, paymentsRes] = await Promise.all([
    auth.supabase.from('customers').select('*').order('created_at', { ascending: false }),
    auth.supabase.from('orders').select('id, customer_id, status, final_total_paise'),
    auth.supabase.from('invoices').select('order_id, total_paise'),
    auth.supabase.from('customer_payments').select('order_id, amount_paise'),
  ]);

  if (customersRes.error) return NextResponse.json({ error: customersRes.error.message }, { status: 500 });

  const invByOrder = new Map<string, number>();
  for (const inv of invoicesRes.data ?? []) invByOrder.set(inv.order_id, Number(inv.total_paise));
  const paidByOrder = new Map<string, number>();
  for (const p of paymentsRes.data ?? []) {
    paidByOrder.set(p.order_id, (paidByOrder.get(p.order_id) ?? 0) + Number(p.amount_paise));
  }

  const enriched = (customersRes.data ?? []).map((c) => {
    const myOrders = (ordersRes.data ?? []).filter((o) => o.customer_id === c.id && o.status !== 'cancelled');
    let billed = 0;
    let paid = 0;
    for (const o of myOrders) {
      const b = invByOrder.get(o.id) ?? (o.status === 'completed' ? Number(o.final_total_paise) : 0);
      billed += b;
      paid += paidByOrder.get(o.id) ?? 0;
    }
    return {
      ...c,
      order_count: myOrders.length,
      total_billed_paise: billed,
      outstanding_paise: Math.max(0, billed - paid),
    };
  });

  const filtered = search
    ? enriched.filter(
        (c) =>
          c.name.toLowerCase().includes(search) ||
          c.phone.toLowerCase().includes(search) ||
          (normSearch.length >= 3 && c.normalized_phone.includes(normSearch))
      )
    : enriched;

  return NextResponse.json({ customers: filtered });
}

export async function POST(request: NextRequest) {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const body = await request.json().catch(() => null);
  const parsed = customerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid customer' }, { status: 400 });
  }

  if (!isValidPhone(parsed.data.phone)) {
    return NextResponse.json({ error: 'Enter a valid 10–15 digit phone number' }, { status: 400 });
  }

  const normalized_phone = normalizePhone(parsed.data.phone);

  const { data: existing } = await auth.supabase
    .from('customers')
    .select('*')
    .eq('normalized_phone', normalized_phone)
    .maybeSingle();

  if (existing) {
    return NextResponse.json(
      { error: `Customer already exists: ${existing.name} (${existing.phone})`, existing },
      { status: 409 }
    );
  }

  const { data, error } = await auth.supabase
    .from('customers')
    .insert({ ...parsed.data, normalized_phone })
    .select('*')
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  await logActivity(auth.supabase, 'customer', data.id, 'created', `Added customer ${data.name}`);
  return NextResponse.json({ customer: data }, { status: 201 });
}
