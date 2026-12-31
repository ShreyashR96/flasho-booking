import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { serviceSchema } from '@/lib/validation';
import { logActivity } from '@/lib/queries';

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const { id } = await params;
  const body = await request.json().catch(() => null);
  if (!body) return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });

  if (body.archive === true) {
    const { data, error } = await auth.supabase
      .from('services')
      .update({ active: false, archived_at: new Date().toISOString() })
      .eq('id', id)
      .select('*')
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    await logActivity(auth.supabase, 'service', id, 'archived', `Archived service ${data.name}`);
    return NextResponse.json({ service: data });
  }

  if (body.restore === true) {
    const { data, error } = await auth.supabase
      .from('services')
      .update({ active: true, archived_at: null })
      .eq('id', id)
      .select('*')
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    await logActivity(auth.supabase, 'service', id, 'restored', `Restored service ${data.name}`);
    return NextResponse.json({ service: data });
  }

  const parsed = serviceSchema.partial().safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 });
  }

  const { data, error } = await auth.supabase
    .from('services')
    .update(parsed.data)
    .eq('id', id)
    .select('*')
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  await logActivity(auth.supabase, 'service', id, 'updated', `Updated service ${data.name}`);
  return NextResponse.json({ service: data });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const { id } = await params;

  const { data: existing } = await auth.supabase
    .from('services')
    .select('id, name')
    .eq('id', id)
    .maybeSingle();

  if (!existing) return NextResponse.json({ error: 'Service not found' }, { status: 404 });

  const { data: orders } = await auth.supabase
    .from('orders')
    .select('id')
    .eq('service_id', id)
    .limit(1);

  if ((orders ?? []).length > 0) {
    return NextResponse.json(
      { error: `Cannot delete ${existing.name} because it is used in existing orders. Archive it instead.` },
      { status: 409 }
    );
  }

  const { error } = await auth.supabase.from('services').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  await logActivity(auth.supabase, 'service', id, 'deleted', `Deleted service ${existing.name}`);
  return NextResponse.json({ deleted: true });
}
