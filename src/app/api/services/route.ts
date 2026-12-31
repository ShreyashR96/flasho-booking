import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { serviceCategorySchema, serviceSchema } from '@/lib/validation';
import { logActivity } from '@/lib/queries';

export async function GET(request: NextRequest) {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const includeArchived = request.nextUrl.searchParams.get('include_archived') === 'true';

  const [catRes, svcRes] = await Promise.all([
    auth.supabase
      .from('service_categories')
      .select('*')
      .order('sort_order', { ascending: true })
      .order('name', { ascending: true }),
    (() => {
      let q = auth.supabase
        .from('services')
        .select('*, category:service_categories(name)')
        .order('name', { ascending: true });
      if (!includeArchived) {
        q = q.is('archived_at', null);
      }
      return q;
    })(),
  ]);

  if (catRes.error) return NextResponse.json({ error: catRes.error.message }, { status: 500 });
  if (svcRes.error) return NextResponse.json({ error: svcRes.error.message }, { status: 500 });

  const services = (svcRes.data ?? []).map((s) => ({
    ...s,
    category_name: s.category?.name ?? null,
    category: undefined,
  }));

  return NextResponse.json({ categories: catRes.data ?? [], services });
}

export async function POST(request: NextRequest) {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const body = await request.json().catch(() => null);
  if (!body) return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });

  if (body.kind === 'category') {
    const parsed = serviceCategorySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid category' }, { status: 400 });
    }
    const { data, error } = await auth.supabase
      .from('service_categories')
      .insert(parsed.data)
      .select('*')
      .single();
    if (error) {
      return NextResponse.json(
        { error: error.code === '23505' ? 'Category already exists' : error.message },
        { status: error.code === '23505' ? 409 : 500 }
      );
    }
    await logActivity(auth.supabase, 'service_category', data.id, 'created', `Added category ${data.name}`);
    return NextResponse.json({ category: data }, { status: 201 });
  }

  const parsed = serviceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid service' }, { status: 400 });
  }

  if (
    parsed.data.default_commission_type === 'percent' &&
    parsed.data.default_commission_value != null &&
    parsed.data.default_commission_value > 10000
  ) {
    return NextResponse.json({ error: 'Percentage commission cannot exceed 100%' }, { status: 400 });
  }

  const { data, error } = await auth.supabase
    .from('services')
    .insert(parsed.data)
    .select('*')
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  await logActivity(auth.supabase, 'service', data.id, 'created', `Added service ${data.name}`);
  return NextResponse.json({ service: data }, { status: 201 });
}
