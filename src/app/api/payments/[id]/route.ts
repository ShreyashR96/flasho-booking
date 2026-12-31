import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { logActivity } from '@/lib/queries';

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const { id } = await params;

  const { data: existing, error: fetchErr } = await auth.supabase
    .from('customer_payments')
    .select('id, order_id, amount_paise, method, reference')
    .eq('id', id)
    .maybeSingle();

  if (fetchErr) return NextResponse.json({ error: fetchErr.message }, { status: 500 });
  if (!existing) return NextResponse.json({ error: 'Payment not found' }, { status: 404 });

  // Prevent deleting a payment that is referenced by a reversal entry
  const { data: rev } = await auth.supabase
    .from('customer_payments')
    .select('id')
    .eq('reverses_payment_id', id)
    .limit(1);

  if ((rev ?? []).length > 0) {
    return NextResponse.json(
      { error: 'This payment has a reversal entry. Delete the reversal entry first.' },
      { status: 409 }
    );
  }

  const { error } = await auth.supabase.from('customer_payments').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  await logActivity(
    auth.supabase,
    'payment',
    id,
    'deleted',
    `Deleted ${existing.method.toUpperCase()} payment of ₹${(Number(existing.amount_paise) / 100).toFixed(2)}`,
    { order_id: existing.order_id, amount_paise: existing.amount_paise, reference: existing.reference }
  );

  return NextResponse.json({ deleted: true });
}
