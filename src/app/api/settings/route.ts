import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { settingsUpdateSchema } from '@/lib/validation';
import { logActivity } from '@/lib/queries';

export async function GET() {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const { data, error } = await auth.supabase
    .from('app_settings')
    .select('*')
    .eq('id', 1)
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ settings: data, adminEmail: auth.email });
}

export async function PUT(request: NextRequest) {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const body = await request.json().catch(() => null);
  const parsed = settingsUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid settings' }, { status: 400 });
  }

  if (parsed.data.default_commission_type === 'percent' && parsed.data.default_commission_value > 10000) {
    return NextResponse.json({ error: 'Default percentage commission cannot exceed 100%' }, { status: 400 });
  }

  const { data, error } = await auth.supabase
    .from('app_settings')
    .update(parsed.data)
    .eq('id', 1)
    .select('*')
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  await logActivity(auth.supabase, 'settings', '1', 'updated', 'Updated store & billing settings');
  return NextResponse.json({ settings: data });
}
