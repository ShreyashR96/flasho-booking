import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { workerSchema } from '@/lib/validation';
import { normalizePhone, isValidPhone } from '@/lib/phone';
import { logActivity } from '@/lib/queries';
import { todayIST } from '@/lib/time';

export async function GET(request: NextRequest) {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const includeArchived = request.nextUrl.searchParams.get('include_archived') === 'true';
  const search = (request.nextUrl.searchParams.get('q') ?? '').trim().toLowerCase();

  let workerQuery = auth.supabase
    .from('workers')
    .select('*')
    .order('name', { ascending: true });
  if (!includeArchived) {
    workerQuery = workerQuery.is('archived_at', null);
  }

  const [workersRes, skillsRes, servicesRes, ordersRes, allocsRes] = await Promise.all([
    workerQuery,
    auth.supabase.from('worker_services').select('worker_id, service_id'),
    auth.supabase.from('services').select('id, name'),
    auth.supabase
      .from('orders')
      .select('id, assigned_worker_id, status, worker_entitlement_paise_snapshot, scheduled_start, scheduled_end')
      .not('assigned_worker_id', 'is', null),
    auth.supabase.from('worker_settlement_allocations').select('order_id, amount_paise'),
  ]);

  if (workersRes.error) return NextResponse.json({ error: workersRes.error.message }, { status: 500 });

  const serviceNameMap = new Map<string, string>();
  for (const s of servicesRes.data ?? []) serviceNameMap.set(s.id, s.name);

  const workerSkillIds = new Map<string, string[]>();
  for (const ws of skillsRes.data ?? []) {
    const arr = workerSkillIds.get(ws.worker_id) ?? [];
    arr.push(ws.service_id);
    workerSkillIds.set(ws.worker_id, arr);
  }

  const settledByOrder = new Map<string, number>();
  for (const a of allocsRes.data ?? []) {
    settledByOrder.set(a.order_id, (settledByOrder.get(a.order_id) ?? 0) + Number(a.amount_paise));
  }

  const enriched = (workersRes.data ?? []).map((w) => {
    const myOrders = (ordersRes.data ?? []).filter((o) => o.assigned_worker_id === w.id);
    const inProgress = myOrders.filter((o) => o.status === 'in_progress').length;
    const assigned = myOrders.filter((o) => o.status === 'assigned').length;
    const completed = myOrders.filter((o) => o.status === 'completed');

    let entitled = 0;
    let settled = 0;
    for (const o of completed) {
      entitled += Number(o.worker_entitlement_paise_snapshot);
      settled += settledByOrder.get(o.id) ?? 0;
    }

    const sIds = workerSkillIds.get(w.id) ?? [];
    const sNames = sIds.map((id) => serviceNameMap.get(id)).filter(Boolean) as string[];

    let availability_status: 'available' | 'busy' | 'inactive' | 'archived' = 'available';
    if (w.archived_at) availability_status = 'archived';
    else if (!w.active) availability_status = 'inactive';
    else if (inProgress > 0) availability_status = 'busy';

    return {
      ...w,
      service_ids: sIds,
      service_names: sNames,
      availability_status,
      active_jobs_count: inProgress + assigned,
      completed_jobs_count: completed.length,
      entitled_paise: entitled,
      settled_paise: settled,
      pending_payable_paise: Math.max(0, entitled - settled),
    };
  });

  const filtered = search
    ? enriched.filter(
        (w) =>
          w.name.toLowerCase().includes(search) ||
          w.phone.toLowerCase().includes(search) ||
          w.area.toLowerCase().includes(search) ||
          w.service_names.some((n: string) => n.toLowerCase().includes(search))
      )
    : enriched;

  return NextResponse.json({ workers: filtered });
}

export async function POST(request: NextRequest) {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const body = await request.json().catch(() => null);
  const parsed = workerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid worker' }, { status: 400 });
  }

  if (!isValidPhone(parsed.data.phone)) {
    return NextResponse.json({ error: 'Enter a valid 10–15 digit phone number' }, { status: 400 });
  }

  const normalized_phone = normalizePhone(parsed.data.phone);
  const { service_ids, ...workerFields } = parsed.data;

  const { data, error } = await auth.supabase
    .from('workers')
    .insert({
      ...workerFields,
      normalized_phone,
      joining_date: workerFields.joining_date || todayIST(),
    })
    .select('*')
    .single();

  if (error) {
    return NextResponse.json(
      { error: error.code === '23505' ? 'An active worker with this phone number already exists' : error.message },
      { status: error.code === '23505' ? 409 : 500 }
    );
  }

  if (service_ids.length > 0) {
    await auth.supabase.from('worker_services').insert(
      service_ids.map((service_id) => ({ worker_id: data.id, service_id }))
    );
  }

  await logActivity(auth.supabase, 'worker', data.id, 'created', `Added worker ${data.name}`);
  return NextResponse.json({ worker: { ...data, service_ids } }, { status: 201 });
}
