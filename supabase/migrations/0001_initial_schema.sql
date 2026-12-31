-- Flasho Operations — Initial Schema Migration (PostgreSQL / Supabase)
-- All monetary amounts are stored as integer paise (BIGINT). ₹1,000.00 = 100000 paise.
-- Timestamps are stored as TIMESTAMPTZ (displayed in Asia/Kolkata by the app).

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================
-- 1. Admin Allowlist & Authorization Helper
-- ============================================================
CREATE TABLE IF NOT EXISTS public.admin_users (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'admin' CHECK (role = 'admin'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users
    WHERE user_id = auth.uid()
  );
$$;

-- ============================================================
-- 2. Application Settings (Singleton row id = 1)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.app_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  store_name TEXT NOT NULL DEFAULT 'Flasho Operations',
  contact_phone TEXT NOT NULL DEFAULT '',
  contact_email TEXT NOT NULL DEFAULT '',
  store_address TEXT NOT NULL DEFAULT '',
  default_commission_type TEXT NOT NULL DEFAULT 'percent' CHECK (default_commission_type IN ('percent', 'fixed')),
  -- For percent: basis points (e.g. 2000 = 20.00%). For fixed: paise (e.g. 20000 = ₹200.00).
  default_commission_value BIGINT NOT NULL DEFAULT 2000 CHECK (default_commission_value >= 0),
  invoice_prefix TEXT NOT NULL DEFAULT 'FLO',
  next_invoice_number INTEGER NOT NULL DEFAULT 1001 CHECK (next_invoice_number >= 1),
  next_order_number INTEGER NOT NULL DEFAULT 1001 CHECK (next_order_number >= 1),
  next_settlement_number INTEGER NOT NULL DEFAULT 1001 CHECK (next_settlement_number >= 1),
  gst_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  -- Basis points: 1800 = 18.00%
  gst_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (gst_rate_bps >= 0 AND gst_rate_bps <= 5000),
  gst_number TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.app_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- ============================================================
-- 3. Service Categories & Services
-- ============================================================
CREATE TABLE IF NOT EXISTS public.service_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id UUID REFERENCES public.service_categories(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  default_price_paise BIGINT CHECK (default_price_paise IS NULL OR default_price_paise >= 0),
  default_commission_type TEXT CHECK (default_commission_type IS NULL OR default_commission_type IN ('percent', 'fixed')),
  default_commission_value BIGINT CHECK (default_commission_value IS NULL OR default_commission_value >= 0),
  default_duration_mins INTEGER NOT NULL DEFAULT 60 CHECK (default_duration_mins > 0 AND default_duration_mins <= 1440),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_services_category ON public.services(category_id);
CREATE INDEX IF NOT EXISTS idx_services_active ON public.services(active) WHERE archived_at IS NULL;

-- ============================================================
-- 4. Workers & Worker Skills
-- ============================================================
CREATE TABLE IF NOT EXISTS public.workers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  normalized_phone TEXT NOT NULL,
  area TEXT NOT NULL DEFAULT '',
  joining_date DATE NOT NULL DEFAULT (CURRENT_DATE AT TIME ZONE 'Asia/Kolkata')::DATE,
  notes TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_workers_normalized_phone ON public.workers(normalized_phone) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_workers_active ON public.workers(active);

CREATE TABLE IF NOT EXISTS public.worker_services (
  worker_id UUID NOT NULL REFERENCES public.workers(id) ON DELETE CASCADE,
  service_id UUID NOT NULL REFERENCES public.services(id) ON DELETE CASCADE,
  PRIMARY KEY (worker_id, service_id)
);

-- ============================================================
-- 5. Customers
-- ============================================================
CREATE TABLE IF NOT EXISTS public.customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  normalized_phone TEXT NOT NULL UNIQUE,
  address TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_customers_name ON public.customers(LOWER(name));
CREATE INDEX IF NOT EXISTS idx_customers_phone ON public.customers(normalized_phone);

-- ============================================================
-- 6. Orders & Assignment History
-- ============================================================
CREATE TABLE IF NOT EXISTS public.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number TEXT NOT NULL UNIQUE,
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  service_id UUID REFERENCES public.services(id) ON DELETE SET NULL,
  service_name_snapshot TEXT NOT NULL,
  address TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'call' CHECK (source IN ('call', 'whatsapp', 'other')),
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'assigned', 'in_progress', 'completed', 'cancelled')),
  scheduled_start TIMESTAMPTZ,
  scheduled_end TIMESTAMPTZ,
  duration_mins INTEGER NOT NULL DEFAULT 60 CHECK (duration_mins > 0 AND duration_mins <= 1440),
  notes TEXT NOT NULL DEFAULT '',
  quoted_total_paise BIGINT NOT NULL DEFAULT 0 CHECK (quoted_total_paise >= 0),
  final_total_paise BIGINT NOT NULL DEFAULT 0 CHECK (final_total_paise >= 0),
  commission_type_snapshot TEXT NOT NULL CHECK (commission_type_snapshot IN ('percent', 'fixed')),
  commission_value_snapshot BIGINT NOT NULL CHECK (commission_value_snapshot >= 0),
  commission_paise_snapshot BIGINT NOT NULL DEFAULT 0 CHECK (commission_paise_snapshot >= 0),
  worker_entitlement_paise_snapshot BIGINT NOT NULL DEFAULT 0 CHECK (worker_entitlement_paise_snapshot >= 0),
  assigned_worker_id UUID REFERENCES public.workers(id) ON DELETE RESTRICT,
  assigned_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  cancel_reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (commission_paise_snapshot <= final_total_paise),
  CHECK (commission_paise_snapshot + worker_entitlement_paise_snapshot = final_total_paise),
  CHECK (scheduled_end IS NULL OR scheduled_start IS NULL OR scheduled_end > scheduled_start)
);

