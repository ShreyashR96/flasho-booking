import { describe, it, expect } from 'vitest';
import {
  calculateCommission,
  calculateGst,
  computeLineTotalPaise,
  formatDocNumber,
  formatINR,
  parsePercentToBps,
  parseRupeesToPaise,
} from '@/lib/money';
import { normalizePhone, isValidPhone, toWhatsAppPhone } from '@/lib/phone';
import { addMinutesISO, parseISTDateTimeLocal, rangesOverlap } from '@/lib/time';
import { escapeCsvCell, toCsv } from '@/lib/csv';
import {
  createOrderSchema,
  paymentCreateSchema,
  settlementCreateSchema,
} from '@/lib/validation';

describe('Money & Commission (integer paise)', () => {
  it('calculates ₹1,000 at 20% = ₹200 Flasho, ₹800 worker', () => {
    const totalPaise = parseRupeesToPaise('1000');
    const bps = parsePercentToBps('20');
    expect(totalPaise).toBe(100000);
    expect(bps).toBe(2000);

    const res = calculateCommission(totalPaise!, 'percent', bps!);
    expect(res.commissionPaise).toBe(20000);
    expect(res.workerEntitlementPaise).toBe(80000);
    expect(res.commissionPaise + res.workerEntitlementPaise).toBe(totalPaise);
    expect(formatINR(res.commissionPaise)).toBe('₹200');
    expect(formatINR(res.workerEntitlementPaise)).toBe('₹800');
  });

  it('calculates fixed commission accurately', () => {
    const res = calculateCommission(75000, 'fixed', 15000);
    expect(res.commissionPaise).toBe(15000);
    expect(res.workerEntitlementPaise).toBe(60000);
  });

  it('rejects commission exceeding order total', () => {
    expect(() => calculateCommission(50000, 'fixed', 60000)).toThrow(/cannot exceed/i);
    expect(() => calculateCommission(50000, 'percent', 11000)).toThrow(/cannot exceed 100%/i);
  });

  it('handles fractional paise rounding cleanly', () => {
    expect(parseRupeesToPaise('1,234.50')).toBe(123450);
    expect(parseRupeesToPaise('₹99.99')).toBe(9999);
    expect(parseRupeesToPaise('-10')).toBeNull();
    expect(parseRupeesToPaise('abc')).toBeNull();

    const res = calculateCommission(99900, 'percent', 1500);
    expect(res.commissionPaise + res.workerEntitlementPaise).toBe(99900);
  });

  it('does not apply GST unless explicitly enabled', () => {
    expect(calculateGst(100000, false, 1800)).toBe(0);
    expect(calculateGst(100000, true, 1800)).toBe(18000);
  });
});

describe('Phone normalization (duplicate protection)', () => {
  it('normalizes Indian phone formats to the same 10-digit key', () => {
    expect(normalizePhone('+91 98201 11223')).toBe('9820111223');
    expect(normalizePhone('09820111223')).toBe('9820111223');
    expect(normalizePhone('98201-11223')).toBe('9820111223');
    expect(isValidPhone('+91 98201 11223')).toBe(true);
    expect(isValidPhone('12345')).toBe(false);
  });
});

describe('Asia/Kolkata Scheduling & Overlap Detection', () => {
  it('parses IST datetime-local into UTC ISO and detects overlaps', () => {
    const startA = parseISTDateTimeLocal('2026-12-24T10:00')!;
    expect(startA).toBe('2026-12-24T04:30:00.000Z');
    const endA = addMinutesISO(startA, 90); // 10:00–11:30 IST

    const startB = parseISTDateTimeLocal('2026-12-24T11:00')!;
    const endB = addMinutesISO(startB, 60); // 11:00–12:00 IST
    expect(rangesOverlap(startA, endA, startB, endB)).toBe(true);

    const startC = parseISTDateTimeLocal('2026-12-24T11:30')!;
    const endC = addMinutesISO(startC, 60); // back-to-back 11:30–12:30 IST
    expect(rangesOverlap(startA, endA, startC, endC)).toBe(false);
  });
});

describe('CSV Export Safety', () => {
  it('escapes quotes/commas and neutralizes spreadsheet formula injection', () => {
    expect(escapeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(escapeCsvCell('+91 98201 11223')).toBe("'+91 98201 11223");
    expect(escapeCsvCell('Flat 4, "Green Park"')).toBe('"Flat 4, ""Green Park"""');
    const out = toCsv(['Name', 'Note'], [['Ananya', '=cmd']]);
    expect(out).toBe("Name,Note\r\nAnanya,'=cmd");
  });
});

describe('Zod Request Validation', () => {
  it('rejects non-positive payments and empty settlement allocations', () => {
    expect(
      paymentCreateSchema.safeParse({
        order_id: '00000000-0000-4000-8000-000000000001',
        amount_paise: 0,
        method: 'upi',
        payment_date: '2026-12-24',
      }).success
    ).toBe(false);

    expect(
      settlementCreateSchema.safeParse({
        worker_id: '00000000-0000-4000-8000-000000000002',
        payment_date: '2026-12-24',
        method: 'cash',
        allocations: [],
      }).success
    ).toBe(false);
  });

  it('accepts valid new order payload', () => {
    const parsed = createOrderSchema.safeParse({
      new_customer: { name: 'Ananya', phone: '9820111223', address: 'Andheri West' },
      service_name_snapshot: 'AC Deep Service',
      address: 'Andheri West, Mumbai',
      source: 'whatsapp',
      duration_mins: 90,
      quoted_total_paise: 100000,
      commission_type: 'percent',
      commission_value: 2000,
    });
    expect(parsed.success).toBe(true);
  });
});

describe('QA Regressions — Numbering, Line Items, Reconciliation & WhatsApp', () => {
  it('never truncates 6-digit or higher invoice, order, or settlement numbers', () => {
    expect(formatDocNumber('FLO', 260001, 6)).toBe('FLO-260001');
    expect(formatDocNumber('FLO', 260002, 6)).toBe('FLO-260002');
    expect(formatDocNumber('FLO', 1000000, 6)).toBe('FLO-1000000');
    expect(formatDocNumber('ORD', 1002, 5)).toBe('ORD-01002');
    expect(formatDocNumber('ORD', 100001, 5)).toBe('ORD-100001');
    expect(formatDocNumber('SET', 1001, 5)).toBe('SET-01001');
    expect(formatDocNumber('SET', 123456, 5)).toBe('SET-123456');
  });

  it('reconciles itemized order (₹1,000 + ₹250 add-on = ₹1,250) with commission and dues', () => {
    const mainLine = computeLineTotalPaise(1, 100000);
    const addonLine = computeLineTotalPaise(1, 25000);
    const totalPaise = mainLine + addonLine;
    expect(totalPaise).toBe(125000);

    const comm = calculateCommission(totalPaise, 'percent', 2000);
    expect(comm.commissionPaise).toBe(25000);
    expect(comm.workerEntitlementPaise).toBe(100000);

    const customerPaid = 50000;
    const customerDue = totalPaise - customerPaid;
    expect(customerDue).toBe(75000);

    const workerSettled = 40000;
    const workerDue = comm.workerEntitlementPaise - workerSettled;
    expect(workerDue).toBe(60000);
  });

  it('formats Indian numbers for manual WhatsApp draft links', () => {
    expect(toWhatsAppPhone('+91 98201 11223')).toBe('919820111223');
    expect(toWhatsAppPhone('09820111223')).toBe('919820111223');
    expect(toWhatsAppPhone('9820111223')).toBe('919820111223');
  });
});
