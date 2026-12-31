import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const { id } = await params;
  const body = await request.json().catch(() => ({}));
  const reason = typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim() : 'Admin correction';

  const { data, error } = await auth.supabase.rpc('reverse_customer_payment', {
    p_payment_id: id,
    p_reason: reason,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ reversal: data }, { status: 201 });
}
