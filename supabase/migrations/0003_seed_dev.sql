-- Flasho Operations — Isolated Development Seed Data
-- Run ONLY in a local/dev Supabase project. Never run against production.

INSERT INTO public.service_categories (name, sort_order) VALUES
  ('Electrical', 1),
  ('Plumbing', 2),
  ('AC & Appliance', 3),
  ('Cleaning', 4)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.services (category_id, name, description, default_price_paise, default_commission_type, default_commission_value, default_duration_mins)
SELECT c.id, s.name, s.description, s.price_paise, s.comm_type, s.comm_val, s.duration_mins
FROM (VALUES
  ('Electrical', 'Fan Repair / Installation', 'Ceiling or exhaust fan fitting and repair', 50000, 'percent', 2000, 60),
  ('Electrical', 'Switchboard & Wiring', 'Socket, switch replacement and minor wiring', 80000, 'percent', 2000, 90),
  ('Plumbing', 'Leak & Tap Repair', 'Pipe leak, tap, or valve replacement', 45000, 'fixed', 10000, 60),
  ('Plumbing', 'Bathroom Fitting', 'Shower, faucet, or flush tank service', 120000, 'percent', 2000, 120),
  ('AC & Appliance', 'AC Deep Service', 'Split/Window AC foam jet cleaning', 100000, 'percent', 2000, 90),
  ('AC & Appliance', 'RO Water Purifier Service', 'Filter inspection and servicing', 70000, 'fixed', 15000, 60),
  ('Cleaning', 'Home Deep Cleaning (2BHK)', 'Full room, kitchen, and bathroom cleaning', 350000, 'percent', 1800, 240)
) AS s(cat_name, name, description, price_paise, comm_type, comm_val, duration_mins)
JOIN public.service_categories c ON c.name = s.cat_name
WHERE NOT EXISTS (SELECT 1 FROM public.services WHERE name = s.name);

INSERT INTO public.workers (name, phone, normalized_phone, area, joining_date, notes) VALUES
  ('Ramesh Kumar', '+91 98201 11223', '9820111223', 'Andheri West', '2025-03-10', 'Senior electrician & AC tech'),
  ('Suresh Yadav', '+91 98202 33445', '9820233445', 'Bandra East', '2025-06-01', 'Plumbing specialist'),
  ('Imran Shaikh', '+91 98203 55667', '9820355667', 'Powai', '2025-09-15', 'AC & RO servicing')
ON CONFLICT DO NOTHING;

INSERT INTO public.worker_services (worker_id, service_id)
SELECT w.id, s.id
FROM public.workers w
CROSS JOIN public.services s
WHERE (w.normalized_phone = '9820111223' AND s.name IN ('Fan Repair / Installation', 'Switchboard & Wiring', 'AC Deep Service'))
   OR (w.normalized_phone = '9820233445' AND s.name IN ('Leak & Tap Repair', 'Bathroom Fitting'))
   OR (w.normalized_phone = '9820355667' AND s.name IN ('AC Deep Service', 'RO Water Purifier Service'))
ON CONFLICT DO NOTHING;

INSERT INTO public.customers (name, phone, normalized_phone, address, notes) VALUES
  ('Ananya Deshmukh', '+91 99100 10001', '9910010001', 'Flat 402, Green Park Residency, Andheri West, Mumbai', 'Prefers morning slots'),
  ('Vikram Joshi', '+91 99100 10002', '9910010002', '12B, Palm View, Bandra East, Mumbai', 'Call before arrival'),
  ('Priya Nair', '+91 99100 10003', '9910010003', '704, Hiranandani Gardens, Powai, Mumbai', '')
ON CONFLICT (normalized_phone) DO NOTHING;