CREATE INDEX IF NOT EXISTS idx_orders_status ON public.orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_scheduled_start ON public.orders(scheduled_start);
CREATE INDEX IF NOT EXISTS idx_orders_worker ON public.orders(assigned_worker_id);
CREATE INDEX IF NOT EXISTS idx_orders_customer ON public.orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_orders_service ON public.orders(service_id);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON public.orders(created_at DESC);

CREATE TABLE IF NOT EXISTS public.order_assignment_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  worker_id UUID REFERENCES public.workers(id) ON DELETE SET NULL,
  worker_name_snapshot TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('assigned', 'reassigned', 'unassigned')),
  note TEXT NOT NULL DEFAULT '',
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_assignment_history_order ON public.order_assignment_history(order_id, changed_at DESC);

-- ============================================================
-- 7. Invoices & Invoice Lines
-- ============================================================
CREATE TABLE IF NOT EXISTS public.invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number TEXT NOT NULL UNIQUE,
  order_id UUID NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE RESTRICT,
  customer_name_snapshot TEXT NOT NULL,
  customer_phone_snapshot TEXT NOT NULL,
  customer_address_snapshot TEXT NOT NULL,
  store_name_snapshot TEXT NOT NULL,
  store_contact_snapshot TEXT NOT NULL,
  store_address_snapshot TEXT NOT NULL DEFAULT '',
  gst_number_snapshot TEXT NOT NULL DEFAULT '',
  issue_date DATE NOT NULL DEFAULT (CURRENT_DATE AT TIME ZONE 'Asia/Kolkata')::DATE,
  subtotal_paise BIGINT NOT NULL CHECK (subtotal_paise >= 0),
  gst_enabled_snapshot BOOLEAN NOT NULL DEFAULT FALSE,
  gst_rate_bps_snapshot INTEGER NOT NULL DEFAULT 0 CHECK (gst_rate_bps_snapshot >= 0),
  gst_paise BIGINT NOT NULL DEFAULT 0 CHECK (gst_paise >= 0),
  total_paise BIGINT NOT NULL CHECK (total_paise >= 0),
  commission_paise_snapshot BIGINT NOT NULL CHECK (commission_paise_snapshot >= 0),
  worker_entitlement_paise_snapshot BIGINT NOT NULL CHECK (worker_entitlement_paise_snapshot >= 0),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (subtotal_paise + gst_paise = total_paise)
);

CREATE TABLE IF NOT EXISTS public.invoice_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id UUID NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  quantity NUMERIC(10, 2) NOT NULL CHECK (quantity > 0),
  unit_price_paise BIGINT NOT NULL CHECK (unit_price_paise >= 0),
  line_total_paise BIGINT NOT NULL CHECK (line_total_paise >= 0),
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_invoice_lines_invoice ON public.invoice_lines(invoice_id, sort_order);

