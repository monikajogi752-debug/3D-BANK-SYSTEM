const FX_RATES_FROM_USD: Record<string, number> = {
  USD: 1.0,
  EUR: 0.92,
  GBP: 0.79,
};

const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: '$',
  EUR: '€',
  GBP: '£',
};

/**
 * Parses a decimal string or number into exact integer cents (BigDecimal-equivalent precision).
 * Throws an Error if invalid, negative, zero, or exceeds 2 decimal places.
 */
export function parseAmountToCents(raw: string | number): number {
  const str = typeof raw === 'number' ? raw.toFixed(2) : String(raw).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(str)) {
    throw new Error('Enter a valid positive amount with up to 2 decimal places.');
  }
  const [whole, frac = ''] = str.split('.');
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents <= 0) {
    throw new Error('Amount must be greater than zero.');
  }
  if (cents > 1_000_000_000_00) {
    throw new Error('Amount exceeds maximum single transaction limit.');
  }
  return cents;
}

export function formatCents(cents: number, currency: string = 'USD'): string {
  const symbol = CURRENCY_SYMBOLS[currency] ?? '$';
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(Math.round(cents));
  const dollars = Math.floor(abs / 100);
  const remainder = abs % 100;
  return `${sign}${symbol}${dollars.toLocaleString('en-US')}.${String(remainder).padStart(2, '0')}`;
}

export function getFxRate(fromCurrency: string, toCurrency: string): number {
  const from = FX_RATES_FROM_USD[fromCurrency] ?? 1.0;
  const to = FX_RATES_FROM_USD[toCurrency] ?? 1.0;
  return Number((to / from).toFixed(6));
}

export function convertCurrencyCents(
  cents: number,
  fromCurrency: string,
  toCurrency: string,
): { convertedCents: number; rate: number } {
  if (fromCurrency === toCurrency) {
    return { convertedCents: cents, rate: 1 };
  }
  const rate = getFxRate(fromCurrency, toCurrency);
  const convertedCents = Math.round(cents * rate);
  return { convertedCents, rate };
}

export function calculateMonthlyPaymentCents(
  principalCents: number,
  annualRatePercent: number,
  durationMonths: number,
): number {
  if (principalCents <= 0 || durationMonths <= 0) {
    throw new Error('Principal and duration must be positive.');
  }
  if (annualRatePercent <= 0) {
    return Math.ceil(principalCents / durationMonths);
  }
  const monthlyRate = annualRatePercent / 100 / 12;
  const factor = Math.pow(1 + monthlyRate, durationMonths);
  const payment = (principalCents * (monthlyRate * factor)) / (factor - 1);
  return Math.round(payment);
}

export interface AmortizationRow {
  installment: number;
  paymentCents: number;
  principalCents: number;
  interestCents: number;
  remainingCents: number;
}

export function buildAmortizationSchedule(
  principalCents: number,
  annualRatePercent: number,
  durationMonths: number,
): AmortizationRow[] {
  const monthlyRate = annualRatePercent / 100 / 12;
  const basePayment = calculateMonthlyPaymentCents(
    principalCents,
    annualRatePercent,
    durationMonths,
  );
  let remaining = principalCents;
  const rows: AmortizationRow[] = [];

  for (let i = 1; i <= durationMonths; i++) {
    const interestCents = Math.round(remaining * monthlyRate);
    let principalPortion = basePayment - interestCents;
    let paymentCents = basePayment;

    if (i === durationMonths || principalPortion >= remaining) {
      principalPortion = remaining;
      paymentCents = principalPortion + interestCents;
    }

    remaining = Math.max(0, remaining - principalPortion);
    rows.push({
      installment: i,
      paymentCents,
      principalCents: principalPortion,
      interestCents,
      remainingCents: remaining,
    });
  }
  return rows;
}

export interface FraudAssessmentInput {
  amountCents: number;
  averageTxCents: number;
  recentTxCountInWindow: number;
  isInternational: boolean;
  isNewBeneficiary?: boolean;
}

export interface FraudAssessmentResult {
  riskScore: number;
  flagged: boolean;
  reasons: string[];
  decision: 'APPROVED' | 'PENDING_REVIEW';
}

export function assessTransactionRisk(
  input: FraudAssessmentInput,
): FraudAssessmentResult {
  let score = 0;
  const reasons: string[] = [];

  if (input.amountCents >= 1_000_000) {
    // >= $10,000.00
    score += 45;
    reasons.push('High-value transfer (>= $10,000.00)');
  } else if (input.amountCents >= 500_000) {
    // >= $5,000.00
    score += 20;
    reasons.push('Elevated transfer amount (>= $5,000.00)');
  }

  if (input.isInternational) {
    score += 20;
    reasons.push('Cross-border international wire');
  }

  if (input.recentTxCountInWindow >= 4) {
    score += 35;
    reasons.push('High transaction velocity in 10-minute window');
  }

  if (input.averageTxCents > 0 && input.amountCents > input.averageTxCents * 5 && input.amountCents >= 250_000) {
    score += 25;
    reasons.push('Amount exceeds 5x historical account average');
  }

  if (input.isNewBeneficiary && input.amountCents >= 300_000) {
    score += 15;
    reasons.push('Large transfer to unverified new recipient');
  }

  const flagged = score >= 60;
  return {
    riskScore: Math.min(100, score),
    flagged,
    reasons,
    decision: flagged ? 'PENDING_REVIEW' : 'APPROVED',
  };
}

export function validateEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function validatePasswordStrength(password: string): { valid: boolean; message: string } {
  if (password.length < 8) {
    return { valid: false, message: 'Password must be at least 8 characters.' };
  }
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\d/.test(password)) {
    return {
      valid: false,
      message: 'Password must include uppercase, lowercase, and a number.',
    };
  }
  return { valid: true, message: 'Strong password' };
}

export function validateAccountNumber(accountNumber: string): boolean {
  return /^SB-[A-Z0-9-]{6,20}$/i.test(accountNumber.trim());
}

export function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const escaped = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${escaped.replace(/"/g, '""')}"`;
}
