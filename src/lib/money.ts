export type CommissionType = 'percent' | 'fixed';

export interface CommissionResult {
  commissionPaise: number;
  workerEntitlementPaise: number;
}

export function formatINR(paise: number, options?: { showPaise?: boolean }): string {
  const safePaise = Number.isFinite(paise) ? Math.round(paise) : 0;
  const rupees = safePaise / 100;
  const showPaise = options?.showPaise ?? safePaise % 100 !== 0;

  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: showPaise ? 2 : 0,
    maximumFractionDigits: showPaise ? 2 : 0,
  }).format(rupees);
}

/**
 * Parse a user-entered rupee string (e.g. "1000", "1,000.50", "₹450") into integer paise.
 * Returns null if invalid or negative.
 */
export function parseRupeesToPaise(input: string | number): number | null {
  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input < 0) return null;
    return Math.round(input * 100);
  }
  const cleaned = input.replace(/[₹,\s]/g, '').trim();
  if (!cleaned) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [wholePart, fracPart = ''] = cleaned.split('.');
  const paise = Number(wholePart) * 100 + Number(fracPart.padEnd(2, '0'));
  if (!Number.isSafeInteger(paise) || paise < 0) return null;
  return paise;
}

export function paiseToRupeeInput(paise: number | null | undefined): string {
  if (paise == null || !Number.isFinite(paise)) return '';
  if (paise % 100 === 0) return String(paise / 100);
  return (paise / 100).toFixed(2);
}

/**
 * Parse percentage input (e.g. "20", "12.5") into basis points (2000, 1250).
 */
export function parsePercentToBps(input: string | number): number | null {
  const num = typeof input === 'number' ? input : Number(String(input).replace(/%/g, '').trim());
  if (!Number.isFinite(num) || num < 0 || num > 100) return null;
  return Math.round(num * 100);
}

export function bpsToPercentLabel(bps: number): string {
  const pct = bps / 100;
  return `${Number.isInteger(pct) ? pct : pct.toFixed(2).replace(/\.?0+$/, '')}%`;
}

/**
 * Calculate Flasho commission and worker entitlement in integer paise.
 * For `percent`, `commissionValue` is in basis points (2000 = 20.00%).
 * For `fixed`, `commissionValue` is in paise (20000 = ₹200.00).
 * Throws if commission would exceed total or inputs are invalid.
 */
export function calculateCommission(
  totalPaise: number,
  commissionType: CommissionType,
  commissionValue: number
): CommissionResult {
  if (!Number.isSafeInteger(totalPaise) || totalPaise < 0) {
    throw new Error('Total amount must be a non-negative integer in paise.');
  }
  if (!Number.isSafeInteger(commissionValue) || commissionValue < 0) {
    throw new Error('Commission value must be a non-negative integer.');
  }

  let commissionPaise: number;
  if (commissionType === 'percent') {
    if (commissionValue > 10000) {
      throw new Error('Percentage commission cannot exceed 100%.');
    }
    commissionPaise = Math.round((totalPaise * commissionValue) / 10000);
  } else {
    commissionPaise = commissionValue;
  }

  if (commissionPaise > totalPaise) {
    throw new Error(
      `Commission (${formatINR(commissionPaise)}) cannot exceed order total (${formatINR(totalPaise)}).`
    );
  }

  return {
    commissionPaise,
    workerEntitlementPaise: totalPaise - commissionPaise,
  };
}

export function calculateGst(subtotalPaise: number, gstEnabled: boolean, gstRateBps: number): number {
  if (!gstEnabled || gstRateBps <= 0) return 0;
  return Math.round((subtotalPaise * gstRateBps) / 10000);
}

export function formatCommissionRule(type: CommissionType, value: number): string {
  return type === 'percent' ? bpsToPercentLabel(value) : `${formatINR(value)} fixed`;
}

/**
 * Never-truncating document number formatter matching SQL public.format_doc_number.
 * e.g. formatDocNumber('FLO', 260001, 6) => 'FLO-260001'
 *      formatDocNumber('FLO', 1000000, 6) => 'FLO-1000000'
 *      formatDocNumber('ORD', 1002, 5) => 'ORD-01002'
 */
export function formatDocNumber(prefix: string, num: number, minWidth = 5): string {
  const safe = Math.max(0, Math.trunc(num));
  const raw = String(safe);
  const width = Math.max(minWidth, raw.length);
  return `${prefix}-${raw.padStart(width, '0')}`;
}

export function computeLineTotalPaise(quantity: number, unitPricePaise: number): number {
  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new Error('Quantity must be greater than zero.');
  }
  if (!Number.isSafeInteger(unitPricePaise) || unitPricePaise < 0) {
    throw new Error('Unit price must be a non-negative integer in paise.');
  }
  return Math.round(quantity * unitPricePaise);
}
