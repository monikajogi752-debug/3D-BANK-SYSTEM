import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  Download,
  FileBarChart2,
  LockOpen,
  Printer,
  ShieldCheck,
  Sliders,
  XCircle,
} from 'lucide-react';
import type {
  AuditLogEntry,
  AuthUser,
  BankAccount,
  BankTransaction,
  LoanRecord,
  ScreenId,
} from '../../types/banking';
import { apiRequest } from '../../utils/api';
import { formatCents, sanitizeCsvCell } from '../../utils/bankingMath';

interface AdminViewsProps {
  screen: ScreenId;
  token: string;
  user: AuthUser;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

const REPORT_TYPES = [
  { id: 'daily-transactions', label: 'Daily Transaction Report' },
  { id: 'monthly-income', label: 'Monthly Income Report' },
  { id: 'monthly-expense', label: 'Monthly Expense Report' },
  { id: 'customer-accounts', label: 'Customer Account Report' },
  { id: 'loans', label: 'Loan Portfolio Report' },
  { id: 'suspicious-transactions', label: 'Suspicious Transaction Report' },
  { id: 'failed-logins', label: 'Failed Login Security Report' },
];

export function AdminViews({ screen, token, user, onRefresh, onToast }: AdminViewsProps) {
  const [overview, setOverview] = useState<any>(null);
  const [adminUsers, setAdminUsers] = useState<any[]>([]);
  const [adminAccounts, setAdminAccounts] = useState<BankAccount[]>([]);
  const [adminLoans, setAdminLoans] = useState<LoanRecord[]>([]);
  const [flaggedTx, setFlaggedTx] = useState<BankTransaction[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [settings, setSettings] = useState<Array<{ key: string; value: string; description: string }>>([]);
  const [reportType, setReportType] = useState('daily-transactions');
  const [reportRows, setReportRows] = useState<any[]>([]);
  const [blueprintData, setBlueprintData] = useState<{ files: Array<{ path: string; language: string; preview: string }> } | null>(null);

  const loadAdminData = async () => {
    try {
      const ov = await apiRequest('/api/admin/overview', { token });
      setOverview(ov);

      if (screen === 'admin_users') {
        const uRes = await apiRequest('/api/admin/users', { token });
        setAdminUsers(uRes.users);
        setAdminAccounts(uRes.accounts);
      } else if (screen === 'admin_loans' || screen === 'admin_dashboard') {
        const [lRes, fRes] = await Promise.all([
          apiRequest('/api/admin/loans', { token }),
          apiRequest('/api/admin/transactions/flagged', { token }),
        ]);
        setAdminLoans(lRes.loans);
        setFlaggedTx(fRes.transactions);
      } else if (screen === 'admin_reports') {
        const rRes = await apiRequest(`/api/admin/reports/${reportType}`, { token });
        setReportRows(rRes.rows);
      } else if (screen === 'admin_audit' && user.role === 'ADMIN') {
        const [aRes, sRes] = await Promise.all([
          apiRequest('/api/admin/audit-logs', { token }),
          apiRequest('/api/admin/settings', { token }),
        ]);
        setAuditLogs(aRes.logs);
        setSettings(sRes.settings);
      }
    } catch (err: any) {
      onToast(err.message, 'error');
    }
  };

  useEffect(() => {
    if (screen === 'architecture') {
      apiRequest('/api/architecture-blueprint', { token })
        .then(setBlueprintData)
        .catch(() => {});
      return;
    }
    loadAdminData();
  }, [screen, reportType]);

  const exportReportCsv = () => {
    if (!reportRows.length) return;
    const cols = Object.keys(reportRows[0]);
    const csv = [
      cols.join(','),
      ...reportRows.map((r) => cols.map((c) => sanitizeCsvCell(r[c])).join(',')),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `smartbank-${reportType}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onToast(`Exported ${reportType} CSV report.`);
  };

  if (screen === 'architecture') {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Java, JavaFX 3D &amp; SQL Architecture Blueprint
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Complete layered MVC Java source package, MySQL/PostgreSQL 21-table DDL schema, JDBC transaction logic, JUnit 5 tests, and Maven setup included in the repository under <span className="font-mono">/java-smartbank/</span>.
          </p>
        </div>

        <div className="space-y-4">
          {(blueprintData?.files || []).map((f) => (
            <div key={f.path} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2 font-mono text-xs font-semibold text-blue-700 dark:text-cyan-400">
                  <Code2 className="w-4 h-4" />
                  {f.path}
                </div>
                <span className="text-xs text-slate-500">{f.language}</span>
              </div>
              <pre className="p-5 text-xs font-mono overflow-x-auto max-h-80 text-slate-700 dark:text-slate-200 bg-slate-50/70 dark:bg-slate-950/60">
                {f.preview}
              </pre>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (screen === 'admin_dashboard') {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            {user.role === 'ADMIN' ? 'Executive Administration Console' : 'Bank Operations Workbench'}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Real-time liquidity oversight, loan underwriting queue, and automated fraud compliance alerts.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-5">
            <div className="text-xs text-slate-500">Total Vault Liquidity</div>
            <div className="font-display text-2xl font-bold mt-1 tabular-nums">
              {overview ? formatCents(overview.totalLiquidityCents) : '—'}
            </div>
            <div className="text-xs text-slate-400 mt-1 tabular-nums">{overview?.totalAccounts || 0} Active Accounts</div>
          </div>
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-5">
            <div className="text-xs text-slate-500">Settled Volume</div>
            <div className="font-display text-2xl font-bold mt-1 tabular-nums">
              {overview ? formatCents(overview.transactionVolumeCents) : '—'}
            </div>
            <div className="text-xs text-slate-400 mt-1 tabular-nums">{overview?.totalCustomers || 0} Verified Customers</div>
          </div>
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-5">
            <div className="text-xs text-slate-500">Pending Loan Reviews</div>
            <div className="font-display text-2xl font-bold text-blue-700 dark:text-cyan-400 mt-1 tabular-nums">
              {overview?.pendingLoans ?? 0}
            </div>
            <div className="text-xs text-slate-400 mt-1">Awaiting Underwriting</div>
          </div>
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-5">
            <div className="text-xs text-slate-500">Flagged Fraud &amp; Security</div>
            <div className="font-display text-2xl font-bold text-amber-600 dark:text-amber-400 mt-1 tabular-nums">
              {overview?.flaggedTransactions ?? 0}
            </div>
            <div className="text-xs text-slate-400 mt-1 tabular-nums">{overview?.failedLogins ?? 0} Failed Logins Logged</div>
          </div>
        </div>

        {/* Active Review Queues */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-6 space-y-4">
            <h3 className="font-display text-lg font-bold">Flagged Transactions Queue</h3>
            {flaggedTx.map((t) => (
              <div key={t.transactionId} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold">{t.referenceNumber}</span>
                  <span className="font-mono font-bold text-sm tabular-nums">{formatCents(t.amountCents, t.currency)}</span>
                </div>
                <div className="text-xs text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {t.fraudReason || 'Anomaly detected'}
                </div>
                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs text-slate-500">Status: {t.transactionStatus}</span>
                  {t.transactionStatus === 'PENDING_REVIEW' && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/admin/transactions/${t.transactionId}/decision`, {
                            method: 'POST',
                            token,
                            body: { decision: 'APPROVE' },
                          });
                          await loadAdminData();
                          await onRefresh();
                          onToast('Flagged transfer approved & settled.');
                        }}
                        className="px-3 py-1 rounded bg-emerald-600 text-white text-xs font-semibold"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/admin/transactions/${t.transactionId}/decision`, {
                            method: 'POST',
                            token,
                            body: { decision: 'REJECT' },
                          });
                          await loadAdminData();
                          await onRefresh();
                          onToast('Transfer rejected & funds returned.');
                        }}
                        className="px-3 py-1 rounded bg-red-600 text-white text-xs font-semibold"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-6 space-y-4">
            <h3 className="font-display text-lg font-bold">Pending Loan Applications</h3>
            {adminLoans.filter((l) => l.loanStatus === 'PENDING').map((l) => (
              <div key={l.loanId} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm">{l.customerName} · {l.loanType}</span>
                  <span className="font-mono font-bold text-sm tabular-nums">{formatCents(l.requestedAmountCents)}</span>
                </div>
                <div className="text-xs text-slate-500">
                  {l.durationMonths} months @ {l.interestRate}% APR · {l.purpose}
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/api/admin/loans/${l.loanId}/decision`, {
                        method: 'POST',
                        token,
                        body: { decision: 'APPROVED' },
                      });
                      await loadAdminData();
                      onToast(`Loan #${l.loanId} approved & disbursed.`);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Approve &amp; Disburse
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/api/admin/loans/${l.loanId}/decision`, {
                        method: 'POST',
                        token,
                        body: { decision: 'REJECTED' },
                      });
                      await loadAdminData();
                      onToast(`Loan #${l.loanId} rejected.`);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Reject
                  </button>
                </div>
              </div>
            ))}
            {adminLoans.filter((l) => l.loanStatus === 'PENDING').length === 0 && (
              <p className="text-sm text-slate-500 py-8 text-center">No pending loan applications.</p>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (screen === 'admin_users') {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Customer, Staff &amp; Account Management
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Verify KYC status, unlock locked accounts, or freeze/activate retail bank accounts.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-6 overflow-x-auto">
          <h3 className="font-display text-lg font-bold mb-4">Registered Users &amp; Roles</h3>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                <th className="py-2.5 pr-4">Name</th>
                <th className="py-2.5 pr-4">Email</th>
                <th className="py-2.5 pr-4">Role</th>
                <th className="py-2.5 pr-4">KYC</th>
                <th className="py-2.5 pr-4">Status</th>
                <th className="py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {adminUsers.map((u) => (
                <tr key={u.userId}>
                  <td className="py-3 pr-4 font-semibold">{u.fullName}</td>
                  <td className="py-3 pr-4 font-mono text-xs">{u.email}</td>
                  <td className="py-3 pr-4 text-xs font-medium">{u.role}</td>
                  <td className="py-3 pr-4 text-xs">{u.kycVerified ? 'Verified' : 'Pending'}</td>
                  <td className="py-3 pr-4 text-xs font-medium">{u.status}</td>
                  <td className="py-3 text-right space-x-2 whitespace-nowrap">
                    {u.failedAttempts > 0 && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/admin/users/${u.userId}/status`, { method: 'PATCH', token, body: { unlock: true } });
                          await loadAdminData();
                          onToast(`Unlocked ${u.fullName}.`);
                        }}
                        className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-xs inline-flex items-center gap-1"
                      >
                        <LockOpen className="w-3 h-3" /> Unlock
                      </button>
                    )}
                    {user.role === 'ADMIN' && u.role !== 'ADMIN' && (
                      <button
                        type="button"
                        onClick={async () => {
                          const next = u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
                          await apiRequest(`/api/admin/users/${u.userId}/status`, { method: 'PATCH', token, body: { status: next } });
                          await loadAdminData();
                          onToast(`${u.fullName} set to ${next}.`);
                        }}
                        className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                      >
                        {u.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-6 overflow-x-auto">
          <h3 className="font-display text-lg font-bold mb-4">Bank Accounts Ledger</h3>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                <th className="py-2.5 pr-4">Account #</th>
                <th className="py-2.5 pr-4">Owner</th>
                <th className="py-2.5 pr-4">Type</th>
                <th className="py-2.5 pr-4">Status</th>
                <th className="py-2.5 pr-4 text-right">Balance</th>
                {user.role === 'ADMIN' && <th className="py-2.5 text-right">Control</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {adminAccounts.map((a) => (
                <tr key={a.accountId}>
                  <td className="py-3 pr-4 font-mono text-xs font-semibold">{a.accountNumber}</td>
                  <td className="py-3 pr-4">{a.ownerName}</td>
                  <td className="py-3 pr-4 text-xs text-slate-500">{a.accountType}</td>
                  <td className="py-3 pr-4 text-xs font-medium">{a.status}</td>
                  <td className="py-3 pr-4 text-right font-mono font-semibold tabular-nums">
                    {formatCents(a.balanceCents, a.currency)}
                  </td>
                  {user.role === 'ADMIN' && (
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        onClick={async () => {
                          const next = a.status === 'ACTIVE' ? 'FROZEN' : 'ACTIVE';
                          await apiRequest(`/api/admin/accounts/${a.accountId}/status`, { method: 'PATCH', token, body: { status: next } });
                          await loadAdminData();
                          onToast(`Account ${a.accountNumber} -> ${next}`);
                        }}
                        className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                      >
                        {a.status === 'ACTIVE' ? 'Freeze' : 'Activate'}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (screen === 'admin_loans') {
    return (
      <div className="space-y-6">
        <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          Loan Underwriting &amp; Fraud Screening
        </h2>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-6 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                <th className="py-2.5 pr-4">Loan #</th>
                <th className="py-2.5 pr-4">Applicant</th>
                <th className="py-2.5 pr-4">Type</th>
                <th className="py-2.5 pr-4 text-right">Requested</th>
                <th className="py-2.5 pr-4">Rate / Term</th>
                <th className="py-2.5 pr-4">Status</th>
                <th className="py-2.5 text-right">Decision</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {adminLoans.map((l) => (
                <tr key={l.loanId}>
                  <td className="py-3 pr-4 font-mono text-xs">#{l.loanId}</td>
                  <td className="py-3 pr-4 font-semibold">{l.customerName}</td>
                  <td className="py-3 pr-4 text-xs">{l.loanType}</td>
                  <td className="py-3 pr-4 text-right font-mono tabular-nums">{formatCents(l.requestedAmountCents)}</td>
                  <td className="py-3 pr-4 text-xs tabular-nums">{l.interestRate}% · {l.durationMonths}m</td>
                  <td className="py-3 pr-4 text-xs font-medium">{l.loanStatus}</td>
                  <td className="py-3 text-right space-x-2">
                    {l.loanStatus === 'PENDING' ? (
                      <>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/api/admin/loans/${l.loanId}/decision`, { method: 'POST', token, body: { decision: 'APPROVED' } });
                            await loadAdminData();
                            onToast(`Loan #${l.loanId} approved.`);
                          }}
                          className="px-2.5 py-1 rounded bg-emerald-600 text-white text-xs font-semibold"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/api/admin/loans/${l.loanId}/decision`, { method: 'POST', token, body: { decision: 'REJECTED' } });
                            await loadAdminData();
                            onToast(`Loan #${l.loanId} rejected.`);
                          }}
                          className="px-2.5 py-1 rounded bg-red-600 text-white text-xs font-semibold"
                        >
                          Reject
                        </button>
                      </>
                    ) : (
                      <span className="text-xs text-slate-400">Processed</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (screen === 'admin_reports') {
    const columns = reportRows[0] ? Object.keys(reportRows[0]) : [];
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Financial &amp; Compliance Reports
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Generate regulatory reports and export as CSV or print-ready PDF.
            </p>
          </div>
          <div className="flex items-center gap-2 no-print">
            <button
              type="button"
              onClick={exportReportCsv}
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
              Print / PDF
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 no-print">
          {REPORT_TYPES.map((rt) => (
            <button
              key={rt.id}
              type="button"
              onClick={() => setReportType(rt.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                reportType === rt.id
                  ? 'bg-blue-700 text-white'
                  : 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] hover:border-blue-500'
              }`}
            >
              {rt.label}
            </button>
          ))}
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-6 overflow-x-auto">
          <div className="flex items-center gap-2 mb-4">
            <FileBarChart2 className="w-5 h-5 text-blue-700 dark:text-cyan-400" />
            <h3 className="font-display text-lg font-bold">
              {REPORT_TYPES.find((r) => r.id === reportType)?.label}
            </h3>
          </div>
          {columns.length > 0 ? (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-slate-500">
                  {columns.map((c) => {
                    const label = c
                      .replace(/Cents$/, '')
                      .replace(/([A-Z])/g, ' $1')
                      .replace(/^./, (s) => s.toUpperCase())
                      .trim();
                    return (
                      <th key={c} className="py-2.5 pr-4 font-semibold">{label}</th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
                {reportRows.map((row, idx) => (
                  <tr key={idx}>
                    {columns.map((c) => (
                      <td key={c} className="py-2.5 pr-4 whitespace-nowrap">
                        {c.endsWith('Cents') ? formatCents(Number(row[c] || 0)) : String(row[c] ?? '—')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-sm text-slate-500 py-8 text-center">No records matched for this report.</p>
          )}
        </div>
      </div>
    );
  }

  // Audit Logs & System Settings (Admin)
  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          Immutable Audit Logs &amp; System Settings
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Review security events across authentication, transfers, cards, and configure compliance thresholds.
        </p>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Sliders className="w-4 h-4 text-blue-700 dark:text-cyan-400" />
          <h3 className="font-display text-lg font-bold">System Policy Configuration</h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {settings.map((s) => (
            <div key={s.key} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div>
                <div className="font-mono text-xs font-semibold">{s.key}</div>
                <div className="text-xs text-slate-500 mt-0.5">{s.description}</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <input
                  type="text"
                  aria-label={s.key}
                  defaultValue={s.value}
                  onBlur={async (e) => {
                    if (e.target.value !== s.value) {
                      await apiRequest('/api/admin/settings', {
                        method: 'PUT',
                        token,
                        body: { key: s.key, value: e.target.value },
                      });
                      onToast(`Updated ${s.key}.`);
                    }
                  }}
                  className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-xs text-right"
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-6 overflow-x-auto">
        <div className="flex items-center gap-2 mb-4">
          <ShieldCheck className="w-4 h-4 text-emerald-600" />
          <h3 className="font-display text-lg font-bold">Activity Audit Trail</h3>
        </div>
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-slate-500">
              <th className="py-2 pr-4">Timestamp</th>
              <th className="py-2 pr-4">Actor</th>
              <th className="py-2 pr-4">Action</th>
              <th className="py-2 pr-4">Details</th>
              <th className="py-2">IP</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {auditLogs.map((l) => (
              <tr key={l.auditId}>
                <td className="py-2.5 pr-4 font-mono text-slate-500 whitespace-nowrap">{l.createdAt}</td>
                <td className="py-2.5 pr-4 font-semibold whitespace-nowrap">{l.actorName} ({l.actorRole})</td>
                <td className="py-2.5 pr-4 font-mono text-blue-700 dark:text-cyan-400 whitespace-nowrap">{l.action}</td>
                <td className="py-2.5 pr-4">{l.details}</td>
                <td className="py-2.5 font-mono text-slate-500">{l.ipAddress}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
