'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  ClipboardList,
  Plus,
  Users,
  Wrench,
  Layers,
  ReceiptIndianRupee,
  Wallet,
  BarChart3,
  Settings,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { ConfirmProvider } from './ConfirmDialog';
import { fastFetchJson } from '@/lib/fast-fetch';

const PREFETCH_API_MAP: Record<string, string[]> = {
  '/': ['/api/dashboard'],
  '/orders': ['/api/orders'],
  '/customers': ['/api/customers'],
  '/workers': ['/api/workers'],
  '/services': ['/api/services'],
  '/billing': ['/api/invoices', '/api/payments'],
  '/settlements': ['/api/settlements'],
  '/settings': ['/api/settings'],
};

const NAV_GROUPS = [
  {
    label: 'Operations',
    items: [
      { href: '/', label: 'Dashboard', icon: LayoutDashboard },
      { href: '/orders', label: 'Orders', icon: ClipboardList },
      { href: '/customers', label: 'Customers', icon: Users },
      { href: '/workers', label: 'Workers', icon: Wrench },
      { href: '/services', label: 'Services', icon: Layers },
    ],
  },
  {
    label: 'Finance',
    items: [
      { href: '/billing', label: 'Billing', icon: ReceiptIndianRupee },
      { href: '/settlements', label: 'Settlements', icon: Wallet },
      { href: '/reports', label: 'Reports', icon: BarChart3 },
    ],
  },
  {
    label: 'System',
    items: [{ href: '/settings', label: 'Settings', icon: Settings }],
  },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  // Fast keyboard shortcut: Alt + N opens New Order
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.altKey && (e.key === 'n' || e.key === 'N')) {
        e.preventDefault();
        router.push('/orders/new');
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [router]);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
    } catch {
      // Ignore if env isn't configured
    }
    router.push('/login');
    router.refresh();
  }

  function isActive(href: string) {
    if (href === '/') return pathname === '/';
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white border-r border-slate-200/90">
      {/* Flasho Brand Header */}
      <div className="flex items-center justify-between px-4 h-[68px] border-b border-slate-100">
        <Link
          href="/"
          className="flex flex-col items-start gap-0.5"
          onClick={() => setDrawerOpen(false)}
        >
          <Image
            src="/flasho-logo.png"
            alt="Flasho Services"
            width={162}
            height={44}
            priority
            className="h-10 w-auto object-contain"
          />
          <span className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase pl-0.5 leading-none">
            Flasho Services
          </span>
        </Link>
        <button
          type="button"
          onClick={() => setDrawerOpen(false)}
          className="lg:hidden p-1.5 rounded-md text-slate-500 hover:bg-slate-100"
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Primary CTA */}
      <div className="px-3 pt-3.5 pb-2">
        <Link
          href="/orders/new"
          onClick={() => setDrawerOpen(false)}
          className="flex w-full items-center justify-between rounded-lg bg-flasho-600 px-3 py-2.5 text-sm font-medium text-white hover:bg-flasho-700 transition-colors"
        >
          <span className="inline-flex items-center gap-1.5">
            <Plus className="h-4 w-4" strokeWidth={2.4} />
            New Order
          </span>
          <kbd className="hidden sm:inline-block rounded bg-flasho-700/80 px-1.5 py-0.5 text-[10px] font-medium text-flasho-50">
            Alt+N
          </kbd>
        </Link>
      </div>

      {/* Navigation Groups */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-2 space-y-4">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <div className="px-2.5 mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              {group.label}
            </div>
            <div className="space-y-0.5">
              {group.items.map(({ href, label, icon: Icon }) => {
                const active = isActive(href);
                return (
                  <Link
                    key={href}
                    href={href}
                    onMouseEnter={() => {
                      const urls = PREFETCH_API_MAP[href];
                      if (urls) {
                        for (const u of urls) {
                          fastFetchJson(u).catch(() => {});
                        }
                      }
                    }}
                    onClick={() => setDrawerOpen(false)}
                    className={`relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors ${
                      active
                        ? 'bg-flasho-50 text-flasho-700 font-medium'
                        : 'text-slate-600 hover:bg-slate-100/80 hover:text-[#1a1a2e]'
                    }`}
                  >
                    {active && (
                      <span
                        className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-flasho-600"
                        aria-hidden="true"
                      />
                    )}
                    <Icon
                      className={`h-4 w-4 shrink-0 ${active ? 'text-flasho-600' : 'text-slate-400'}`}
                    />
                    <span>{label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Sign Out */}
      <div className="border-t border-slate-100 p-2.5">
        <button
          type="button"
          onClick={handleLogout}
          disabled={loggingOut}
          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-slate-600 hover:bg-rose-50 hover:text-rose-700 transition-colors disabled:opacity-60"
        >
          <LogOut className="h-4 w-4 text-slate-400" />
          <span>{loggingOut ? 'Signing out…' : 'Sign out'}</span>
        </button>
      </div>
    </div>
  );

  return (
    <ConfirmProvider>
    <div className="min-h-screen flex bg-[#f6f8f7]">
      {/* Desktop fixed sidebar */}
      <aside className="no-print hidden lg:fixed lg:inset-y-0 lg:left-0 lg:flex lg:w-58 lg:flex-col z-30">
        {sidebarContent}
      </aside>

      {/* Mobile drawer */}
      {drawerOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden">
          <div className="fixed inset-0 bg-[#1a1a2e]/35 backdrop-blur-[1px]" onClick={() => setDrawerOpen(false)} />
          <aside className="fixed inset-y-0 left-0 w-64 max-w-[82vw] z-50">{sidebarContent}</aside>
        </div>
      )}

      {/* Main content area */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-58">
        {/* Mobile header */}
        <header className="no-print lg:hidden sticky top-0 z-20 flex items-center justify-between h-14 px-4 bg-white border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="p-1.5 -ml-1.5 rounded-md text-slate-600 hover:bg-slate-100"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <Image
              src="/flasho-logo.png"
              alt="Flasho"
              width={92}
              height={26}
              priority
              className="h-6 w-auto object-contain"
            />
          </div>
          <Link
            href="/orders/new"
            className="inline-flex items-center gap-1 rounded-md bg-flasho-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-flasho-700"
          >
            <Plus className="h-3.5 w-3.5" />
            Order
          </Link>
        </header>

        <main className="flex-1 px-4 py-5 sm:px-6 lg:px-8 max-w-[1380px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
    </ConfirmProvider>
  );
}
