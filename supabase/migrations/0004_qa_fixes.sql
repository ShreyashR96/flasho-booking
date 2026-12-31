-- Flasho Services — Forward Migration 0004 (QA Fixes)
-- 1. Fixes P0 LPAD truncation bug in invoice/order/settlement numbering (never truncates).
-- 2. Adds order_lines table for itemized extra services/materials with strict RLS.
-- 3. Guards generate_order_invoice to completed orders and uses order_lines when present.
-- 4. Updates default business name from 'Flasho Operations' to 'Flasho Services' without touching counters or history.
--
-- SAFETY: Does NOT reset counters, overwrite/reissue historical invoices, or delete any records.

-- ============================================================
-- 1. Never-truncating Document Number Formatter
-- ============================================================
CREATE OR REPLACE FUNCTION public.format_doc_number(
  p_prefix TEXT,
  p_num BIGINT,
  p_min_width INTEGER DEFAULT 5
)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT p_prefix || '-' || LPAD(
    p_num::TEXT,
    GREATEST(p_min_width, LENGTH(p_num::TEXT)),
    '0'
  );
$$;

-- ============================================================
-- 2. Order Line Items Table (itemized add-ons & materials)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.order_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  quantity NUMERIC(10, 2) NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit_price_paise BIGINT NOT NULL CHECK (unit_price_paise >= 0),
  line_total_paise BIGINT NOT NULL CHECK (line_total_paise >= 0),
  notes TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_lines_order ON public.order_lines(order_id, sort_order);

ALTER TABLE public.order_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_lines FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.order_lines FROM anon;
REVOKE ALL ON TABLE public.order_lines FROM PUBLIC;
DROP POLICY IF EXISTS order_lines_admin_all ON public.order_lines;
CREATE POLICY order_lines_admin_all ON public.order_lines
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ============================================================
-- 3. Update Branding Default Safely (preserves counters & history)
-- ============================================================
ALTER TABLE public.app_settings
  ALTER COLUMN store_name SET DEFAULT 'Flasho Services';

UPDATE public.app_settings
SET store_name = 'Flasho Services'
WHERE id = 1 AND store_name = 'Flasho Operations';

-- ============================================================
-- 4. Fix allocate_order_number (never truncates; preserves 5+ digits)
-- ============================================================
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

  RETURN public.format_doc_number('ORD', v_num::BIGINT, 5);
END;
$$;

-- ============================================================
-- 5. Fix generate_order_invoice:
--    - Never truncates 6+ digit invoice numbers (260001 -> FLO-260001)
--    - Atomic lock + idempotent return of existing invoice
--    - Requires order status = 'completed'
--    - Uses p_lines if passed, otherwise order_lines if present, otherwise single service snapshot line
-- ============================================================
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
  v_ol RECORD;
  v_has_order_lines BOOLEAN := FALSE;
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

  -- Idempotency: return existing invoice if already issued for this order
  SELECT * INTO v_existing FROM public.invoices WHERE order_id = p_order_id;
  IF FOUND THEN
    RETURN v_existing;
  END IF;

  IF v_order.status = 'cancelled' THEN
    RAISE EXCEPTION 'Cannot invoice a cancelled order';
  END IF;

  IF v_order.status <> 'completed' THEN
    RAISE EXCEPTION 'Complete the order before generating a final invoice (current status: %)', v_order.status;
  END IF;

  SELECT * INTO v_customer FROM public.customers WHERE id = v_order.customer_id;
  SELECT * INTO v_settings FROM public.app_settings WHERE id = 1 FOR UPDATE;

  -- Allocate next unique invoice number WITHOUT truncation (min width 6: 260001 -> FLO-260001)
  v_invoice_number := public.format_doc_number(
    v_settings.invoice_prefix,
    v_settings.next_invoice_number::BIGINT,
    6
  );

  -- Guard against rare manual counter collision without overwriting existing invoices
  IF EXISTS (SELECT 1 FROM public.invoices WHERE invoice_number = v_invoice_number) THEN
    RAISE EXCEPTION 'Invoice number % already exists. Update Next Invoice Number in Settings to an unused number.', v_invoice_number;
  END IF;

  UPDATE public.app_settings
  SET next_invoice_number = next_invoice_number + 1
  WHERE id = 1;

  -- Determine subtotal source: explicit p_lines > saved order_lines > order.final_total_paise
  SELECT EXISTS (SELECT 1 FROM public.order_lines WHERE order_id = p_order_id) INTO v_has_order_lines;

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
  ELSIF v_has_order_lines THEN
    SELECT COALESCE(SUM(line_total_paise), 0) INTO v_subtotal
    FROM public.order_lines
    WHERE order_id = p_order_id;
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
  ELSIF v_has_order_lines THEN
    FOR v_ol IN
      SELECT description, quantity, unit_price_paise, line_total_paise, sort_order
      FROM public.order_lines
      WHERE order_id = p_order_id
      ORDER BY sort_order ASC, created_at ASC
    LOOP
      INSERT INTO public.invoice_lines (invoice_id, description, quantity, unit_price_paise, line_total_paise, sort_order)
      VALUES (v_invoice.id, v_ol.description, v_ol.quantity, v_ol.unit_price_paise, v_ol.line_total_paise, v_ol.sort_order);
    END LOOP;
  ELSE
    INSERT INTO public.invoice_lines (invoice_id, description, quantity, unit_price_paise, line_total_paise, sort_order)
    VALUES (v_invoice.id, v_order.service_name_snapshot, 1, v_order.final_total_paise, v_order.final_total_paise, 0);
  END IF;

  INSERT INTO public.activity_logs (entity_type, entity_id, action, summary, metadata)
  VALUES ('invoice', v_invoice.id::TEXT, 'created',
          'Generated invoice ' || v_invoice_number || ' for ' || v_order.order_number,
          jsonb_build_object('order_id', v_order.id, 'total_paise', v_total));

  RETURN v_invoice;
END;
$$;

-- ============================================================
-- 6. Fix record_worker_settlement (never truncates; preserves 5+ digits)
-- ============================================================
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

  v_settlement_number := public.format_doc_number('SET', v_num::BIGINT, 5);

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

-- ============================================================
-- 7. Permissions matching 0002_rls_policies.sql
-- ============================================================
REVOKE EXECUTE ON FUNCTION public.format_doc_number(TEXT, BIGINT, INTEGER) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.format_doc_number(TEXT, BIGINT, INTEGER) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.allocate_order_number() FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.allocate_order_number() TO authenticated;
REVOKE EXECUTE ON FUNCTION public.generate_order_invoice(UUID, JSONB, TEXT) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.generate_order_invoice(UUID, JSONB, TEXT) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.record_worker_settlement(UUID, DATE, TEXT, TEXT, TEXT, TEXT, JSONB) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_worker_settlement(UUID, DATE, TEXT, TEXT, TEXT, TEXT, JSONB) TO authenticated;
