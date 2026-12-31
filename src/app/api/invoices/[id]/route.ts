import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const { id } = await params;

  const { data: invoice, error } = await auth.supabase
    .from('invoices')
    .select('*, lines:invoice_lines(*)')
    .eq('id', id)
    .maybeSingle();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!invoice) return NextResponse.json({ error: 'Invoice not found' }, { status: 404 });

  const [orderRes, paymentsRes] = await Promise.all([
    auth.supabase.from('orders').select('order_number, service_name_snapshot, status').eq('id', invoice.order_id).maybeSingle(),
    auth.supabase
      .from('customer_payments')
      .select('*')
      .eq('order_id', invoice.order_id)
      .order('payment_date', { ascending: true })
      .order('created_at', { ascending: true }),
  ]);

  const collected = (paymentsRes.data ?? []).reduce((sum, p) => sum + Number(p.amount_paise), 0);

  return NextResponse.json({
    invoice: {
      ...invoice,
      order_number: orderRes.data?.order_number ?? '',
      collected_paise: collected,
      outstanding_paise: Math.max(0, Number(invoice.total_paise) - collected),
    },
    payments: paymentsRes.data ?? [],
  });
}
