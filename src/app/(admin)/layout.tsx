import { redirect } from 'next/navigation';
import { getAdminSessionDetailed, isSupabaseConfigured } from '@/lib/auth';
import { AppShell } from '@/components/AppShell';
import { AccessDeniedCard } from '@/components/AccessDeniedCard';

export const dynamic = 'force-dynamic';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  if (!isSupabaseConfigured()) {
    redirect('/login?setup=required');
  }

  const result = await getAdminSessionDetailed();

  if (result.status === 'unauthenticated') {
    redirect('/login?error=session_expired');
  }

  if (result.status === 'email_mismatch') {
    return <AccessDeniedCard reason="email_mismatch" email={result.email} />;
  }

  if (result.status === 'not_in_allowlist') {
    return (
      <AccessDeniedCard
        reason="not_in_allowlist"
        email={result.email}
        userId={result.userId}
        dbError={result.dbError}
      />
    );
  }

  return <AppShell>{children}</AppShell>;
}
