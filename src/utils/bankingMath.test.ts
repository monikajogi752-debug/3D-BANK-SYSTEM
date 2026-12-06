import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessTransactionRisk,
  buildAmortizationSchedule,
  calculateMonthlyPaymentCents,
  convertCurrencyCents,
  formatCents,
  parseAmountToCents,
  sanitizeCsvCell,
  validateAccountNumber,
  validateEmail,
  validatePasswordStrength,
} from './bankingMath';

test('parseAmountToCents avoids floating point precision loss', () => {
  assert.equal(parseAmountToCents('19.99'), 1999);
  assert.equal(parseAmountToCents('0.10'), 10);
  assert.equal(parseAmountToCents('12500.5'), 1250050);
  assert.throws(() => parseAmountToCents('-50.00'));
  assert.throws(() => parseAmountToCents('0.00'));
  assert.throws(() => parseAmountToCents('12.345'));
});

test('formatCents formats USD, EUR, GBP accurately', () => {
  assert.equal(formatCents(123456, 'USD'), '$1,234.56');
  assert.equal(formatCents(99, 'EUR'), '€0.99');
  assert.equal(formatCents(-5025, 'GBP'), '-£50.25');
});

test('convertCurrencyCents converts across USD/EUR/GBP deterministically', () => {
  const res = convertCurrencyCents(100_00, 'USD', 'EUR');
  assert.equal(res.rate, 0.92);
  assert.equal(res.convertedCents, 92_00);
  const same = convertCurrencyCents(500_00, 'USD', 'USD');
  assert.equal(same.convertedCents, 500_00);
});

test('loan amortization settles remaining balance to exact zero cents', () => {
  const principal = 1_200_000; // $12,000.00
  const monthly = calculateMonthlyPaymentCents(principal, 7.5, 24);
  assert.ok(monthly > 50_000 && monthly < 60_000);
  const schedule = buildAmortizationSchedule(principal, 7.5, 24);
  assert.equal(schedule.length, 24);
  assert.equal(schedule[schedule.length - 1].remainingCents, 0);
  const totalPrincipalPaid = schedule.reduce((sum, r) => sum + r.principalCents, 0);
  assert.equal(totalPrincipalPaid, principal);
});

test('fraud detection flags high-value international or velocity anomalies', () => {
  const normal = assessTransactionRisk({
    amountCents: 25_000,
    averageTxCents: 20_000,
    recentTxCountInWindow: 1,
    isInternational: false,
  });
  assert.equal(normal.flagged, false);
  assert.equal(normal.decision, 'APPROVED');

  const highRisk = assessTransactionRisk({
    amountCents: 1_500_000, // $15,000
    averageTxCents: 40_000,
    recentTxCountInWindow: 2,
    isInternational: true,
  });
  assert.equal(highRisk.flagged, true);
  assert.equal(highRisk.decision, 'PENDING_REVIEW');
  assert.ok(highRisk.reasons.length >= 2);
});

test('validation and CSV formula escaping work as expected', () => {
  assert.equal(validateEmail('elena.vance@smartbank.io'), true);
  assert.equal(validateEmail('bad-email'), false);
  assert.equal(validatePasswordStrength('weak').valid, false);
  assert.equal(validatePasswordStrength('SmartBank2026!').valid, true);
  assert.equal(validateAccountNumber('SB-CHK-100428'), true);
  assert.equal(validateAccountNumber('DROP TABLE'), false);
  assert.equal(sanitizeCsvCell('=CMD|calc'), `"'=CMD|calc"`);
});