-- ============================================================
-- 8. Customer Payments (with auditable reversals)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.customer_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  invoice_id UUID REFERENCES public.invoices(id) ON DELETE SET NULL,
  -- Positive for payments, negative for reversals
  amount_paise BIGINT NOT NULL CHECK (amount_paise <> 0),
  method TEXT NOT NULL CHECK (method IN ('cash', 'upi', 'bank', 'other')),
  payment_date DATE NOT NULL DEFAULT (CURRENT_DATE AT TIME ZONE 'Asia/Kolkata')::DATE,
  reference TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT UNIQUE,
  is_reversal BOOLEAN NOT NULL DEFAULT FALSE,
  reverses_payment_id UUID REFERENCES public.customer_payments(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((is_reversal = FALSE AND amount_paise > 0) OR (is_reversal = TRUE AND amount_paise < 0))
);

CREATE INDEX IF NOT EXISTS idx_customer_payments_order ON public.customer_payments(order_id);
CREATE INDEX IF NOT EXISTS idx_customer_payments_date ON public.customer_payments(payment_date DESC);

-- ============================================================
-- 9. Worker Settlements & Allocations
-- ============================================================
CREATE TABLE IF NOT EXISTS public.worker_settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  settlement_number TEXT NOT NULL UNIQUE,
  worker_id UUID NOT NULL REFERENCES public.workers(id) ON DELETE RESTRICT,
  payment_date DATE NOT NULL DEFAULT (CURRENT_DATE AT TIME ZONE 'Asia/Kolkata')::DATE,
  method TEXT NOT NULL CHECK (method IN ('cash', 'upi', 'bank', 'other')),
  reference TEXT NOT NULL DEFAULT '',
  total_amount_paise BIGINT NOT NULL CHECK (total_amount_paise <> 0),
  notes TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT UNIQUE,
  is_reversal BOOLEAN NOT NULL DEFAULT FALSE,
  reverses_settlement_id UUID REFERENCES public.worker_settlements(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_worker_settlements_worker ON public.worker_settlements(worker_id);
CREATE INDEX IF NOT EXISTS idx_worker_settlements_date ON public.worker_settlements(payment_date DESC);

CREATE TABLE IF NOT EXISTS public.worker_settlement_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  settlement_id UUID NOT NULL REFERENCES public.worker_settlements(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  amount_paise BIGINT NOT NULL CHECK (amount_paise <> 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_settlement_alloc_order ON public.worker_settlement_allocations(order_id);
CREATE INDEX IF NOT EXISTS idx_settlement_alloc_settlement ON public.worker_settlement_allocations(settlement_id);

-- ============================================================
-- 10. Activity Log
-- ============================================================
CREATE TABLE IF NOT EXISTS public.activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  summary TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_activity_logs_created_at ON public.activity_logs(created_at DESC);

-- ============================================================
-- 11. Updated-at trigger helper
-- ============================================================
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['app_settings', 'service_categories', 'services', 'workers', 'customers', 'orders']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;', t, t);
    EXECUTE format('CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();', t, t);
  END LOOP;
END;
$$;

-- ============================================================
-- 12. Atomic RPC Functions (SECURITY DEFINER + admin check)
-- ============================================================

-- 12a. Generate next unique order number atomically
CREATE OR REPLACE FUNCTION public.allocate_order_number()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_num INTEGER;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  UPDATE public.app_settings
  SET next_order_number = next_order_number + 1
  WHERE id = 1
  RETURNING next_order_number - 1 INTO v_num;

  RETURN 'ORD-' || LPAD(v_num::TEXT, 5, '0');
END;
$$;

-- 12b. Generate numbered invoice atomically from an order
CREATE OR REPLACE FUNCTION public.generate_order_invoice(
  p_order_id UUID,
  p_lines JSONB DEFAULT NULL,
  p_notes TEXT DEFAULT ''
)
RETURNS public.invoices
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_customer public.customers%ROWTYPE;
  v_settings public.app_settings%ROWTYPE;
  v_existing public.invoices%ROWTYPE;
  v_invoice public.invoices%ROWTYPE;
  v_invoice_number TEXT;
  v_subtotal BIGINT := 0;
  v_gst BIGINT := 0;
  v_total BIGINT := 0;
  v_line JSONB;
  v_qty NUMERIC(10, 2);
  v_unit_price BIGINT;
  v_line_total BIGINT;
  v_idx INTEGER := 0;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  IF v_order.status = 'cancelled' THEN
    RAISE EXCEPTION 'Cannot invoice a cancelled order';
  END IF;

  SELECT * INTO v_existing FROM public.invoices WHERE order_id = p_order_id;
  IF FOUND THEN
    RETURN v_existing;
  END IF;

  SELECT * INTO v_customer FROM public.customers WHERE id = v_order.customer_id;

  SELECT * INTO v_settings FROM public.app_settings WHERE id = 1 FOR UPDATE;
  v_invoice_number := v_settings.invoice_prefix || '-' || LPAD(v_settings.next_invoice_number::TEXT, 5, '0');

  UPDATE public.app_settings
  SET next_invoice_number = next_invoice_number + 1
  WHERE id = 1;

  IF p_lines IS NOT NULL AND jsonb_typeof(p_lines) = 'array' AND jsonb_array_length(p_lines) > 0 THEN
    FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
    LOOP
      v_qty := COALESCE((v_line->>'quantity')::NUMERIC(10,2), 1);
      v_unit_price := COALESCE((v_line->>'unit_price_paise')::BIGINT, 0);
      IF v_qty <= 0 OR v_unit_price < 0 THEN
        RAISE EXCEPTION 'Invalid invoice line values';
      END IF;
      v_line_total := ROUND(v_qty * v_unit_price)::BIGINT;
      v_subtotal := v_subtotal + v_line_total;
    END LOOP;
  ELSE
    v_subtotal := v_order.final_total_paise;
  END IF;

  IF v_settings.gst_enabled AND v_settings.gst_rate_bps > 0 THEN
    v_gst := ROUND((v_subtotal::NUMERIC * v_settings.gst_rate_bps) / 10000)::BIGINT;
  ELSE
    v_gst := 0;
  END IF;

  v_total := v_subtotal + v_gst;

  INSERT INTO public.invoices (
    invoice_number, order_id,
    customer_name_snapshot, customer_phone_snapshot, customer_address_snapshot,
    store_name_snapshot, store_contact_snapshot, store_address_snapshot, gst_number_snapshot,
    subtotal_paise, gst_enabled_snapshot, gst_rate_bps_snapshot, gst_paise, total_paise,
    commission_paise_snapshot, worker_entitlement_paise_snapshot, notes
  ) VALUES (
    v_invoice_number, v_order.id,
    v_customer.name, v_customer.phone, v_order.address,
    v_settings.store_name,
    TRIM(BOTH ' · ' FROM CONCAT_WS(' · ', NULLIF(v_settings.contact_phone, ''), NULLIF(v_settings.contact_email, ''))),
    v_settings.store_address,
    v_settings.gst_number,
    v_subtotal, v_settings.gst_enabled, v_settings.gst_rate_bps, v_gst, v_total,
    v_order.commission_paise_snapshot, v_order.worker_entitlement_paise_snapshot,
    COALESCE(p_notes, '')
  )
  RETURNING * INTO v_invoice;

  IF p_lines IS NOT NULL AND jsonb_typeof(p_lines) = 'array' AND jsonb_array_length(p_lines) > 0 THEN
    FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
    LOOP
      v_qty := COALESCE((v_line->>'quantity')::NUMERIC(10,2), 1);
      v_unit_price := COALESCE((v_line->>'unit_price_paise')::BIGINT, 0);
      v_line_total := ROUND(v_qty * v_unit_price)::BIGINT;
      INSERT INTO public.invoice_lines (invoice_id, description, quantity, unit_price_paise, line_total_paise, sort_order)
      VALUES (v_invoice.id, COALESCE(v_line->>'description', v_order.service_name_snapshot), v_qty, v_unit_price, v_line_total, v_idx);
      v_idx := v_idx + 1;
    END LOOP;
  ELSE
    INSERT INTO public.invoice_lines (invoice_id, description, quantity, unit_price_paise, line_total_paise, sort_order)
    VALUES (v_invoice.id, v_order.service_name_snapshot, 1, v_order.final_total_paise, v_order.final_total_paise, 0);
  END IF;

  INSERT INTO public.activity_logs (entity_type, entity_id, action, summary, metadata)
  VALUES ('invoice', v_invoice.id::TEXT, 'created', 'Generated invoice ' || v_invoice_number || ' for ' || v_order.order_number,
          jsonb_build_object('order_id', v_order.id, 'total_paise', v_total));

  RETURN v_invoice;
END;
$$;

-- 12c. Record customer payment atomically with idempotency & overpayment guard
CREATE OR REPLACE FUNCTION public.record_customer_payment(
  p_order_id UUID,
  p_amount_paise BIGINT,
  p_method TEXT,
  p_payment_date DATE,
  p_reference TEXT DEFAULT '',
  p_notes TEXT DEFAULT '',
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS public.customer_payments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing public.customer_payments%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_invoice public.invoices%ROWTYPE;
  v_bill_total BIGINT;
  v_collected BIGINT;
  v_payment public.customer_payments%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF p_amount_paise IS NULL OR p_amount_paise <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero';
  END IF;

  IF p_idempotency_key IS NOT NULL AND p_idempotency_key <> '' THEN
    SELECT * INTO v_existing FROM public.customer_payments WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN v_existing;
    END IF;
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  IF v_order.status = 'cancelled' THEN
    RAISE EXCEPTION 'Cannot record payment for a cancelled order';
  END IF;

  SELECT * INTO v_invoice FROM public.invoices WHERE order_id = p_order_id;
  v_bill_total := COALESCE(v_invoice.total_paise, v_order.final_total_paise);

  SELECT COALESCE(SUM(amount_paise), 0) INTO v_collected
  FROM public.customer_payments
  WHERE order_id = p_order_id;

  IF v_collected + p_amount_paise > v_bill_total THEN
    RAISE EXCEPTION 'Payment exceeds outstanding balance';
  END IF;

  INSERT INTO public.customer_payments (
    order_id, invoice_id, amount_paise, method, payment_date, reference, notes, idempotency_key
  ) VALUES (
    p_order_id, v_invoice.id, p_amount_paise, p_method,
    COALESCE(p_payment_date, (CURRENT_DATE AT TIME ZONE 'Asia/Kolkata')::DATE),
    COALESCE(p_reference, ''), COALESCE(p_notes, ''), NULLIF(p_idempotency_key, '')
  )
  RETURNING * INTO v_payment;

  INSERT INTO public.activity_logs (entity_type, entity_id, action, summary, metadata)
  VALUES ('payment', v_payment.id::TEXT, 'recorded',
          'Recorded ' || UPPER(p_method) || ' payment for ' || v_order.order_number,
          jsonb_build_object('order_id', p_order_id, 'amount_paise', p_amount_paise, 'method', p_method));

  RETURN v_payment;
END;
$$;

-- 12d. Auditable reversal of a customer payment
CREATE OR REPLACE FUNCTION public.reverse_customer_payment(
  p_payment_id UUID,
  p_reason TEXT
)
RETURNS public.customer_payments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_orig public.customer_payments%ROWTYPE;
  v_rev public.customer_payments%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT * INTO v_orig FROM public.customer_payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment not found';
  END IF;

  IF v_orig.is_reversal THEN
    RAISE EXCEPTION 'Cannot reverse a reversal entry';
  END IF;

  IF EXISTS (SELECT 1 FROM public.customer_payments WHERE reverses_payment_id = p_payment_id) THEN
    RAISE EXCEPTION 'Payment has already been reversed';
  END IF;

  INSERT INTO public.customer_payments (
    order_id, invoice_id, amount_paise, method, payment_date, reference, notes, is_reversal, reverses_payment_id
  ) VALUES (
    v_orig.order_id, v_orig.invoice_id, -v_orig.amount_paise, v_orig.method,
    (CURRENT_DATE AT TIME ZONE 'Asia/Kolkata')::DATE,
    'REV:' || v_orig.reference, COALESCE(p_reason, 'Reversal'), TRUE, v_orig.id
  )
  RETURNING * INTO v_rev;

  INSERT INTO public.activity_logs (entity_type, entity_id, action, summary, metadata)
  VALUES ('payment', v_rev.id::TEXT, 'reversed', 'Reversed payment of ' || v_orig.amount_paise || ' paise',
          jsonb_build_object('reverses_payment_id', p_payment_id, 'reason', p_reason));

  RETURN v_rev;
END;
$$;

-- 12e. Record worker settlement with order-level allocations atomically
CREATE OR REPLACE FUNCTION public.record_worker_settlement(
  p_worker_id UUID,
  p_payment_date DATE,
  p_method TEXT,
  p_reference TEXT DEFAULT '',
  p_notes TEXT DEFAULT '',
  p_idempotency_key TEXT DEFAULT NULL,
  p_allocations JSONB DEFAULT '[]'::JSONB
)
RETURNS public.worker_settlements
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing public.worker_settlements%ROWTYPE;
  v_worker public.workers%ROWTYPE;
  v_num INTEGER;
  v_settlement_number TEXT;
  v_settlement public.worker_settlements%ROWTYPE;
  v_alloc JSONB;
  v_order_id UUID;
  v_amount BIGINT;
  v_order public.orders%ROWTYPE;
  v_already_paid BIGINT;
  v_total BIGINT := 0;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF p_idempotency_key IS NOT NULL AND p_idempotency_key <> '' THEN
    SELECT * INTO v_existing FROM public.worker_settlements WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN v_existing;
    END IF;
  END IF;

  SELECT * INTO v_worker FROM public.workers WHERE id = p_worker_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Worker not found';
  END IF;

  IF jsonb_typeof(p_allocations) <> 'array' OR jsonb_array_length(p_allocations) = 0 THEN
    RAISE EXCEPTION 'At least one order allocation is required';
  END IF;

  -- Validate every allocation before inserting
  FOR v_alloc IN SELECT * FROM jsonb_array_elements(p_allocations)
  LOOP
    v_order_id := (v_alloc->>'order_id')::UUID;
    v_amount := (v_alloc->>'amount_paise')::BIGINT;

    IF v_amount IS NULL OR v_amount <= 0 THEN
      RAISE EXCEPTION 'Allocation amount must be greater than zero';
    END IF;

    SELECT * INTO v_order FROM public.orders WHERE id = v_order_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Order % not found', v_order_id;
    END IF;
    IF v_order.assigned_worker_id <> p_worker_id THEN
      RAISE EXCEPTION 'Order % does not belong to worker', v_order.order_number;
    END IF;
    IF v_order.status <> 'completed' THEN
      RAISE EXCEPTION 'Order % is not completed', v_order.order_number;
    END IF;

    SELECT COALESCE(SUM(amount_paise), 0) INTO v_already_paid
    FROM public.worker_settlement_allocations
    WHERE order_id = v_order_id;

    IF v_already_paid + v_amount > v_order.worker_entitlement_paise_snapshot THEN
      RAISE EXCEPTION 'Settlement allocation exceeds pending payable for %', v_order.order_number;
    END IF;

    v_total := v_total + v_amount;
  END LOOP;

  UPDATE public.app_settings
  SET next_settlement_number = next_settlement_number + 1
  WHERE id = 1
  RETURNING next_settlement_number - 1 INTO v_num;

  v_settlement_number := 'SET-' || LPAD(v_num::TEXT, 5, '0');

  INSERT INTO public.worker_settlements (
    settlement_number, worker_id, payment_date, method, reference, total_amount_paise, notes, idempotency_key
  ) VALUES (
    v_settlement_number, p_worker_id,
    COALESCE(p_payment_date, (CURRENT_DATE AT TIME ZONE 'Asia/Kolkata')::DATE),
    p_method, COALESCE(p_reference, ''), v_total, COALESCE(p_notes, ''), NULLIF(p_idempotency_key, '')
  )
  RETURNING * INTO v_settlement;

  FOR v_alloc IN SELECT * FROM jsonb_array_elements(p_allocations)
  LOOP
    INSERT INTO public.worker_settlement_allocations (settlement_id, order_id, amount_paise)
    VALUES (v_settlement.id, (v_alloc->>'order_id')::UUID, (v_alloc->>'amount_paise')::BIGINT);
  END LOOP;

  INSERT INTO public.activity_logs (entity_type, entity_id, action, summary, metadata)
  VALUES ('settlement', v_settlement.id::TEXT, 'recorded',
          'Recorded settlement ' || v_settlement_number || ' for ' || v_worker.name,
          jsonb_build_object('worker_id', p_worker_id, 'total_amount_paise', v_total, 'method', p_method));

  RETURN v_settlement;
END;
$$;
