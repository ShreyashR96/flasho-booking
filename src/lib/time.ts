export const IST_TIMEZONE = 'Asia/Kolkata';

/**
 * Returns today's date in Asia/Kolkata as YYYY-MM-DD.
 */
export function todayIST(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function formatDateIST(value: string | Date | null | undefined): string {
  if (!value) return '—';
  // If YYYY-MM-DD date string, format directly without timezone shift
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'UTC',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(dt);
  }
  const dt = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(dt.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(dt);
}

export function formatDateTimeIST(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const dt = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(dt.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(dt);
}

export function formatTimeIST(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const dt = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(dt.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(dt);
}

/**
 * Convert an ISO timestamp to `YYYY-MM-DDTHH:mm` in Asia/Kolkata for `<input type="datetime-local">`.
 */
export function toISTDateTimeLocalInput(value: string | Date | null | undefined): string {
  if (!value) return '';
  const dt = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(dt.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(dt);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const hour = get('hour') === '24' ? '00' : get('hour');
  return `${get('year')}-${get('month')}-${get('day')}T${hour}:${get('minute')}`;
}

/**
 * Parse a `YYYY-MM-DDTHH:mm` string interpreted as Asia/Kolkata (+05:30) into a UTC ISO string.
 */
export function parseISTDateTimeLocal(localValue: string | null | undefined): string | null {
  if (!localValue) return null;
  const trimmed = localValue.trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) return null;
  const dt = new Date(`${trimmed}:00+05:30`);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString();
}

export function addMinutesISO(isoStart: string, durationMins: number): string {
  const dt = new Date(isoStart);
  dt.setMinutes(dt.getMinutes() + durationMins);
  return dt.toISOString();
}

export function istDayRangeISO(dateYYYYMMDD: string): { start: string; end: string } {
  const start = new Date(`${dateYYYYMMDD}T00:00:00+05:30`).toISOString();
  const end = new Date(`${dateYYYYMMDD}T23:59:59.999+05:30`).toISOString();
  return { start, end };
}

/**
 * True if [startA, endA) and [startB, endB) overlap in time.
 */
export function rangesOverlap(
  startA: string | null | undefined,
  endA: string | null | undefined,
  startB: string | null | undefined,
  endB: string | null | undefined
): boolean {
  if (!startA || !endA || !startB || !endB) return false;
  const a0 = new Date(startA).getTime();
  const a1 = new Date(endA).getTime();
  const b0 = new Date(startB).getTime();
  const b1 = new Date(endB).getTime();
  if ([a0, a1, b0, b1].some(Number.isNaN)) return false;
  return a0 < b1 && b0 < a1;
}

export function addDaysYYYYMMDD(dateYYYYMMDD: string, days: number): string {
  const [y, m, d] = dateYYYYMMDD.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}
