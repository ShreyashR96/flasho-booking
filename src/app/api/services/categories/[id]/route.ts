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
    .from('service_categories')
    .select('id, name')
    .eq('id', id)
    .maybeSingle();

  if (fetchErr) return NextResponse.json({ error: fetchErr.message }, { status: 500 });
  if (!existing) return NextResponse.json({ error: 'Category not found' }, { status: 404 });

  const { error } = await auth.supabase.from('service_categories').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  await logActivity(auth.supabase, 'service_category', id, 'deleted', `Deleted category ${existing.name}`);
  return NextResponse.json({ deleted: true });
}
