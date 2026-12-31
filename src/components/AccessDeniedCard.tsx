'use client';

import { useState } from 'react';
import { ShieldAlert, LogOut, Loader2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';

export function AccessDeniedCard({
  reason,
  email,
  userId,
  dbError,
}: {
  reason: 'email_mismatch' | 'not_in_allowlist';
  email: string;
  userId?: string;
  dbError?: string;
}) {
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
    } catch {
      // Ignore client errors and proceed to login
    }
    window.location.assign('/login');
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#f6f8f7] px-4 py-12">
      <div className="w-full max-w-md rounded-xl border border-rose-200 bg-white p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-600">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-semibold text-[#1a1a2e]">Admin access not enabled</h1>
            <p className="mt-1 text-xs text-slate-600">
              Signed in as <strong className="text-[#1a1a2e]">{email}</strong>
            </p>
          </div>
        </div>

        {reason === 'email_mismatch' ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
            <p className="font-semibold">Email does not match ADMIN_EMAIL</p>
            <p>
              Update the <code className="font-mono">ADMIN_EMAIL</code> environment variable in your
              hosting settings / <code className="font-mono">.env.local</code> to match{' '}
              <code className="font-mono">{email}</code> and redeploy/restart.
            </p>
          </div>
        ) : (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-1.5">
            <p className="font-semibold">Account missing from public.admin_users</p>
            <p>Run this in your Supabase SQL Editor to authorize this admin user:</p>
            {userId && (
              <pre className="overflow-x-auto rounded bg-white p-2 text-[11px] font-mono text-slate-800 border border-amber-200">
{`INSERT INTO public.admin_users (user_id, email, role)
VALUES ('${userId}', '${email}', 'admin')
ON CONFLICT (user_id) DO NOTHING;`}
              </pre>
            )}
            {dbError && <p className="text-rose-700">DB error: {dbError}</p>}
          </div>
        )}

        <button
          type="button"
          onClick={handleSignOut}
          disabled={signingOut}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#1a1a2e] px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {signingOut ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
          Sign out &amp; return to login
        </button>
      </div>
    </div>
  );
}
