export type PaymentCurrency = 'USD' | 'LRD';
export type ManualCurrency = 'USD' | 'LD';
export type ManualNetwork = 'MTN MoMo';

export interface CreditPackage {
  id: 'd1' | 'd2' | 'd3';
  credits: number;
  label: string;
  priceUSD: number;
  isVIP?: boolean;
}

// Restored Manual Live Packages ($1 / $5 / $15 at rate 200)
export const VIMORE_MANUAL_PACKAGES: readonly CreditPackage[] = [
  { id: 'd1', credits: 100, label: 'Gem Spike', priceUSD: 1 },
  { id: 'd2', credits: 500, label: 'Vault Refill', priceUSD: 5 },
  { id: 'd3', credits: 1500, label: 'VIP Crystalline', priceUSD: 15, isVIP: true },
] as const;

export const MANUAL_PAYMENT_RECIPIENT = {
  name: 'Amos Kortu',
  mtnNumber: '0889322188',
  displayNumbers: '0889322188',
} as const;

// WIN - DISABLED UNTIL APPROVED - Set WIN_ENABLED=true to enable
export const VIMORE_CREDIT_PACKAGES: readonly CreditPackage[] = [
  { id: 'd1', credits: 100, label: 'Gem Spike', priceUSD: 1.05 },
  { id: 'd2', credits: 500, label: 'Vault Refill', priceUSD: 5.25 },
  { id: 'd3', credits: 1500, label: 'VIP Crystalline', priceUSD: 15.65, isVIP: true },
] as const;

export const WINAGGREGATOR_FEE_RATE = 0.04;
export const WINAGGREGATOR_NET_RATE = 0.96;
export const UNVERIFIED_COLLECTION_LIMIT_USD = 300;
export const UNVERIFIED_WITHDRAWAL_ALLOWANCE_USD = 200;

export function getCreditPackageById(id: string): CreditPackage | undefined {
  return VIMORE_CREDIT_PACKAGES.find((p) => p.id === id);
}

export function getManualPackageById(id: string): CreditPackage | undefined {
  return VIMORE_MANUAL_PACKAGES.find((p) => p.id === id);
}

export function computePackagePrice(pkg: CreditPackage, currency: PaymentCurrency | ManualCurrency, usdToLrdRate: number): number {
  if (currency === 'USD') {
    return Math.round(pkg.priceUSD * 100) / 100;
  }
  const safeRate = Number.isFinite(usdToLrdRate) && usdToLrdRate > 0 ? usdToLrdRate : 200;
  return Math.round(pkg.priceUSD * safeRate * 100) / 100;
}

export function formatCurrencyAmount(amount: number, currency: PaymentCurrency | 'LD'): string {
  const numeric = Number.isFinite(amount) ? amount : 0;
  const formatted = numeric.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return currency === 'USD' ? `$${formatted}` : `L$${formatted}`;
}

export function formatManualCurrencyAmount(amount: number, currency: PaymentCurrency | ManualCurrency): string {
  const numeric = Number.isFinite(amount) ? amount : 0;
  const hasFraction = Math.abs(numeric - Math.round(numeric)) > 0.001;
  const formatted = numeric.toLocaleString('en-US', {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: 2,
  });
  return currency === 'USD' ? `$${formatted}` : `L$${formatted}`;
}

export function generateManualRefCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `VBC-${suffix}`;
}

export function buildMtnMomoUssdDisplay(params: {
  currency: ManualCurrency | PaymentCurrency;
  amount: number;
  refCode: string;
}): string {
  // MTN MoMo Liberia *156*1*1* menu: 1 = LRD/LD, 2 = USD
  const curFlag = params.currency === 'USD' ? '2' : '1';
  const amtStr = String(Math.round(params.amount * 100) / 100);
  const cleanRef = String(params.refCode || 'VBC-PAY').replace(/[^A-Z0-9-]/gi, '').slice(0, 20);
  return `*156*1*1*${MANUAL_PAYMENT_RECIPIENT.mtnNumber}*${curFlag}*${amtStr}*${cleanRef}#`;
}

export function buildMtnMomoUssdHref(params: {
  currency: ManualCurrency | PaymentCurrency;
  amount: number;
  refCode: string;
}): string {
  const code = buildMtnMomoUssdDisplay(params);
  return `tel:${code.replace(/#/g, '%23')}`;
}

export function normalizeMsisdnInput(input: string): string {
  return String(input || '').replace(/[\s\-()+]/g, '').trim();
}

export function validateLiberiaMsisdn(input: string): { valid: boolean; normalized: string; error?: string } {
  const normalized = normalizeMsisdnInput(input);
  if (!normalized) {
    return { valid: false, normalized, error: 'Enter your MTN MoMo number (e.g. 231889322188).' };
  }
  if (!/^\d+$/.test(normalized)) {
    return { valid: false, normalized, error: 'Phone number must contain digits only.' };
  }
  if (!normalized.startsWith('231')) {
    return {
      valid: false,
      normalized,
      error: 'Number must start with 231 (remove the leading 0 and add 231, e.g. 23188xxxxxx).',
    };
  }
  if (normalized.length !== 12) {
    return {
      valid: false,
      normalized,
      error: `Number must be exactly 12 digits (currently ${normalized.length}). Format: 23188xxxxxx.`,
    };
  }
  return { valid: true, normalized };
}

export function maskMsisdn(msisdn: string): string {
  const clean = normalizeMsisdnInput(msisdn);
  if (clean.length < 8) return clean || '—';
  return `${clean.slice(0, 5)}***${clean.slice(-3)}`;
}
