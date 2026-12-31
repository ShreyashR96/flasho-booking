-- Flasho Operations — Strict Row Level Security (RLS)
-- Single authorized admin only. Zero access for anon or non-admin authenticated users.

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'admin_users',
    'app_settings',
    'service_categories',
    'services',
    'workers',
    'worker_services',
    'customers',
    'orders',
    'order_assignment_history',
    'invoices',
    'invoice_lines',
    'customer_payments',
    'worker_settlements',
    'worker_settlement_allocations',
    'activity_logs'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon;', tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_admin_all', tbl);
    IF tbl = 'admin_users' THEN
      -- Authenticated users may only read their own allowlist row (prevents enumeration)
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (user_id = auth.uid());',
        tbl || '_self_read', tbl
      );
    ELSE
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());',
        tbl || '_admin_all', tbl
      );
    END IF;
  END LOOP;
END;
$$;

-- Restrict RPC execution to authenticated users only (each function also checks public.is_admin())
REVOKE EXECUTE ON FUNCTION public.is_admin() FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

REVOKE EXECUTE ON FUNCTION public.allocate_order_number() FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.allocate_order_number() TO authenticated;

REVOKE EXECUTE ON FUNCTION public.generate_order_invoice(UUID, JSONB, TEXT) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.generate_order_invoice(UUID, JSONB, TEXT) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.record_customer_payment(UUID, BIGINT, TEXT, DATE, TEXT, TEXT, TEXT) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_customer_payment(UUID, BIGINT, TEXT, DATE, TEXT, TEXT, TEXT) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.reverse_customer_payment(UUID, TEXT) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.reverse_customer_payment(UUID, TEXT) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.record_worker_settlement(UUID, DATE, TEXT, TEXT, TEXT, TEXT, JSONB) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_worker_settlement(UUID, DATE, TEXT, TEXT, TEXT, TEXT, JSONB) TO authenticated;
