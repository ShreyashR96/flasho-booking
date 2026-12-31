'use client';

import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Image from 'next/image';
import { Lock, AlertCircle, Loader2, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';

function LoginForm() {
  const searchParams = useSearchParams();
  const setupRequired = searchParams.get('setup') === 'required';
  const sessionExpired = searchParams.get('error') === 'session_expired';
  const nextPath = searchParams.get('next') || '/';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const supabase = createClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (signInError) {
        setError(signInError.message);
        setLoading(false);
        return;
      }
      const target = nextPath.startsWith('/') ? nextPath : '/';
      // Full navigation ensures fresh Supabase auth cookies are immediately sent to server middleware/layout
      window.location.assign(target);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in');
      setLoading(false);
    }
  }

  return (
    <div
      className="min-h-screen flex items-center justify-center px-4 py-12"
      style={{
        background:
          'radial-gradient(circle at top center, #eaf7ed 0%, #f6f8f7 48%, #f1f5f3 100%)',
      }}
    >
      <div className="w-full max-w-[400px]">
        <div className="flex flex-col items-center mb-7 text-center">
          <Image
            src="/flasho-logo.png"
            alt="Flasho Services"
            width={180}
            height={52}
            priority
            className="h-11 w-auto object-contain mb-2"
          />
          <p className="text-xs font-medium tracking-wider uppercase text-slate-500">
            Flasho Services · Private Admin
          </p>
        </div>

        <div className="rounded-xl border border-slate-200/90 bg-white p-6 sm:p-7">
          <div className="flex items-center justify-between mb-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#1a1a2e]">
              <Lock className="h-4 w-4 text-flasho-600" />
              <span>Admin Sign In</span>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-flasho-50 px-2 py-0.5 text-[11px] font-medium text-flasho-700 border border-flasho-200">
              <ShieldCheck className="h-3 w-3" />
              Protected
            </span>
          </div>

          {setupRequired && (
            <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
              <p className="font-semibold">Supabase setup required</p>
              <p>
                Copy <code className="font-mono">.env.example</code> to{' '}
                <code className="font-mono">.env.local</code>, add your Supabase URL and anon key,
                run the SQL migrations in <code className="font-mono">supabase/migrations/</code>,
                and restart the server.
              </p>
            </div>
          )}

          {sessionExpired && !error && (
            <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              Your session expired or could not be verified. Please sign in again.
            </div>
          )}

          {error && (
            <div className="mb-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="email" className="block text-xs font-medium text-slate-700 mb-1.5">
                Admin Email
              </label>
              <input
                id="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@flasho.services"
                className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-[#1a1a2e] transition-colors"
              />
            </div>

            <div>
              <label htmlFor="password" className="block text-xs font-medium text-slate-700 mb-1.5">
                Password
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 pl-3 pr-10 py-2.5 text-sm text-[#1a1a2e] transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading || setupRequired}
              className="w-full inline-flex items-center justify-center rounded-lg bg-flasho-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-flasho-700 transition-colors disabled:opacity-50"
            >
              {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {loading ? 'Signing in…' : 'Sign in to Flasho Services'}
            </button>
          </form>

          <p className="mt-5 text-center text-[11px] text-slate-400">
            Single authorized administrator only · No public signup
          </p>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#f6f8f7]" />}>
      <LoginForm />
    </Suspense>
  );
}
