import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';

// PostgREST requires a filter for DELETE; `.not('id', 'is', null)` deletes all rows safely under admin RLS.
const TABLES_WITH_UUID_ID = [
  'worker_settlement_allocations',
  'worker_settlements',
  'customer_payments',
  'invoice_lines',
  'invoices',
  'order_lines',
  'order_assignment_history',
  'orders',
  'workers',
  'customers',
  'services',
  'service_categories',
  'activity_logs',
] as const;

export async function POST(request: NextRequest) {
  const { auth, response } = await requireAdminApi();
  if (response) return response;

  const body = await request.json().catch(() => null);
  if (!body || body.confirmation !== 'DELETE ALL DATA') {
    return NextResponse.json(
      { error: 'Type DELETE ALL DATA to confirm resetting the entire database.' },
      { status: 400 }
    );
  }

  // Clear join table first (composite PK, no `id` column)
  const { error: wsErr } = await auth.supabase
    .from('worker_services')
    .delete()
    .not('worker_id', 'is', null);
  if (wsErr && !wsErr.message.includes('does not exist')) {
    return NextResponse.json({ error: `worker_services: ${wsErr.message}` }, { status: 500 });
  }

  for (const table of TABLES_WITH_UUID_ID) {
    const { error } = await auth.supabase.from(table).delete().not('id', 'is', null);
    if (error) {
      // Allow missing optional tables (e.g. order_lines before migration 0004)
      if (table === 'order_lines' && (error.message.includes('does not exist') || error.message.includes('schema cache'))) {
        continue;
      }
      return NextResponse.json({ error: `Failed clearing ${table}: ${error.message}` }, { status: 500 });
    }
  }

  // Reset sequential document counters while preserving admin_users & store branding
  const { error: resetErr } = await auth.supabase
    .from('app_settings')
    .update({
      next_invoice_number: 1001,
      next_order_number: 1001,
      next_settlement_number: 1001,
    })
    .eq('id', 1);

  if (resetErr) {
    return NextResponse.json({ error: `Failed resetting counters: ${resetErr.message}` }, { status: 500 });
  }

  await auth.supabase.from('activity_logs').insert({
    entity_type: 'system',
    entity_id: 'database',
    action: 'reset',
    summary: 'Cleared all business data and reset document counters',
    metadata: { by: auth.email },
  });

  return NextResponse.json({ reset: true });
}
