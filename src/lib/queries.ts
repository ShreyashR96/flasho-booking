import type { SupabaseClient } from '@supabase/supabase-js';
import { rangesOverlap } from './time';

export interface OverlapConflict {
  order_id: string;
  order_number: string;
  service_name_snapshot: string;
  scheduled_start: string;
  scheduled_end: string;
}

/**
 * Checks if a worker has any active (assigned/in_progress) orders overlapping [start, end).
 */
export async function findWorkerOverlaps(
  supabase: SupabaseClient,
  workerId: string,
  scheduledStart: string | null | undefined,
  scheduledEnd: string | null | undefined,
  excludeOrderId?: string
): Promise<OverlapConflict[]> {
  if (!scheduledStart || !scheduledEnd) return [];

  let query = supabase
    .from('orders')
    .select('id, order_number, service_name_snapshot, scheduled_start, scheduled_end')
    .eq('assigned_worker_id', workerId)
    .in('status', ['assigned', 'in_progress'])
    .not('scheduled_start', 'is', null)
    .not('scheduled_end', 'is', null);

  if (excludeOrderId) {
    query = query.neq('id', excludeOrderId);
  }

  const { data } = await query;
  if (!data) return [];

  return data
    .filter((o) => rangesOverlap(scheduledStart, scheduledEnd, o.scheduled_start, o.scheduled_end))
    .map((o) => ({
      order_id: o.id,
      order_number: o.order_number,
      service_name_snapshot: o.service_name_snapshot,
      scheduled_start: o.scheduled_start,
      scheduled_end: o.scheduled_end,
    }));
}

export async function logActivity(
  supabase: SupabaseClient,
  entityType: string,
  entityId: string,
  action: string,
  summary: string,
  metadata: Record<string, unknown> = {}
) {
  await supabase.from('activity_logs').insert({
    entity_type: entityType,
    entity_id: entityId,
    action,
    summary,
    metadata,
  });
}
