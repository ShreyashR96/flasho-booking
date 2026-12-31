import { z } from 'zod';

export const commissionTypeSchema = z.enum(['percent', 'fixed']);
export const orderStatusSchema = z.enum(['new', 'assigned', 'in_progress', 'completed', 'cancelled']);
export const orderSourceSchema = z.enum(['call', 'whatsapp', 'other']);
export const paymentMethodSchema = z.enum(['cash', 'upi', 'bank', 'other']);

export const serviceCategorySchema = z.object({
  name: z.string().trim().min(1, 'Category name is required').max(80),
  sort_order: z.number().int().min(0).max(9999).optional().default(0),
  active: z.boolean().optional().default(true),
});

export const serviceSchema = z.object({
  category_id: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(1, 'Service name is required').max(120),
  description: z.string().trim().max(500).optional().default(''),
  default_price_paise: z.number().int().min(0).nullable().optional(),
  default_commission_type: commissionTypeSchema.nullable().optional(),
  default_commission_value: z.number().int().min(0).nullable().optional(),
  default_duration_mins: z.number().int().min(15).max(1440).optional().default(60),
  active: z.boolean().optional().default(true),
});

export const workerSchema = z.object({
  name: z.string().trim().min(1, 'Worker name is required').max(120),
  phone: z.string().trim().min(10, 'Valid phone number is required').max(20),
  area: z.string().trim().max(120).optional().default(''),
  joining_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  notes: z.string().trim().max(1000).optional().default(''),
  active: z.boolean().optional().default(true),
  service_ids: z.array(z.string().uuid()).optional().default([]),
});

export const customerSchema = z.object({
  name: z.string().trim().min(1, 'Customer name is required').max(120),
  phone: z.string().trim().min(10, 'Valid phone number is required').max(20),
  address: z.string().trim().max(500).optional().default(''),
  notes: z.string().trim().max(1000).optional().default(''),
});

export const createOrderSchema = z.object({
  customer_id: z.string().uuid().optional(),
  new_customer: customerSchema.optional(),
  service_id: z.string().uuid().nullable().optional(),
  service_name_snapshot: z.string().trim().min(1, 'Service name is required').max(160),
  address: z.string().trim().min(1, 'Service address is required').max(500),
  source: orderSourceSchema.default('call'),
  scheduled_start: z.string().nullable().optional(),
  duration_mins: z.number().int().min(15).max(1440).default(60),
  notes: z.string().trim().max(2000).optional().default(''),
  quoted_total_paise: z.number().int().min(0),
  final_total_paise: z.number().int().min(0).optional(),
  commission_type: commissionTypeSchema,
  commission_value: z.number().int().min(0),
  assigned_worker_id: z.string().uuid().nullable().optional(),
  allow_overlap: z.boolean().optional().default(false),
});

export const orderLineSchema = z.object({
  description: z.string().trim().min(1, 'Line description is required').max(200),
  quantity: z.number().positive('Quantity must be greater than 0').max(10000),
  unit_price_paise: z.number().int().min(0, 'Unit price cannot be negative'),
  notes: z.string().trim().max(300).optional().default(''),
});

export const updateOrderSchema = z.object({
  status: orderStatusSchema.optional(),
  address: z.string().trim().min(1).max(500).optional(),
  source: orderSourceSchema.optional(),
  scheduled_start: z.string().nullable().optional(),
  duration_mins: z.number().int().min(15).max(1440).optional(),
  notes: z.string().trim().max(2000).optional(),
  quoted_total_paise: z.number().int().min(0).optional(),
  final_total_paise: z.number().int().min(0).optional(),
  commission_type: commissionTypeSchema.optional(),
  commission_value: z.number().int().min(0).optional(),
  assigned_worker_id: z.string().uuid().nullable().optional(),
  cancel_reason: z.string().trim().max(500).optional(),
  assignment_note: z.string().trim().max(500).optional(),
  allow_overlap: z.boolean().optional().default(false),
  order_lines: z.array(orderLineSchema).min(1, 'At least one line item is required').optional(),
});

export const invoiceCreateSchema = z.object({
  order_id: z.string().uuid(),
  lines: z
    .array(
      z.object({
        description: z.string().trim().min(1).max(200),
        quantity: z.number().positive().max(10000),
        unit_price_paise: z.number().int().min(0),
      })
    )
    .optional(),
  notes: z.string().trim().max(1000).optional().default(''),
});

export const paymentCreateSchema = z.object({
  order_id: z.string().uuid(),
  amount_paise: z.number().int().positive('Amount must be greater than zero'),
  method: paymentMethodSchema,
  payment_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reference: z.string().trim().max(120).optional().default(''),
  notes: z.string().trim().max(500).optional().default(''),
  idempotency_key: z.string().trim().min(1).max(120).optional(),
});

export const settlementCreateSchema = z.object({
  worker_id: z.string().uuid(),
  payment_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  method: paymentMethodSchema,
  reference: z.string().trim().max(120).optional().default(''),
  notes: z.string().trim().max(500).optional().default(''),
  idempotency_key: z.string().trim().min(1).max(120).optional(),
  allocations: z
    .array(
      z.object({
        order_id: z.string().uuid(),
        amount_paise: z.number().int().positive(),
      })
    )
    .min(1, 'Select at least one order to settle'),
});

export const settingsUpdateSchema = z.object({
  store_name: z.string().trim().min(1).max(120),
  contact_phone: z.string().trim().max(40).optional().default(''),
  contact_email: z.string().trim().max(120).optional().default(''),
  store_address: z.string().trim().max(500).optional().default(''),
  default_commission_type: commissionTypeSchema,
  default_commission_value: z.number().int().min(0),
  invoice_prefix: z
    .string()
    .trim()
    .min(1)
    .max(12)
    .regex(/^[A-Za-z0-9-]+$/, 'Prefix can only contain letters, numbers, and hyphens'),
  next_invoice_number: z.number().int().min(1),
  gst_enabled: z.boolean(),
  gst_rate_bps: z.number().int().min(0).max(5000),
  gst_number: z.string().trim().max(40).optional().default(''),
});
