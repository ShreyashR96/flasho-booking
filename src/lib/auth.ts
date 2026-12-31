import { cache } from 'react';
import { NextResponse } from 'next/server';
import { createServerSupabase } from './supabase/server';

export function isSupabaseConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return Boolean(url && key && !url.includes('YOUR_PROJECT_REF'));
}

export interface AdminAuthResult {
  userId: string;
  email: string;
  supabase: Awaited<ReturnType<typeof createServerSupabase>>;
}

// Short-lived per-process admin allowlist cache (30s) to avoid repeating
// the identical SELECT on admin_users across parallel API calls.
const ADMIN_CACHE_TTL_MS = 30_000;
const adminAllowCache = new Map<string, { allowed: boolean; expiresAt: number }>();

async function checkAdminAllowlist(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  userId: string
): Promise<boolean> {
  const cached = adminAllowCache.get(userId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.allowed;
  }

  const { data: adminRow, error } = await supabase
    .from('admin_users')
    .select('user_id')
    .eq('user_id', userId)
    .maybeSingle();

  const allowed = !error && Boolean(adminRow);
  adminAllowCache.set(userId, { allowed, expiresAt: Date.now() + ADMIN_CACHE_TTL_MS });
  return allowed;
}

function isEmailAllowed(email: string): boolean {
  const allowedEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  if (!allowedEmail || allowedEmail === 'admin@example.com') return true;
  return email.toLowerCase() === allowedEmail;
}

export type AdminSessionStatus =
  | { status: 'ok'; auth: AdminAuthResult }
  | { status: 'unauthenticated'; auth: null }
  | { status: 'email_mismatch'; email: string; auth: null }
  | { status: 'not_in_allowlist'; email: string; userId: string; dbError?: string; auth: null };

export const getAdminSessionDetailed = cache(async (): Promise<AdminSessionStatus> => {
  if (!isSupabaseConfigured()) {
    return { status: 'unauthenticated', auth: null };
  }

  const supabase = await createServerSupabase();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user || !user.email) {
    return { status: 'unauthenticated', auth: null };
  }

  if (!isEmailAllowed(user.email)) {
    return { status: 'email_mismatch', email: user.email, auth: null };
  }

  const { data: adminRow, error: adminErr } = await supabase
    .from('admin_users')
    .select('user_id')
    .eq('user_id', user.id)
    .maybeSingle();

  if (adminErr || !adminRow) {
    return {
      status: 'not_in_allowlist',
      email: user.email,
      userId: user.id,
      dbError: adminErr?.message,
      auth: null,
    };
  }

  return {
    status: 'ok',
    auth: { userId: user.id, email: user.email, supabase },
  };
});

/**
 * Checks whether the current request is authenticated as an authorized single admin.
 * Memoized per request via React.cache().
 */
export const getAdminSession = cache(async (): Promise<AdminAuthResult | null> => {
  const result = await getAdminSessionDetailed();
  return result.status === 'ok' ? result.auth : null;
});

/**
 * API route guard: returns either `{ auth }` or a 401/403/503 NextResponse.
 */
export async function requireAdminApi(): Promise<
  | { auth: AdminAuthResult; response: null }
  | { auth: null; response: NextResponse }
> {
  if (!isSupabaseConfigured()) {
    return {
      auth: null,
      response: NextResponse.json(
        { error: 'Supabase is not configured. Add credentials to .env.local.' },
        { status: 503 }
      ),
    };
  }

  const supabase = await createServerSupabase();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user || !user.email) {
    return {
      auth: null,
      response: NextResponse.json({ error: 'Authentication required' }, { status: 401 }),
    };
  }

  if (!isEmailAllowed(user.email)) {
    return {
      auth: null,
      response: NextResponse.json({ error: 'Forbidden: unauthorized account' }, { status: 403 }),
    };
  }

  const allowed = await checkAdminAllowlist(supabase, user.id);
  if (!allowed) {
    return {
      auth: null,
      response: NextResponse.json({ error: 'Forbidden: admin access required' }, { status: 403 }),
    };
  }

  return {
    auth: { userId: user.id, email: user.email, supabase },
    response: null,
  };
}
