import { useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  FileText,
  Globe,
  Landmark,
  Lock,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Unlock,
  Users,
} from 'lucide-react';
import type {
  BankAccount,
  BankCard,
  BankTransaction,
  Beneficiary,
  BillPaymentRecord,
  LoanRecord,
  ScreenId,
} from '../../types/banking';
import { apiRequest } from '../../utils/api';
import {
  buildAmortizationSchedule,
  convertCurrencyCents,
  formatCents,
  sanitizeCsvCell,
} from '../../utils/bankingMath';
import { IncomeExpenseChart, SpendingAnalysisChart } from '../charts/BankingCharts';
import { SmartCard3D } from '../three/SmartCard3D';
import { SmartVault3D } from '../three/SmartVault3D';

interface CustomerViewsProps {
  screen: ScreenId;
  token: string;
  darkMode: boolean;
  accounts: BankAccount[];
  transactions: BankTransaction[];
  beneficiaries: Beneficiary[];
  cards: BankCard[];
  loans: LoanRecord[];
  bills: BillPaymentRecord[];
  monthlyStats: Array<{ month: string; income: number; expense: number }>;
  spendingByCategory: Array<{ category: string; amountCents: number }>;
  unreadNotifications: number;
  onNavigate: (s: ScreenId) => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export function CustomerViews({
  screen,
  token,
  darkMode,
  accounts,
  transactions,
  beneficiaries,
  cards,
  loans,
  bills,
  monthlyStats,
  spendingByCategory,
  unreadNotifications,
  onNavigate,
  onRefresh,
  onToast,
}: CustomerViewsProps) {
  // Dashboard calculations (convert multi-currency into USD equivalent for consolidated total)
  const totalBalanceUsdCents = accounts.reduce(
    (sum, a) => sum + convertCurrencyCents(a.balanceCents, a.currency, 'USD').convertedCents,
    0,
  );
  const availableUsdCents = accounts.reduce(
    (sum, a) => sum + convertCurrencyCents(a.availableBalanceCents, a.currency, 'USD').convertedCents,
    0,
  );

  // Account Actions State
  const [acctModal, setAcctModal] = useState<{ mode: 'deposit' | 'withdraw' | 'open'; account?: BankAccount } | null>(null);
  const [acctAmount, setAcctAmount] = useState('');
  const [acctDesc, setAcctDesc] = useState('');
  const [newAcctType, setNewAcctType] = useState('SAVINGS');
  const [newAcctCurrency, setNewAcctCurrency] = useState<'USD' | 'EUR' | 'GBP'>('USD');
  const [busy, setBusy] = useState(false);

  // Transfer State
  const [senderAcctId, setSenderAcctId] = useState<number>(accounts[0]?.accountId || 0);
  const [receiverAcctNum, setReceiverAcctNum] = useState('');
  const [transferAmount, setTransferAmount] = useState('');
  const [transferDesc, setTransferDesc] = useState('');
  const [isInternational, setIsInternational] = useState(false);
  const [swiftCode, setSwiftCode] = useState('DEUTDEFF');
  const [receipt, setReceipt] = useState<any | null>(null);

  // Transaction History filters
  const [txSearch, setTxSearch] = useState('');
  const [txTypeFilter, setTxTypeFilter] = useState('ALL');
  const [txStatusFilter, setTxStatusFilter] = useState('ALL');

  // Beneficiary form
  const [benForm, setBenForm] = useState({
    editingId: null as number | null,
    name: '',
    nickname: '',
    accountNumber: '',
    bankName: '3D SmartBank',
    swiftCode: 'SMBKUS33',
    country: 'United States',
    currency: 'USD',
  });

  // Bill payment form
  const [billForm, setBillForm] = useState({
    accountId: accounts[0]?.accountId || 0,
    billerName: 'Pacific Gas & Electric',
    category: 'ELECTRICITY',
    consumerNumber: 'PGE-9920148',
    amount: '',
  });

  // Loan form & schedule modal
  const [loanForm, setLoanForm] = useState({
    accountId: accounts[0]?.accountId || 0,
    loanType: 'PERSONAL',
    amount: '15000.00',
    durationMonths: '24',
    purpose: 'Home Office & Equipment',
  });
  const [scheduleLoan, setScheduleLoan] = useState<LoanRecord | null>(null);

  // Card 3D showcase state
  const [selectedCardIdx, setSelectedCardIdx] = useState(0);
  const [cardFlipped, setCardFlipped] = useState(false);
  const [revealedCvv, setRevealedCvv] = useState<string | null>(null);
  const [newCardTier, setNewCardTier] = useState<'PLATINUM_NAVY' | 'ROYAL_CYAN' | 'RESERVE_GOLD'>('ROYAL_CYAN');
  const [newCardType, setNewCardType] = useState<'DEBIT' | 'CREDIT'>('DEBIT');

  const activeAccountId = senderAcctId || accounts[0]?.accountId || 0;

  const downloadCsvTransactions = (rows: BankTransaction[]) => {
    const headers = ['Date', 'Reference', 'Type', 'Sender', 'Receiver', 'Amount', 'Currency', 'Status', 'Description'];
    const lines = [
      headers.join(','),
      ...rows.map((t) =>
        [
          sanitizeCsvCell(t.transactionDate),
          sanitizeCsvCell(t.referenceNumber),
          sanitizeCsvCell(t.transactionType),
          sanitizeCsvCell(t.senderAccountNumber || 'EXTERNAL'),
          sanitizeCsvCell(t.receiverAccountNumber || 'EXTERNAL'),
          sanitizeCsvCell((t.amountCents / 100).toFixed(2)),
          sanitizeCsvCell(t.currency),
          sanitizeCsvCell(t.transactionStatus),
          sanitizeCsvCell(t.description),
        ].join(','),
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `smartbank-statement-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('Account statement CSV downloaded.');
  };

  // Handlers
  const handleAccountAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!acctModal) return;
    setBusy(true);
    try {
      if (acctModal.mode === 'open') {
        await apiRequest('/api/accounts', {
          method: 'POST',
          token,
          body: { typeCode: newAcctType, currency: newAcctCurrency, initialDeposit: acctAmount || '0' },
        });
        onToast('New account opened successfully.');
      } else if (acctModal.account) {
        const endpoint = acctModal.mode === 'deposit'
          ? `/api/accounts/${acctModal.account.accountId}/deposit`
          : `/api/accounts/${acctModal.account.accountId}/withdraw`;
        const res = await apiRequest(endpoint, {
          method: 'POST',
          token,
          body: { amount: acctAmount, description: acctDesc || `${acctModal.mode} transaction` },
        });
        onToast(`${acctModal.mode === 'deposit' ? 'Deposit' : 'Withdrawal'} confirmed (${res.referenceNumber}).`);
      }
      setAcctModal(null);
      setAcctAmount('');
      setAcctDesc('');
      await onRefresh();
    } catch (err: any) {
      onToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const idempotencyKey = `web-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const res = await apiRequest('/api/transfers', {
        method: 'POST',
        token,
        body: {
          senderAccountId: activeAccountId,
          receiverAccountNumber: receiverAcctNum,
          amount: transferAmount,
          description: transferDesc || 'SmartBank Transfer',
          isInternational,
          swiftCode: isInternational ? swiftCode : undefined,
          idempotencyKey,
        },
      });
      setReceipt(res.receipt);
      setTransferAmount('');
      setTransferDesc('');
      await onRefresh();
      onToast(
        res.receipt.status === 'PENDING_REVIEW'
          ? 'Transfer flagged for compliance review.'
          : `Transfer completed (${res.receipt.referenceNumber}).`,
      );
    } catch (err: any) {
      onToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveBeneficiary = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (benForm.editingId) {
        await apiRequest(`/api/beneficiaries/${benForm.editingId}`, {
          method: 'PUT',
          token,
          body: benForm,
        });
        onToast('Beneficiary updated.');
      } else {
        await apiRequest('/api/beneficiaries', {
          method: 'POST',
          token,
          body: benForm,
        });
        onToast('Beneficiary added.');
      }
      setBenForm({
        editingId: null,
        name: '',
        nickname: '',
        accountNumber: '',
        bankName: '3D SmartBank',
        swiftCode: 'SMBKUS33',
        country: 'United States',
        currency: 'USD',
      });
      await onRefresh();
    } catch (err: any) {
      onToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteBeneficiary = async (id: number) => {
    try {
      await apiRequest(`/api/beneficiaries/${id}`, { method: 'DELETE', token });
      onToast('Beneficiary removed.');
      await onRefresh();
    } catch (err: any) {
      onToast(err.message, 'error');
    }
  };

  const handlePayBill = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest('/api/bills', {
        method: 'POST',
        token,
        body: { ...billForm, accountId: billForm.accountId || activeAccountId },
      });
      setBillForm((f) => ({ ...f, amount: '' }));
      await onRefresh();
      onToast(`Bill paid (${res.referenceNumber}).`);
    } catch (err: any) {
      onToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleApplyLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/api/loans', {
        method: 'POST',
        token,
        body: {
          accountId: loanForm.accountId || activeAccountId,
          loanType: loanForm.loanType,
          amount: loanForm.amount,
          durationMonths: Number(loanForm.durationMonths),
          purpose: loanForm.purpose,
        },
      });
      await onRefresh();
      onToast('Loan application submitted for review.');
    } catch (err: any) {
      onToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRepayLoan = async (loan: LoanRecord) => {
    setBusy(true);
    try {
      const res = await apiRequest(`/api/loans/${loan.loanId}/repay`, {
        method: 'POST',
        token,
        body: { accountId: loan.accountId },
      });
      await onRefresh();
      onToast(`Loan installment paid (${res.referenceNumber}).`);
    } catch (err: any) {
      onToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const activeCard = cards[selectedCardIdx] || cards[0] || null;

  const handleToggleCardFreeze = async (card: BankCard) => {
    const nextStatus = card.status === 'ACTIVE' ? 'BLOCKED' : 'ACTIVE';
    try {
      await apiRequest(`/api/cards/${card.cardId}`, {
        method: 'PATCH',
        token,
        body: { status: nextStatus },
      });
      await onRefresh();
      onToast(`Card ****${card.lastFour} is now ${nextStatus === 'ACTIVE' ? 'Active' : 'Frozen'}.`);
    } catch (err: any) {
      onToast(err.message, 'error');
    }
  };

  const handleRevealCvv = async (card: BankCard) => {
    if (revealedCvv) {
      setRevealedCvv(null);
      return;
    }
    try {
      const res = await apiRequest<{ cvv: string }>(`/api/cards/${card.cardId}/cvv`, { token });
      setRevealedCvv(res.cvv);
      setCardFlipped(true);
    } catch (err: any) {
      onToast(err.message, 'error');
    }
  };

  const handleIssueCard = async () => {
    if (!activeAccountId) return;
    setBusy(true);
    try {
      await apiRequest('/api/cards', {
        method: 'POST',
        token,
        body: {
          accountId: activeAccountId,
          cardType: newCardType,
          network: newCardType === 'CREDIT' ? 'MASTERCARD' : 'VISA',
          tier: newCardTier,
        },
      });
      await onRefresh();
      onToast('New 3D card issued to your vault.');
    } catch (err: any) {
      onToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  // ---------------- RENDER SCREENS ----------------

  if (screen === 'dashboard') {
    const activeLoans = loans.filter((l) => l.loanStatus === 'APPROVED');
    return (
      <div className="space-y-6">
        {/* Hero 3D Balance & Vault Showcase */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
          <div className="xl:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-6 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Consolidated Portfolio Value (USD Equivalent)
                  </p>
                  <h2 className="font-display text-3xl sm:text-4xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
                    {formatCents(totalBalanceUsdCents, 'USD')}
                  </h2>
                </div>
                <div className="text-right">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Available Liquidity</p>
                  <p className="font-mono text-lg font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5">
                    {formatCents(availableUsdCents, 'USD')}
                  </p>
                </div>
              </div>

              {/* Account Mini Strip */}
              <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-3">
                {accounts.slice(0, 3).map((acc) => (
                  <div
                    key={acc.accountId}
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50"
                  >
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">{acc.accountType}</div>
                    <div className="font-mono text-xs text-slate-600 dark:text-slate-300 mt-0.5">{acc.accountNumber}</div>
                    <div className="font-display text-lg font-bold text-slate-900 dark:text-white mt-2 tabular-nums">
                      {formatCents(acc.balanceCents, acc.currency)}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Quick Action Bar */}
            <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('transfer')}
                className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
              >
                <ArrowLeftRight className="w-4 h-4" />
                Quick Transfer
              </button>
              <button
                type="button"
                onClick={() => onNavigate('bills')}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
              >
                <Receipt className="w-4 h-4" />
                Pay Utility Bill
              </button>
              <button
                type="button"
                onClick={() => downloadCsvTransactions(transactions)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
              >
                <Download className="w-4 h-4" />
                Download Statement
              </button>
              <button
                type="button"
                onClick={() => onNavigate('notifications')}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
              >
                Alerts ({unreadNotifications})
              </button>
            </div>
          </div>

          {/* Right 3D Card / Vault Widget */}
          <div className="xl:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#eef3fa] dark:bg-[#060d1f] overflow-hidden flex flex-col">
            <div className="px-5 pt-4 pb-1 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                {activeCard ? `3D Card · ${activeCard.cardType} ****${activeCard.lastFour}` : '3D Security Vault'}
              </span>
              {activeCard && (
                <button
                  type="button"
                  onClick={() => onNavigate('cards')}
                  className="text-xs font-semibold text-blue-700 dark:text-cyan-400 hover:underline"
                >
                  Manage Cards
                </button>
              )}
            </div>
            <div className="flex-1 min-h-[240px]">
              {activeCard ? (
                <SmartCard3D
                  card={activeCard}
                  flipped={cardFlipped}
                  darkMode={darkMode}
                  onToggleFlip={() => setCardFlipped((f) => !f)}
                />
              ) : (
                <SmartVault3D unlocked darkMode={darkMode} compact />
              )}
            </div>
          </div>
        </div>

        {/* Charts + Loans/Card Summary */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-6">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-4">
              Monthly Income &amp; Expense
            </h3>
            <IncomeExpenseChart data={monthlyStats} />
          </div>

          <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-6 flex flex-col justify-between">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-4">
                Spending Analysis
              </h3>
              <SpendingAnalysisChart items={spendingByCategory} />
            </div>

            <div className="mt-6 pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 gap-3 text-xs">
              <div>
                <div className="text-slate-500 dark:text-slate-400">Active Loans</div>
                <div className="font-display text-base font-bold mt-0.5 tabular-nums">
                  {activeLoans.length} Active
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Cards Status</div>
                <div className="font-display text-base font-bold mt-0.5 tabular-nums">
                  {cards.filter((c) => c.status === 'ACTIVE').length} / {cards.length} Active
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Recent Transactions */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Recent Transactions
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('transactions')}
              className="text-xs font-semibold text-blue-700 dark:text-cyan-400 hover:underline"
            >
              View Full Ledger
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pr-4 font-medium">Reference</th>
                  <th className="py-2.5 pr-4 font-medium">Description</th>
                  <th className="py-2.5 pr-4 font-medium">Type</th>
                  <th className="py-2.5 pr-4 font-medium">Status</th>
                  <th className="py-2.5 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {transactions.slice(0, 6).map((tx) => (
                  <tr key={tx.transactionId} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                    <td className="py-3 pr-4 font-mono text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {tx.referenceNumber}
                    </td>
                    <td className="py-3 pr-4 text-slate-800 dark:text-slate-100 max-w-xs truncate">
                      {tx.description}
                    </td>
                    <td className="py-3 pr-4 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {tx.transactionType.replace('_', ' ')}
                    </td>
                    <td className="py-3 pr-4 text-xs whitespace-nowrap">
                      <span
                        className={
                          tx.transactionStatus === 'COMPLETED'
                            ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                            : tx.transactionStatus === 'PENDING_REVIEW'
                              ? 'text-amber-700 dark:text-amber-400 font-medium'
                              : 'text-red-600 dark:text-red-400 font-medium'
                        }
                      >
                        {tx.transactionStatus}
                      </span>
                    </td>
                    <td className="py-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                      {formatCents(tx.amountCents, tx.currency)}
                    </td>
                  </tr>
                ))}
                {transactions.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500 dark:text-slate-400 text-sm">
                      No transactions recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  if (screen === 'accounts') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Accounts Overview
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Manage checking, high-yield savings, and multi-currency accounts with instant deposit and withdrawal.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAcctModal({ mode: 'open' })}
            className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Open New Account
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {accounts.map((acc) => (
            <div
              key={acc.accountId}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-6 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>{acc.accountType}</span>
                  <span>{acc.currency} · {acc.status}</span>
                </div>
                <div className="font-mono text-sm font-semibold text-blue-700 dark:text-cyan-400 mt-1">
                  {acc.accountNumber}
                </div>
                <div className="font-display text-3xl font-bold text-slate-900 dark:text-white mt-4 tabular-nums">
                  {formatCents(acc.balanceCents, acc.currency)}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                  Available: {formatCents(acc.availableBalanceCents, acc.currency)}
                </div>
              </div>

              <div className="mt-6 pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAcctModal({ mode: 'deposit', account: acc })}
                  className="flex-1 py-2 px-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                >
                  <ArrowDownLeft className="w-3.5 h-3.5" />
                  Deposit
                </button>
                <button
                  type="button"
                  onClick={() => setAcctModal({ mode: 'withdraw', account: acc })}
                  className="flex-1 py-2 px-3 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                >
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  Withdraw
                </button>
              </div>
            </div>
          ))}
        </div>

        {acctModal && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
            <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-6 space-y-4">
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                {acctModal.mode === 'open'
                  ? 'Open New SmartBank Account'
                  : acctModal.mode === 'deposit'
                    ? `Deposit to ${acctModal.account?.accountNumber}`
                    : `Withdraw from ${acctModal.account?.accountNumber}`}
              </h3>
              <form onSubmit={handleAccountAction} className="space-y-3.5">
                {acctModal.mode === 'open' && (
                  <>
                    <div>
                      <label htmlFor="open-acct-type" className="block text-xs font-semibold mb-1">Account Type</label>
                      <select
                        id="open-acct-type"
                        value={newAcctType}
                        onChange={(e) => setNewAcctType(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                      >
                        <option value="CHECKING">Smart Checking (0.25% APY)</option>
                        <option value="SAVINGS">High-Yield Vault Savings (4.35% APY)</option>
                        <option value="MULTI_FX">Global Multi-Currency Reserve (1.50% APY)</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="open-acct-curr" className="block text-xs font-semibold mb-1">Currency</label>
                      <select
                        id="open-acct-curr"
                        value={newAcctCurrency}
                        onChange={(e) => setNewAcctCurrency(e.target.value as any)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                      >
                        <option value="USD">USD ($)</option>
                        <option value="EUR">EUR (€)</option>
                        <option value="GBP">GBP (£)</option>
                      </select>
                    </div>
                  </>
                )}

                <div>
                  <label htmlFor="acct-modal-amt" className="block text-xs font-semibold mb-1">
                    {acctModal.mode === 'open' ? 'Initial Deposit (Optional)' : 'Amount'}
                  </label>
                  <input
                    id="acct-modal-amt"
                    type="text"
                    required={acctModal.mode !== 'open'}
                    value={acctAmount}
                    onChange={(e) => setAcctAmount(e.target.value)}
                    placeholder="500.00"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-sm"
                  />
                </div>

                {acctModal.mode !== 'open' && (
                  <div>
                    <label htmlFor="acct-modal-desc" className="block text-xs font-semibold mb-1">Memo</label>
                    <input
                      id="acct-modal-desc"
                      type="text"
                      value={acctDesc}
                      onChange={(e) => setAcctDesc(e.target.value)}
                      placeholder="Cashier vault settlement"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                    />
                  </div>
                )}

                <div className="flex items-center gap-3 pt-2">
                  <button
                    type="submit"
                    disabled={busy}
                    className="flex-1 py-2.5 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold"
                  >
                    {busy ? 'Processing...' : 'Confirm'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAcctModal(null)}
                    className="py-2.5 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (screen === 'transfer') {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-6 space-y-5">
          <div>
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Fund Transfer &amp; International Wire
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Executed inside an atomic database transaction with idempotency and real-time fraud screening.
            </p>
          </div>

          <form onSubmit={handleTransferSubmit} className="space-y-4">
            <div>
              <label htmlFor="tx-sender" className="block text-xs font-semibold mb-1.5">From Account</label>
              <select
                id="tx-sender"
                value={activeAccountId}
                onChange={(e) => setSenderAcctId(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              >
                {accounts.map((a) => (
                  <option key={a.accountId} value={a.accountId}>
                    {a.accountNumber} · {a.accountType} ({formatCents(a.availableBalanceCents, a.currency)})
                  </option>
                ))}
              </select>
            </div>

            {beneficiaries.length > 0 && (
              <div>
                <div className="text-xs font-semibold mb-1.5 text-slate-600 dark:text-slate-300">
                  Quick Select Beneficiary
                </div>
                <div className="flex flex-wrap gap-2">
                  {beneficiaries.map((b) => (
                    <button
                      key={b.beneficiaryId}
                      type="button"
                      onClick={() => {
                        setReceiverAcctNum(b.accountNumber);
                        setSwiftCode(b.swiftCode);
                        setIsInternational(b.country !== 'United States');
                      }}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-blue-600 text-xs font-medium"
                    >
                      {b.nickname || b.name} · {b.accountNumber}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="tx-receiver" className="block text-xs font-semibold mb-1.5">
                  Recipient Account Number
                </label>
                <input
                  id="tx-receiver"
                  type="text"
                  required
                  value={receiverAcctNum}
                  onChange={(e) => setReceiverAcctNum(e.target.value)}
                  placeholder="SB-CHK-100881"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-sm"
                />
              </div>
              <div>
                <label htmlFor="tx-amount" className="block text-xs font-semibold mb-1.5">
                  Amount
                </label>
                <input
                  id="tx-amount"
                  type="text"
                  required
                  value={transferAmount}
                  onChange={(e) => setTransferAmount(e.target.value)}
                  placeholder="250.00"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-sm"
                />
              </div>
            </div>

            <div className="flex items-center justify-between p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
              <div className="flex items-center gap-2.5">
                <Globe className="w-4 h-4 text-blue-700 dark:text-cyan-400" />
                <div>
                  <div className="text-xs font-semibold">International SWIFT Wire</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">Enable cross-border clearing &amp; FX conversion</div>
                </div>
              </div>
              <input
                type="checkbox"
                aria-label="Enable international SWIFT wire"
                checked={isInternational}
                onChange={(e) => setIsInternational(e.target.checked)}
                className="w-4 h-4"
              />
            </div>

            {isInternational && (
              <div>
                <label htmlFor="tx-swift" className="block text-xs font-semibold mb-1.5">SWIFT / BIC Code</label>
                <input
                  id="tx-swift"
                  type="text"
                  value={swiftCode}
                  onChange={(e) => setSwiftCode(e.target.value)}
                  placeholder="DEUTDEFF"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-sm"
                />
              </div>
            )}

            <div>
              <label htmlFor="tx-desc" className="block text-xs font-semibold mb-1.5">Payment Description</label>
              <input
                id="tx-desc"
                type="text"
                value={transferDesc}
                onChange={(e) => setTransferDesc(e.target.value)}
                placeholder="Design invoice settlement"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold"
            >
              {busy ? 'Executing Atomic Transfer...' : 'Confirm & Send Funds'}
            </button>
          </form>
        </div>

        {/* Receipt Panel */}
        <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-6">
          <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white mb-4">
            Transfer Confirmation Receipt
          </h3>
          {receipt ? (
            <div className="space-y-4 text-sm">
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 space-y-2">
                <div className="flex items-center gap-2 font-semibold">
                  {receipt.status === 'PENDING_REVIEW' ? (
                    <ShieldAlert className="w-5 h-5 text-amber-600" />
                  ) : (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                  )}
                  <span>{receipt.status === 'PENDING_REVIEW' ? 'Held for Compliance Review' : 'Transfer Settled'}</span>
                </div>
                <div className="font-mono text-xs text-slate-500 dark:text-slate-400">
                  Ref: {receipt.referenceNumber}
                </div>
              </div>

              <dl className="space-y-2.5 text-xs">
                <div className="flex justify-between">
                  <dt className="text-slate-500">From Account</dt>
                  <dd className="font-mono font-semibold">{receipt.senderAccountNumber}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">To Account</dt>
                  <dd className="font-mono font-semibold">{receipt.receiverAccountNumber}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">Sent Amount</dt>
                  <dd className="font-mono font-bold tabular-nums">{formatCents(receipt.amountCents, receipt.currency)}</dd>
                </div>
                {receipt.fxRate !== 1 && (
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Credited ({receipt.receiverCurrency})</dt>
                    <dd className="font-mono font-semibold tabular-nums">
                      {formatCents(receipt.creditedCents, receipt.receiverCurrency)} (Rate {receipt.fxRate})
                    </dd>
                  </div>
                )}
                <div className="flex justify-between">
                  <dt className="text-slate-500">Memo</dt>
                  <dd className="text-right max-w-[200px] truncate">{receipt.description}</dd>
                </div>
              </dl>

              {receipt.fraudFlagged && receipt.fraudReasons?.length > 0 && (
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200">
                  Flagged Rules: {receipt.fraudReasons.join(', ')}
                </div>
              )}

              <button
                type="button"
                onClick={() => window.print()}
                className="w-full py-2 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-2"
              >
                <Printer className="w-4 h-4" />
                Print Receipt
              </button>
            </div>
          ) : (
            <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
              Submit a domestic or international transfer to generate a verified transaction receipt.
            </div>
          )}
        </div>
      </div>
    );
  }

  if (screen === 'transactions') {
    const filtered = transactions.filter((t) => {
      if (txTypeFilter !== 'ALL' && t.transactionType !== txTypeFilter) return false;
      if (txStatusFilter !== 'ALL' && t.transactionStatus !== txStatusFilter) return false;
      if (txSearch) {
        const hay = `${t.referenceNumber} ${t.description} ${t.senderAccountNumber || ''} ${t.receiverAccountNumber || ''}`.toLowerCase();
        if (!hay.includes(txSearch.toLowerCase())) return false;
      }
      return true;
    });

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Transaction History &amp; Statements
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Search, filter, print, or export your full account statement.
            </p>
          </div>
          <div className="flex items-center gap-2 no-print">
            <button
              type="button"
              onClick={() => downloadCsvTransactions(filtered)}
              className="px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Download className="w-4 h-4" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Printer className="w-4 h-4" />
              Print Statement
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 no-print">
          <input
            type="search"
            aria-label="Search transactions"
            value={txSearch}
            onChange={(e) => setTxSearch(e.target.value)}
            placeholder="Search reference, description, or account..."
            className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          />
          <select
            aria-label="Filter by transaction type"
            value={txTypeFilter}
            onChange={(e) => setTxTypeFilter(e.target.value)}
            className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          >
            <option value="ALL">All Transaction Types</option>
            <option value="TRANSFER">Domestic Transfer</option>
            <option value="INTERNATIONAL_TRANSFER">International Wire</option>
            <option value="DEPOSIT">Deposit</option>
            <option value="WITHDRAWAL">Withdrawal</option>
            <option value="BILL_PAYMENT">Bill Payment</option>
            <option value="LOAN_REPAYMENT">Loan Repayment</option>
          </select>
          <select
            aria-label="Filter by status"
            value={txStatusFilter}
            onChange={(e) => setTxStatusFilter(e.target.value)}
            className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          >
            <option value="ALL">All Statuses</option>
            <option value="COMPLETED">Completed</option>
            <option value="PENDING_REVIEW">Pending Review</option>
            <option value="REJECTED">Rejected</option>
          </select>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 font-medium">Date</th>
                <th className="py-3 px-4 font-medium">Reference</th>
                <th className="py-3 px-4 font-medium">From / To</th>
                <th className="py-3 px-4 font-medium">Description</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {filtered.map((t) => (
                <tr key={t.transactionId} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                  <td className="py-3 px-4 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                    {t.transactionDate.slice(0, 16)}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs whitespace-nowrap">{t.referenceNumber}</td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {t.senderAccountNumber || 'BANK'} → {t.receiverAccountNumber || 'EXTERNAL'}
                  </td>
                  <td className="py-3 px-4 max-w-xs truncate">{t.description}</td>
                  <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">{t.transactionStatus}</td>
                  <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                    {formatCents(t.amountCents, t.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (screen === 'beneficiaries') {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-6">
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white mb-4">
            {benForm.editingId ? 'Edit Beneficiary' : 'Add Trusted Beneficiary'}
          </h2>
          <form onSubmit={handleSaveBeneficiary} className="space-y-3.5">
            <div>
              <label htmlFor="ben-name" className="block text-xs font-semibold mb-1">Full Name / Company</label>
              <input
                id="ben-name"
                type="text"
                required
                value={benForm.name}
                onChange={(e) => setBenForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Atelier Zurich AG"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="ben-nick" className="block text-xs font-semibold mb-1">Nickname</label>
                <input
                  id="ben-nick"
                  type="text"
                  value={benForm.nickname}
                  onChange={(e) => setBenForm((f) => ({ ...f, nickname: e.target.value }))}
                  placeholder="Zurich Studio"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                />
              </div>
              <div>
                <label htmlFor="ben-acct" className="block text-xs font-semibold mb-1">Account Number</label>
                <input
                  id="ben-acct"
                  type="text"
                  required
                  value={benForm.accountNumber}
                  onChange={(e) => setBenForm((f) => ({ ...f, accountNumber: e.target.value }))}
                  placeholder="SB-CHK-100881"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-sm"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="ben-bank" className="block text-xs font-semibold mb-1">Bank Name</label>
                <input
                  id="ben-bank"
                  type="text"
                  required
                  value={benForm.bankName}
                  onChange={(e) => setBenForm((f) => ({ ...f, bankName: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                />
              </div>
              <div>
                <label htmlFor="ben-swift" className="block text-xs font-semibold mb-1">SWIFT Code</label>
                <input
                  id="ben-swift"
                  type="text"
                  value={benForm.swiftCode}
                  onChange={(e) => setBenForm((f) => ({ ...f, swiftCode: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-sm"
                />
              </div>
            </div>
            <div className="flex items-center gap-2 pt-2">
              <button
                type="submit"
                disabled={busy}
                className="flex-1 py-2.5 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold"
              >
                {benForm.editingId ? 'Save Changes' : 'Add Beneficiary'}
              </button>
              {benForm.editingId && (
                <button
                  type="button"
                  onClick={() => setBenForm({ editingId: null, name: '', nickname: '', accountNumber: '', bankName: '3D SmartBank', swiftCode: 'SMBKUS33', country: 'United States', currency: 'USD' })}
                  className="py-2.5 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>
        </div>

        <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-6">
          <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white mb-4">
            Saved Beneficiaries ({beneficiaries.length})
          </h3>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {beneficiaries.map((b) => (
              <div key={b.beneficiaryId} className="py-3.5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-sm text-slate-900 dark:text-white">
                    {b.name} <span className="text-xs font-normal text-slate-500">· {b.nickname}</span>
                  </div>
                  <div className="font-mono text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {b.accountNumber} · {b.bankName} ({b.swiftCode})
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setReceiverAcctNum(b.accountNumber);
                      onNavigate('transfer');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold"
                  >
                    Send
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setBenForm({
                        editingId: b.beneficiaryId,
                        name: b.name,
                        nickname: b.nickname,
                        accountNumber: b.accountNumber,
                        bankName: b.bankName,
                        swiftCode: b.swiftCode,
                        country: b.country,
                        currency: b.currency,
                      })
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${b.name}`}
                    onClick={() => handleDeleteBeneficiary(b.beneficiaryId)}
                    className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (screen === 'bills') {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-6 space-y-4">
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Pay Utility &amp; Merchant Bills
          </h2>
          <form onSubmit={handlePayBill} className="space-y-3.5">
            <div>
              <label htmlFor="bill-acct" className="block text-xs font-semibold mb-1">Pay From Account</label>
              <select
                id="bill-acct"
                value={billForm.accountId || activeAccountId}
                onChange={(e) => setBillForm((f) => ({ ...f, accountId: Number(e.target.value) }))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              >
                {accounts.map((a) => (
                  <option key={a.accountId} value={a.accountId}>
                    {a.accountNumber} ({formatCents(a.availableBalanceCents, a.currency)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="bill-cat" className="block text-xs font-semibold mb-1">Category</label>
              <select
                id="bill-cat"
                value={billForm.category}
                onChange={(e) => setBillForm((f) => ({ ...f, category: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              >
                <option value="ELECTRICITY">Electricity</option>
                <option value="WATER">Water Utility</option>
                <option value="INTERNET">Fiber Internet</option>
                <option value="MOBILE">Mobile Carrier</option>
                <option value="CREDIT_CARD">Credit Card Statement</option>
                <option value="TAX">Municipal Tax</option>
              </select>
            </div>
            <div>
              <label htmlFor="bill-name" className="block text-xs font-semibold mb-1">Biller Name</label>
              <input
                id="bill-name"
                type="text"
                required
                value={billForm.billerName}
                onChange={(e) => setBillForm((f) => ({ ...f, billerName: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="bill-consumer" className="block text-xs font-semibold mb-1">Consumer ID</label>
                <input
                  id="bill-consumer"
                  type="text"
                  required
                  value={billForm.consumerNumber}
                  onChange={(e) => setBillForm((f) => ({ ...f, consumerNumber: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-sm"
                />
              </div>
              <div>
                <label htmlFor="bill-amt" className="block text-xs font-semibold mb-1">Amount</label>
                <input
                  id="bill-amt"
                  type="text"
                  required
                  value={billForm.amount}
                  onChange={(e) => setBillForm((f) => ({ ...f, amount: e.target.value }))}
                  placeholder="145.00"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-sm"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold"
            >
              {busy ? 'Paying Bill...' : 'Pay Bill Instantly'}
            </button>
          </form>
        </div>

        <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-6">
          <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white mb-4">
            Paid Bills History
          </h3>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {bills.map((b) => (
              <div key={b.billPaymentId} className="py-3 flex items-center justify-between text-sm">
                <div>
                  <div className="font-semibold">{b.billerName}</div>
                  <div className="text-xs text-slate-500 font-mono">
                    {b.category} · {b.consumerNumber} · {b.referenceNumber}
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-mono font-semibold tabular-nums">{formatCents(b.amountCents)}</div>
                  <div className="text-xs text-emerald-600 dark:text-emerald-400">{b.status}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (screen === 'loans') {
    const schedule = scheduleLoan
      ? buildAmortizationSchedule(
          scheduleLoan.approvedAmountCents || scheduleLoan.requestedAmountCents,
          scheduleLoan.interestRate,
          scheduleLoan.durationMonths,
        )
      : [];

    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-6 space-y-4">
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              Apply for SmartBank Loan
            </h2>
            <form onSubmit={handleApplyLoan} className="space-y-3.5">
              <div>
                <label htmlFor="loan-acct" className="block text-xs font-semibold mb-1">Disbursement Account</label>
                <select
                  id="loan-acct"
                  value={loanForm.accountId || activeAccountId}
                  onChange={(e) => setLoanForm((f) => ({ ...f, accountId: Number(e.target.value) }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                >
                  {accounts.map((a) => (
                    <option key={a.accountId} value={a.accountId}>{a.accountNumber} ({a.currency})</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="loan-type" className="block text-xs font-semibold mb-1">Loan Type</label>
                  <select
                    id="loan-type"
                    value={loanForm.loanType}
                    onChange={(e) => setLoanForm((f) => ({ ...f, loanType: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  >
                    <option value="PERSONAL">Personal (8.5% APR)</option>
                    <option value="AUTO">Auto (5.4% APR)</option>
                    <option value="MORTGAGE">Mortgage (4.9% APR)</option>
                    <option value="BUSINESS">Business (6.8% APR)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="loan-months" className="block text-xs font-semibold mb-1">Term (Months)</label>
                  <input
                    id="loan-months"
                    type="number"
                    min={6}
                    max={360}
                    value={loanForm.durationMonths}
                    onChange={(e) => setLoanForm((f) => ({ ...f, durationMonths: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-sm"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="loan-amount" className="block text-xs font-semibold mb-1">Requested Principal (USD)</label>
                <input
                  id="loan-amount"
                  type="text"
                  required
                  value={loanForm.amount}
                  onChange={(e) => setLoanForm((f) => ({ ...f, amount: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-sm"
                />
              </div>
              <div>
                <label htmlFor="loan-purpose" className="block text-xs font-semibold mb-1">Purpose</label>
                <input
                  id="loan-purpose"
                  type="text"
                  required
                  value={loanForm.purpose}
                  onChange={(e) => setLoanForm((f) => ({ ...f, purpose: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold"
              >
                {busy ? 'Submitting...' : 'Submit Loan Application'}
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Your Loans &amp; Repayment Schedules
            </h3>
            <div className="space-y-3">
              {loans.map((l) => (
                <div key={l.loanId} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="font-semibold text-sm">
                      {l.loanType} Loan #{l.loanId} · {l.loanStatus}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                      Principal: {formatCents(l.requestedAmountCents)} · Paid: {formatCents(l.paidAmountCents)} · APR {l.interestRate}% · {l.durationMonths} mo
                    </div>
                    <div className="text-xs font-mono text-blue-700 dark:text-cyan-400 mt-1 tabular-nums">
                      Monthly Installment: {formatCents(l.monthlyPaymentCents)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setScheduleLoan(l)}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                    >
                      Schedule
                    </button>
                    {l.loanStatus === 'APPROVED' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRepayLoan(l)}
                        className="px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold"
                      >
                        Pay Installment
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {loans.length === 0 && (
                <p className="text-sm text-slate-500 py-8 text-center">No loan applications yet.</p>
              )}
            </div>
          </div>
        </div>

        {scheduleLoan && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
            <div className="w-full max-w-2xl max-h-[80vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-6">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
                <h3 className="font-display text-lg font-bold">
                  Amortization Schedule · {scheduleLoan.loanType} Loan #{scheduleLoan.loanId}
                </h3>
                <button
                  type="button"
                  onClick={() => setScheduleLoan(null)}
                  className="px-3 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                >
                  Close
                </button>
              </div>
              <div className="overflow-y-auto mt-3">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-slate-500">
                      <th className="py-2">#</th>
                      <th className="py-2 text-right">Payment</th>
                      <th className="py-2 text-right">Principal</th>
                      <th className="py-2 text-right">Interest</th>
                      <th className="py-2 text-right">Remaining</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-mono tabular-nums">
                    {schedule.map((r) => (
                      <tr key={r.installment}>
                        <td className="py-2">{r.installment}</td>
                        <td className="py-2 text-right">{formatCents(r.paymentCents)}</td>
                        <td className="py-2 text-right">{formatCents(r.principalCents)}</td>
                        <td className="py-2 text-right">{formatCents(r.interestCents)}</td>
                        <td className="py-2 text-right">{formatCents(r.remainingCents)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Card Management Screen
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            3D Card Management &amp; Controls
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Drag to rotate your metallic card in 3D, double-click or press Flip to view CVV, freeze instantly, or issue a new card.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            aria-label="New card type"
            value={newCardType}
            onChange={(e) => setNewCardType(e.target.value as any)}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
          >
            <option value="DEBIT">Debit</option>
            <option value="CREDIT">Credit</option>
          </select>
          <select
            aria-label="New card finish tier"
            value={newCardTier}
            onChange={(e) => setNewCardTier(e.target.value as any)}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
          >
            <option value="PLATINUM_NAVY">Platinum Navy</option>
            <option value="ROYAL_CYAN">Royal Cyan</option>
            <option value="RESERVE_GOLD">Reserve Gold</option>
          </select>
          <button
            type="button"
            disabled={busy}
            onClick={handleIssueCard}
            className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Issue 3D Card
          </button>
        </div>
      </div>

      {activeCard ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#eef3fa] dark:bg-[#060d1f] overflow-hidden flex flex-col">
            <div className="px-5 pt-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                {cards.map((c, idx) => (
                  <button
                    key={c.cardId}
                    type="button"
                    onClick={() => {
                      setSelectedCardIdx(idx);
                      setRevealedCvv(null);
                      setCardFlipped(false);
                    }}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                      idx === selectedCardIdx
                        ? 'bg-blue-700 text-white'
                        : 'border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    •••• {c.lastFour}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setCardFlipped((f) => !f)}
                className="px-3 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Flip Card
              </button>
            </div>
            <div className="flex-1 min-h-[300px]">
              <SmartCard3D
                card={activeCard}
                flipped={cardFlipped}
                revealedCvv={revealedCvv}
                darkMode={darkMode}
                onToggleFlip={() => setCardFlipped((f) => !f)}
              />
            </div>
          </div>

          <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                  {activeCard.network} {activeCard.cardType} · •••• {activeCard.lastFour}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Linked Account: {activeCard.accountNumber} · Status: {activeCard.status}
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleToggleCardFreeze(activeCard)}
                className={`px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-2 ${
                  activeCard.status === 'ACTIVE'
                    ? 'bg-red-600 hover:bg-red-700 text-white'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                }`}
              >
                {activeCard.status === 'ACTIVE' ? (
                  <>
                    <Lock className="w-3.5 h-3.5" />
                    Freeze Card
                  </>
                ) : (
                  <>
                    <Unlock className="w-3.5 h-3.5" />
                    Unblock Card
                  </>
                )}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-4 text-sm">
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="text-xs text-slate-500">Monthly Spend</div>
                <div className="font-display text-xl font-bold mt-1 tabular-nums">
                  {formatCents(activeCard.spentThisMonthCents)}
                </div>
              </div>
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="text-xs text-slate-500">Daily Limit</div>
                <div className="font-display text-xl font-bold mt-1 tabular-nums">
                  {formatCents(activeCard.dailyLimitCents)}
                </div>
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-sm font-semibold">Security CVV</div>
                  <div className="text-xs text-slate-500">AES-256-GCM encrypted in SQL vault</div>
                </div>
                <button
                  type="button"
                  onClick={() => handleRevealCvv(activeCard)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  {revealedCvv ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  {revealedCvv ? `Hide CVV (${revealedCvv})` : 'Reveal CVV'}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="p-12 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] text-center text-sm text-slate-500">
          No cards issued yet. Issue a 3D Visa or Mastercard above.
        </div>
      )}
    </div>
  );
}
