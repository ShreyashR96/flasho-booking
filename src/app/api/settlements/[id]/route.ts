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
    .from('worker_settlements')
    .select('id, settlement_number, worker_id, total_amount_paise, method, reference')
    .eq('id', id)
    .maybeSingle();

  if (fetchErr) return NextResponse.json({ error: fetchErr.message }, { status: 500 });
  if (!existing) return NextResponse.json({ error: 'Settlement not found' }, { status: 404 });

  // Deleting settlement cascades worker_settlement_allocations automatically
  const { error } = await auth.supabase.from('worker_settlements').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  await logActivity(
    auth.supabase,
    'settlement',
    id,
    'deleted',
    `Deleted settlement ${existing.settlement_number} (₹${(Number(existing.total_amount_paise) / 100).toFixed(2)})`,
    { worker_id: existing.worker_id, total_amount_paise: existing.total_amount_paise }
  );

  return NextResponse.json({ deleted: true });
}
