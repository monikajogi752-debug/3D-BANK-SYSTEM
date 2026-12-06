import { useEffect, useState } from 'react';
import {
  ArrowRight,
  KeyRound,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import type { AuthUser, UserRole } from '../../types/banking';
import { apiRequest } from '../../utils/api';
import { SmartVault3D } from '../three/SmartVault3D';

interface AuthExperienceProps {
  darkMode: boolean;
  onToggleTheme: () => void;
  onAuthenticated: (token: string, user: AuthUser) => void;
  initialSkipSplash?: boolean;
}

type AuthScreen = 'splash' | 'login' | 'register' | 'otp' | 'claim_admin';

export function AuthExperience({
  darkMode,
  onToggleTheme,
  onAuthenticated,
  initialSkipSplash = false,
}: AuthExperienceProps) {
  const [screen, setScreen] = useState<AuthScreen>(initialSkipSplash ? 'login' : 'splash');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [vaultUnlocked, setVaultUnlocked] = useState(false);

  // Login state
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [testWithOtp, setTestWithOtp] = useState(false);

  // Registration state
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [address, setAddress] = useState('');
  const [dob, setDob] = useState('1994-06-15');

  // OTP state
  const [challengeToken, setChallengeToken] = useState('');
  const [otpEmail, setOtpEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [sandboxOtpPreview, setSandboxOtpPreview] = useState<string | null>(null);

  // Admin bootstrap state
  const [adminPasswordConfigured, setAdminPasswordConfigured] = useState(true);
  const [claimPassword, setClaimPassword] = useState('');

  useEffect(() => {
    apiRequest<{ adminPasswordConfigured: boolean }>('/api/auth/bootstrap-status')
      .then((res) => setAdminPasswordConfigured(res.adminPasswordConfigured))
      .catch(() => {});
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const res = await apiRequest<any>('/api/auth/login', {
        method: 'POST',
        body: { identifier, password },
      });
      if (res.otpRequired) {
        setChallengeToken(res.challengeToken);
        setOtpEmail(res.email);
        setSandboxOtpPreview(res.sandboxOtpPreview || null);
        setScreen('otp');
      } else {
        setVaultUnlocked(true);
        setTimeout(() => onAuthenticated(res.token, res.user), 350);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleDemoSignIn = async (role: UserRole) => {
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const res = await apiRequest<any>('/api/auth/demo-signin', {
        method: 'POST',
        body: { role, withOtp: testWithOtp },
      });
      if (res.otpRequired) {
        setChallengeToken(res.challengeToken);
        setOtpEmail(res.email);
        setSandboxOtpPreview(res.sandboxOtpPreview || null);
        setScreen('otp');
      } else {
        setVaultUnlocked(true);
        setTimeout(() => onAuthenticated(res.token, res.user), 350);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<any>('/api/auth/register', {
        method: 'POST',
        body: {
          fullName,
          username,
          email: regEmail,
          phoneNumber,
          password: regPassword,
          address,
          dateOfBirth: dob,
        },
      });
      setChallengeToken(res.challengeToken);
      setOtpEmail(res.email);
      setSandboxOtpPreview(res.sandboxOtpPreview || null);
      setInfo(res.message);
      setScreen('otp');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<any>('/api/auth/verify-otp', {
        method: 'POST',
        body: { challengeToken, code: otpCode },
      });
      setVaultUnlocked(true);
      setTimeout(() => onAuthenticated(res.token, res.user), 350);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<any>('/api/auth/claim-admin', {
        method: 'POST',
        body: { password: claimPassword },
      });
      setAdminPasswordConfigured(true);
      setInfo(res.message);
      setIdentifier('admin@smartbank.io');
      setScreen('login');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f4f7fb] dark:bg-[#060d1f] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Clean Top Bar */}
      <header className="h-16 px-6 border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-8 bg-white dark:bg-[#091229]">
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
          3D SmartBank
        </span>
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
          <button
            type="button"
            onClick={() => { setError(''); setScreen('splash'); }}
            className="hover:text-blue-700 dark:hover:text-cyan-400 transition-colors whitespace-nowrap shrink-0"
          >
            3D Vault
          </button>
          <button
            type="button"
            onClick={() => { setError(''); setScreen('login'); }}
            className="hover:text-blue-700 dark:hover:text-cyan-400 transition-colors whitespace-nowrap shrink-0"
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => { setError(''); setScreen('register'); }}
            className="hover:text-blue-700 dark:hover:text-cyan-400 transition-colors whitespace-nowrap shrink-0"
          >
            Open Account
          </button>
        </nav>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => { setError(''); setScreen('login'); }}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 text-white transition-colors whitespace-nowrap shrink-0"
          >
            Vault Sign In
          </button>
        </div>
      </header>

      {/* Main Split Stage */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        {/* Left 3D Vault Showcase */}
        <section className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#eef3fa] dark:bg-[#060d1f] overflow-hidden flex flex-col justify-between min-h-[380px] lg:min-h-[560px]">
          <div className="p-6 pb-2 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-blue-700 dark:text-cyan-400">
                Interactive 3D Security Vault · Prototype
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1 text-balance">
                Precision 3D Digital Banking &amp; Treasury
              </h1>
            </div>
          </div>

          <div className="flex-1 min-h-[280px]">
            <SmartVault3D unlocked={vaultUnlocked} darkMode={darkMode} />
          </div>

          <div className="px-6 py-4 border-t border-slate-200/70 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400">
            <span>Scrypt Hashing · AES-256-GCM · Atomic SQL Ledger</span>
            <span>Drag or hover to inspect vault mechanics</span>
          </div>
        </section>

        {/* Right Interactive Auth Panel */}
        <section className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-6 sm:p-8 flex flex-col justify-center">
          {error && (
            <div role="alert" className="mb-5 p-3.5 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-sm text-red-800 dark:text-red-200">
              {error}
            </div>
          )}
          {info && (
            <div className="mb-5 p-3.5 rounded-lg border border-cyan-300 dark:border-cyan-800 bg-cyan-50 dark:bg-cyan-950/40 text-sm text-cyan-900 dark:text-cyan-200">
              {info}
            </div>
          )}

          {screen === 'splash' && (
            <div className="space-y-6">
              <div>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white text-balance">
                  Welcome to 3D SmartBank
                </h2>
                <p className="mt-2 text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                  Manage multi-currency accounts, execute atomic transfers, control 3D metallic cards, track loans, and audit bank operations across Customer, Employee, and Administrator portals.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50">
                  <div className="font-semibold text-slate-900 dark:text-white">20 Integrated Screens</div>
                  <div className="mt-1 text-slate-500 dark:text-slate-400">Customer, Staff &amp; Admin portals</div>
                </div>
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50">
                  <div className="font-semibold text-slate-900 dark:text-white">21-Table SQL Schema</div>
                  <div className="mt-1 text-slate-500 dark:text-slate-400">ACID ledger &amp; audit trail</div>
                </div>
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50">
                  <div className="font-semibold text-slate-900 dark:text-white">JavaFX 3D Source</div>
                  <div className="mt-1 text-slate-500 dark:text-slate-400">Full desktop &amp; SQL blueprint</div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setScreen('login')}
                  className="px-5 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors"
                >
                  Enter Banking Portal
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setScreen('register')}
                  className="px-5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-semibold transition-colors"
                >
                  Open New Account
                </button>
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-200 dark:border-slate-800">
                Academic &amp; Prototype Notice: Built for demonstration and architecture validation; undergo independent security auditing before production deployment.
              </p>
            </div>
          )}

          {screen === 'login' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                    Sign In to Your Vault
                  </h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                    Protected by scrypt hashing, account lockout, and 2FA verification.
                  </p>
                </div>
              </div>

              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label htmlFor="login-identifier" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Email or Username
                  </label>
                  <input
                    id="login-identifier"
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="elena.vance@smartbank.io"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Password
                  </label>
                  <input
                    id="login-password"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your vault password"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <Lock className="w-4 h-4" />
                  {loading ? 'Verifying...' : 'Sign In'}
                </button>
              </form>

              {/* Quick Sandbox Role Access */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Quick Prototype Sandbox Access
                  </span>
                  <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={testWithOtp}
                      onChange={(e) => setTestWithOtp(e.target.checked)}
                      className="rounded border-slate-300 dark:border-slate-700"
                    />
                    Verify with 2FA OTP
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleDemoSignIn('CUSTOMER')}
                    className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-blue-500 hover:bg-blue-50/60 dark:hover:bg-blue-950/40 text-xs font-semibold text-left transition-colors"
                  >
                    <div className="text-blue-700 dark:text-cyan-400">Customer Portal</div>
                    <div className="text-slate-500 dark:text-slate-400 font-normal mt-0.5">Elena Vance</div>
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleDemoSignIn('EMPLOYEE')}
                    className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-blue-500 hover:bg-blue-50/60 dark:hover:bg-blue-950/40 text-xs font-semibold text-left transition-colors"
                  >
                    <div className="text-blue-700 dark:text-cyan-400">Bank Employee</div>
                    <div className="text-slate-500 dark:text-slate-400 font-normal mt-0.5">Marcus Chen</div>
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleDemoSignIn('ADMIN')}
                    className="px-3 py-2 rounded-lg border border-amber-300/70 dark:border-amber-700/60 hover:border-amber-500 hover:bg-amber-50/60 dark:hover:bg-amber-950/30 text-xs font-semibold text-left transition-colors"
                  >
                    <div className="text-amber-700 dark:text-amber-400">Administrator</div>
                    <div className="text-slate-500 dark:text-slate-400 font-normal mt-0.5">Victoria Sterling</div>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 pt-2">
                <button
                  type="button"
                  onClick={() => { setError(''); setScreen('register'); }}
                  className="text-blue-700 dark:text-cyan-400 font-semibold hover:underline inline-flex items-center gap-1"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Create New Customer Account
                </button>
                {!adminPasswordConfigured && (
                  <button
                    type="button"
                    onClick={() => { setError(''); setScreen('claim_admin'); }}
                    className="text-amber-700 dark:text-amber-400 font-semibold hover:underline inline-flex items-center gap-1"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    Set Initial Admin Password
                  </button>
                )}
              </div>
            </div>
          )}

          {screen === 'register' && (
            <div className="space-y-5">
              <div>
                <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                  Open a SmartBank Account
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                  New accounts include instant Smart Checking provisioning and 2FA protection.
                </p>
              </div>

              <form onSubmit={handleRegister} className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label htmlFor="reg-fullname" className="block text-xs font-semibold mb-1">Full Name</label>
                  <input
                    id="reg-fullname"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Alex Rivera"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="reg-username" className="block text-xs font-semibold mb-1">Username</label>
                  <input
                    id="reg-username"
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="alex.rivera"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="reg-email" className="block text-xs font-semibold mb-1">Email</label>
                  <input
                    id="reg-email"
                    type="email"
                    required
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="alex@example.com"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="reg-phone" className="block text-xs font-semibold mb-1">Phone Number</label>
                  <input
                    id="reg-phone"
                    type="tel"
                    required
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    placeholder="+1 (415) 555-0192"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="reg-dob" className="block text-xs font-semibold mb-1">Date of Birth</label>
                  <input
                    id="reg-dob"
                    type="date"
                    required
                    value={dob}
                    onChange={(e) => setDob(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="reg-password" className="block text-xs font-semibold mb-1">Password (8+ chars, Aa1)</label>
                  <input
                    id="reg-password"
                    type="password"
                    required
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Create strong password"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="reg-address" className="block text-xs font-semibold mb-1">Residential Address</label>
                  <input
                    id="reg-address"
                    type="text"
                    required
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="500 Howard St, San Francisco, CA"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>
                <div className="sm:col-span-2 flex items-center gap-3 pt-2">
                  <button
                    type="submit"
                    disabled={loading}
                    className="flex-1 py-2.5 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold transition-colors"
                  >
                    {loading ? 'Creating Vault...' : 'Register & Send OTP'}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setError(''); setScreen('login'); }}
                    className="py-2.5 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold"
                  >
                    Back to Sign In
                  </button>
                </div>
              </form>
            </div>
          )}

          {screen === 'otp' && (
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-cyan-50 dark:bg-cyan-950/60 text-cyan-700 dark:text-cyan-400">
                  <ShieldCheck className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                    Two-Factor OTP Verification
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Verification challenge issued for {otpEmail}
                  </p>
                </div>
              </div>

              {sandboxOtpPreview && (
                <div className="p-3.5 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 flex items-center justify-between">
                  <div className="text-xs text-amber-900 dark:text-amber-200">
                    Sandbox OTP Delivery: <span className="font-mono font-bold text-sm ml-1">{sandboxOtpPreview}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOtpCode(sandboxOtpPreview)}
                    className="px-2.5 py-1 rounded bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700"
                  >
                    Auto-Fill Code
                  </button>
                </div>
              )}

              <form onSubmit={handleVerifyOtp} className="space-y-4">
                <div>
                  <label htmlFor="otp-code-input" className="block text-xs font-semibold mb-1.5">
                    6-Digit Security Code
                  </label>
                  <input
                    id="otp-code-input"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="000000"
                    className="w-full px-4 py-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-xl tracking-[0.4em] text-center"
                  />
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="submit"
                    disabled={loading}
                    className="flex-1 py-2.5 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
                  >
                    <UserCheck className="w-4 h-4" />
                    {loading ? 'Unlocking Vault...' : 'Verify & Unlock Vault'}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setError(''); setScreen('login'); }}
                    className="py-2.5 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          )}

          {screen === 'claim_admin' && (
            <div className="space-y-5">
              <div>
                <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                  Configure Administrator Password
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                  First-run setup for <span className="font-mono">admin@smartbank.io</span>. Once claimed, this form locks permanently.
                </p>
              </div>
              <form onSubmit={handleClaimAdmin} className="space-y-4">
                <div>
                  <label htmlFor="claim-admin-pw" className="block text-xs font-semibold mb-1.5">
                    New Administrator Password
                  </label>
                  <input
                    id="claim-admin-pw"
                    type="password"
                    required
                    value={claimPassword}
                    onChange={(e) => setClaimPassword(e.target.value)}
                    placeholder="8+ chars, uppercase, lowercase, number"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="submit"
                    disabled={loading}
                    className="flex-1 py-2.5 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold"
                  >
                    Save Admin Password
                  </button>
                  <button
                    type="button"
                    onClick={() => setScreen('login')}
                    className="py-2.5 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
