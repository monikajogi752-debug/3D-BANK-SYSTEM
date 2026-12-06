import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  Bell,
  Code2,
  CreditCard,
  FileBarChart2,
  FileText,
  HelpCircle,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Receipt,
  Settings,
  ShieldCheck,
  Sun,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { AdminViews } from './components/admin/AdminViews';
import { AuthExperience } from './components/auth/AuthExperience';
import { CustomerViews } from './components/customer/CustomerViews';
import { AccountCommonViews } from './components/shared/AccountCommonViews';
import type {
  AuthUser,
  BankAccount,
  BankCard,
  BankTransaction,
  Beneficiary,
  BillPaymentRecord,
  LoanRecord,
  NotificationItem,
  ScreenId,
  SupportTicket,
} from './types/banking';
import { apiRequest } from './utils/api';

interface NavItem {
  id: ScreenId;
  label: string;
  icon: any;
  roles: Array<'CUSTOMER' | 'EMPLOYEE' | 'ADMIN'>;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['CUSTOMER'] },
  { id: 'admin_dashboard', label: 'Operations Console', icon: LayoutDashboard, roles: ['EMPLOYEE', 'ADMIN'] },
  { id: 'accounts', label: 'Accounts', icon: Wallet, roles: ['CUSTOMER'] },
  { id: 'transfer', label: 'Fund Transfer', icon: ArrowLeftRight, roles: ['CUSTOMER'] },
  { id: 'transactions', label: 'Transactions', icon: FileText, roles: ['CUSTOMER', 'EMPLOYEE', 'ADMIN'] },
  { id: 'beneficiaries', label: 'Beneficiaries', icon: Users, roles: ['CUSTOMER'] },
  { id: 'bills', label: 'Bill Payment', icon: Receipt, roles: ['CUSTOMER'] },
  { id: 'loans', label: 'Loans', icon: Landmark, roles: ['CUSTOMER'] },
  { id: 'cards', label: '3D Cards', icon: CreditCard, roles: ['CUSTOMER'] },

  { id: 'admin_users', label: 'Users & Accounts', icon: UserCheck, roles: ['EMPLOYEE', 'ADMIN'] },
  { id: 'admin_loans', label: 'Loan Underwriting', icon: Landmark, roles: ['EMPLOYEE', 'ADMIN'] },
  { id: 'admin_reports', label: 'Reports & Export', icon: FileBarChart2, roles: ['EMPLOYEE', 'ADMIN'] },
  { id: 'admin_audit', label: 'Audit & Settings', icon: ShieldCheck, roles: ['ADMIN'] },

  { id: 'notifications', label: 'Notifications', icon: Bell, roles: ['CUSTOMER', 'EMPLOYEE', 'ADMIN'] },
  { id: 'profile', label: 'Profile & 2FA', icon: Settings, roles: ['CUSTOMER', 'EMPLOYEE', 'ADMIN'] },
  { id: 'support', label: 'Help & Support', icon: HelpCircle, roles: ['CUSTOMER', 'EMPLOYEE', 'ADMIN'] },
  { id: 'architecture', label: 'Java & SQL Blueprint', icon: Code2, roles: ['CUSTOMER', 'EMPLOYEE', 'ADMIN'] },
];

