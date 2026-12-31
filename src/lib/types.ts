import type { CommissionType } from './money';

export type OrderStatus = 'new' | 'assigned' | 'in_progress' | 'completed' | 'cancelled';
export type OrderSource = 'call' | 'whatsapp' | 'other';
export type PaymentMethod = 'cash' | 'upi' | 'bank' | 'other';

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  new: 'New',
  assigned: 'Assigned',
  in_progress: 'In Progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export const ORDER_SOURCE_LABELS: Record<OrderSource, string> = {
  call: 'Phone Call',
  whatsapp: 'WhatsApp',
  other: 'Other',
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Cash',
  upi: 'UPI',
  bank: 'Bank Transfer',
  other: 'Other',
};

export interface AppSettings {
  id: number;
  store_name: string;
  contact_phone: string;
  contact_email: string;
  store_address: string;
  default_commission_type: CommissionType;
  default_commission_value: number;
  invoice_prefix: string;
  next_invoice_number: number;
  next_order_number: number;
  next_settlement_number: number;
  gst_enabled: boolean;
  gst_rate_bps: number;
  gst_number: string;
  updated_at: string;
}

export interface ServiceCategory {
  id: string;
  name: string;
  sort_order: number;
  active: boolean;
  created_at: string;
}

export interface ServiceItem {
  id: string;
  category_id: string | null;
  category_name?: string | null;
  name: string;
  description: string;
  default_price_paise: number | null;
  default_commission_type: CommissionType | null;
  default_commission_value: number | null;
  default_duration_mins: number;
  active: boolean;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Worker {
  id: string;
  name: string;
  phone: string;
  normalized_phone: string;
  area: string;
  joining_date: string;
  notes: string;
  active: boolean;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  service_ids?: string[];
  service_names?: string[];
  // Computed fields
  availability_status?: 'available' | 'busy' | 'inactive' | 'archived';
  active_jobs_count?: number;
  completed_jobs_count?: number;
  entitled_paise?: number;
  settled_paise?: number;
  pending_payable_paise?: number;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  normalized_phone: string;
  address: string;
  notes: string;
  created_at: string;
  updated_at: string;
  order_count?: number;
  total_billed_paise?: number;
  outstanding_paise?: number;
}

export interface Order {
  id: string;
  order_number: string;
  customer_id: string;
  service_id: string | null;
  service_name_snapshot: string;
  address: string;
  source: OrderSource;
  status: OrderStatus;
  scheduled_start: string | null;
  scheduled_end: string | null;
  duration_mins: number;
  notes: string;
  quoted_total_paise: number;
  final_total_paise: number;
  commission_type_snapshot: CommissionType;
  commission_value_snapshot: number;
  commission_paise_snapshot: number;
  worker_entitlement_paise_snapshot: number;
  assigned_worker_id: string | null;
  assigned_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  cancel_reason: string;
  created_at: string;
  updated_at: string;
  // Joined / computed
  customer_name?: string;
  customer_phone?: string;
  worker_name?: string | null;
  invoice_id?: string | null;
  invoice_number?: string | null;
  invoice_total_paise?: number | null;
  collected_paise?: number;
  outstanding_paise?: number;
  worker_settled_paise?: number;
  worker_pending_paise?: number;
}

export interface OrderLine {
  id?: string;
  order_id?: string;
  description: string;
  quantity: number;
  unit_price_paise: number;
  line_total_paise: number;
  notes?: string;
  sort_order?: number;
}

export interface InvoiceLine {
  id?: string;
  description: string;
  quantity: number;
  unit_price_paise: number;
  line_total_paise: number;
  sort_order?: number;
}

export interface Invoice {
  id: string;
  invoice_number: string;
  order_id: string;
  customer_name_snapshot: string;
  customer_phone_snapshot: string;
  customer_address_snapshot: string;
  store_name_snapshot: string;
  store_contact_snapshot: string;
  store_address_snapshot: string;
  gst_number_snapshot: string;
  issue_date: string;
  subtotal_paise: number;
  gst_enabled_snapshot: boolean;
  gst_rate_bps_snapshot: number;
  gst_paise: number;
  total_paise: number;
  commission_paise_snapshot: number;
  worker_entitlement_paise_snapshot: number;
  notes: string;
  created_at: string;
  lines?: InvoiceLine[];
  order_number?: string;
  collected_paise?: number;
  outstanding_paise?: number;
}

export interface CustomerPayment {
  id: string;
  order_id: string;
  invoice_id: string | null;
  amount_paise: number;
  method: PaymentMethod;
  payment_date: string;
  reference: string;
  notes: string;
  idempotency_key: string | null;
  is_reversal: boolean;
  reverses_payment_id: string | null;
  created_at: string;
  order_number?: string;
  customer_name?: string;
}

export interface WorkerSettlement {
  id: string;
  settlement_number: string;
  worker_id: string;
  worker_name?: string;
  payment_date: string;
  method: PaymentMethod;
  reference: string;
  total_amount_paise: number;
  notes: string;
  created_at: string;
  allocations?: {
    id: string;
    order_id: string;
    order_number?: string;
    amount_paise: number;
  }[];
}

export interface ActivityLog {
  id: string;
  entity_type: string;
  entity_id: string;
  action: string;
  summary: string;
  metadata: Record<string, unknown>;
  created_at: string;
}