export default function App() {
  const [darkMode, setDarkMode] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [screen, setScreen] = useState<ScreenId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Domain state
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [transactions, setTransactions] = useState<BankTransaction[]>([]);
  const [beneficiaries, setBeneficiaries] = useState<Beneficiary[]>([]);
  const [cards, setCards] = useState<BankCard[]>([]);
  const [loans, setLoans] = useState<LoanRecord[]>([]);
  const [bills, setBills] = useState<BillPaymentRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [monthlyStats, setMonthlyStats] = useState<Array<{ month: string; income: number; expense: number }>>([]);
  const [spendingByCategory, setSpendingByCategory] = useState<Array<{ category: string; amountCents: number }>>([]);
  const [unreadNotifications, setUnreadNotifications] = useState(0);

  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const autostart = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('autostart') === '1';

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  const showToast = useCallback((msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    window.setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 4500);
  }, []);

  const refreshData = useCallback(async () => {
    if (!token || !user) return;
    try {
      const [dash, txRes, notifRes, supRes] = await Promise.all([
        apiRequest('/api/dashboard', { token }),
        apiRequest('/api/transactions', { token }),
        apiRequest('/api/notifications', { token }),
        apiRequest('/api/support', { token }),
      ]);
      setAccounts(dash.accounts || []);
      setLoans(dash.loans || []);
      setCards(dash.cards || []);
      setMonthlyStats(dash.monthlyStats || []);
      setSpendingByCategory(dash.spendingByCategory || []);
      setUnreadNotifications(dash.unreadNotifications || 0);
      setTransactions(txRes.transactions || []);
      setNotifications(notifRes.notifications || []);
      setTickets(supRes.tickets || []);

      if (user.role === 'CUSTOMER') {
        const [benRes, billRes] = await Promise.all([
          apiRequest('/api/beneficiaries', { token }),
          apiRequest('/api/bills', { token }),
        ]);
        setBeneficiaries(benRes.beneficiaries || []);
        setBills(billRes.bills || []);
      }
    } catch (err: any) {
      if (/expired|timed out|revoked/i.test(err.message)) {
        setToken(null);
        setUser(null);
        showToast('Session ended for your security. Please sign in again.', 'error');
      }
    }
  }, [token, user, showToast]);

  useEffect(() => {
    if (token && user) {
      refreshData();
    }
  }, [token, user, refreshData]);

  // Client inactivity logout guard (15 min)
  useEffect(() => {
    if (!token) return;
    let idleTimer: number;
    const resetTimer = () => {
      clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => {
        setToken(null);
        setUser(null);
        showToast('Automatically signed out after 15 minutes of inactivity.', 'error');
      }, 15 * 60 * 1000);
    };
    window.addEventListener('pointerdown', resetTimer);
    window.addEventListener('keydown', resetTimer);
    resetTimer();
    return () => {
      clearTimeout(idleTimer);
      window.removeEventListener('pointerdown', resetTimer);
      window.removeEventListener('keydown', resetTimer);
    };
  }, [token, showToast]);

  const handleAuthenticated = (newToken: string, authedUser: AuthUser) => {
    setToken(newToken);
    setUser(authedUser);
    setScreen(authedUser.role === 'CUSTOMER' ? 'dashboard' : 'admin_dashboard');
    showToast(`Welcome back, ${authedUser.fullName}.`);
  };

  const handleLogout = async () => {
    setMobileMenuOpen(false);
    if (token) {
      await apiRequest('/api/auth/logout', { method: 'POST', token }).catch(() => {});
    }
    setToken(null);
    setUser(null);
    setAccounts([]);
    setTransactions([]);
  };

  if (!token || !user) {
    return (
      <>
        <AuthExperience
          darkMode={darkMode}
          onToggleTheme={() => setDarkMode((d) => !d)}
          onAuthenticated={handleAuthenticated}
          initialSkipSplash={autostart}
        />
        {toast && (
          <div
            role="status"
            className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-3 rounded-xl text-xs font-semibold shadow-lg border ${
              toast.type === 'error'
                ? 'bg-red-600 text-white border-red-500'
                : 'bg-slate-900 dark:bg-blue-700 text-white border-slate-700'
            }`}
          >
            {toast.msg}
          </div>
        )}
      </>
    );
  }

  const allowedNav = NAV_ITEMS.filter((item) => item.roles.includes(user.role));
  const isCustomerView = ['dashboard', 'accounts', 'transfer', 'transactions', 'beneficiaries', 'bills', 'loans', 'cards'].includes(screen);
  const isCommonView = ['notifications', 'profile', 'support'].includes(screen);

  return (
    <div className="min-h-screen bg-[#f4f7fb] dark:bg-[#060d1f] text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#091229] no-print">
        <div className="h-16 px-6 border-b border-slate-200 dark:border-slate-800/90 flex items-center">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
            3D SmartBank
          </span>
        </div>

        <nav aria-label="Primary banking navigation" className="flex-1 p-4 space-y-1 overflow-y-auto">
          {allowedNav.map((item) => {
            const Icon = item.icon;
            const active = screen === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setScreen(item.id)}
                className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between ${
                  active
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                }`}
              >
                <span className="flex items-center gap-3 whitespace-nowrap">
                  <Icon className="w-4 h-4 shrink-0" />
                  {item.label}
                </span>
                {item.id === 'notifications' && unreadNotifications > 0 && (
                  <span className="font-mono text-xs tabular-nums">{unreadNotifications}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="px-2">
            <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">{user.fullName}</div>
            <div className="text-xs text-slate-500 dark:text-slate-400 truncate">{user.role} · {user.email}</div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold flex items-center justify-center gap-2"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 bg-white dark:bg-[#091229] h-full p-4 flex flex-col border-r border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
              <span className="font-display text-lg font-bold">3D SmartBank</span>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 py-4 space-y-1 overflow-y-auto">
              {allowedNav.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setScreen(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-3 ${
                      screen === item.id ? 'bg-blue-700 text-white' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </button>
                );
              })}
            </nav>
            <button
              type="button"
              onClick={handleLogout}
              className="py-2.5 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4" />
              Sign Out
            </button>
          </div>
          <button
            type="button"
            aria-label="Close drawer backdrop"
            className="flex-1 bg-slate-950/60"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 px-6 border-b border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#091229] flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700"
            >
              <Menu className="w-4 h-4" />
            </button>
            <span className="text-sm font-semibold text-slate-700 dark:text-slate-200 truncate">
              {NAV_ITEMS.find((n) => n.id === screen)?.label || '3D SmartBank'}
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setScreen('notifications')}
              aria-label="View notifications"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 relative"
            >
              <Bell className="w-4 h-4" />
              {unreadNotifications > 0 && (
                <span className="sr-only">{unreadNotifications} unread notifications</span>
              )}
            </button>
            {user.role === 'CUSTOMER' && (
              <button
                type="button"
                onClick={() => setScreen('transfer')}
                className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold whitespace-nowrap shrink-0"
              >
                Quick Transfer
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-6 max-w-7xl w-full mx-auto">
          {isCustomerView ? (
            <CustomerViews
              screen={screen}
              token={token}
              darkMode={darkMode}
              accounts={accounts}
              transactions={transactions}
              beneficiaries={beneficiaries}
              cards={cards}
              loans={loans}
              bills={bills}
              monthlyStats={monthlyStats}
              spendingByCategory={spendingByCategory}
              unreadNotifications={unreadNotifications}
              onNavigate={setScreen}
              onRefresh={refreshData}
              onToast={showToast}
            />
          ) : isCommonView ? (
            <AccountCommonViews
              screen={screen}
              token={token}
              user={user}
              darkMode={darkMode}
              onToggleTheme={() => setDarkMode((d) => !d)}
              notifications={notifications}
              tickets={tickets}
              onRefresh={refreshData}
              onUserUpdated={setUser}
              onToast={showToast}
            />
          ) : (
            <AdminViews
              screen={screen}
              token={token}
              user={user}
              onRefresh={refreshData}
              onToast={showToast}
            />
          )}
        </main>
      </div>

      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-3 rounded-xl text-xs font-semibold shadow-lg border no-print ${
            toast.type === 'error'
              ? 'bg-red-600 text-white border-red-500'
              : 'bg-slate-900 dark:bg-blue-700 text-white border-slate-700'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
