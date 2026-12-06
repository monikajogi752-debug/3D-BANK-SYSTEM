import { useState } from 'react';
import { Bell, CheckCheck, HelpCircle, Lock, ShieldCheck, User } from 'lucide-react';
import type { AuthUser, NotificationItem, ScreenId, SupportTicket } from '../../types/banking';
import { apiRequest } from '../../utils/api';

interface AccountCommonViewsProps {
  screen: ScreenId;
  token: string;
  user: AuthUser;
  darkMode: boolean;
  onToggleTheme: () => void;
  notifications: NotificationItem[];
  tickets: SupportTicket[];
  onRefresh: () => Promise<void>;
  onUserUpdated: (user: AuthUser) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export function AccountCommonViews({
  screen,
  token,
  user,
  darkMode,
  onToggleTheme,
  notifications,
  tickets,
  onRefresh,
  onUserUpdated,
  onToast,
}: AccountCommonViewsProps) {
  const [notifFilter, setNotifFilter] = useState<'ALL' | 'UNREAD'>('ALL');
  const [fullName, setFullName] = useState(user.fullName);
  const [phoneNumber, setPhoneNumber] = useState(user.phoneNumber);
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(user.twoFactorEnabled);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);

  // Support state
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState('Account & Transfers');
  const [priority, setPriority] = useState<'LOW' | 'MEDIUM' | 'HIGH'>('MEDIUM');
  const [message, setMessage] = useState('');
  const [staffReply, setStaffReply] = useState<Record<number, string>>({});

  if (screen === 'notifications') {
    const visible = notifFilter === 'UNREAD' ? notifications.filter((n) => !n.isRead) : notifications;

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Notifications Center
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Real-time transaction alerts, security advisories, and loan status updates.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setNotifFilter('ALL')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold ${notifFilter === 'ALL' ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-600 dark:text-slate-300'}`}
              >
                All ({notifications.length})
              </button>
              <button
                type="button"
                onClick={() => setNotifFilter('UNREAD')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold ${notifFilter === 'UNREAD' ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-600 dark:text-slate-300'}`}
              >
                Unread ({notifications.filter((n) => !n.isRead).length})
              </button>
            </div>
            <button
              type="button"
              onClick={async () => {
                await apiRequest('/api/notifications/read-all', { method: 'POST', token });
                await onRefresh();
                onToast('All notifications marked as read.');
              }}
              className="px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <CheckCheck className="w-4 h-4" />
              Mark All Read
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] divide-y divide-slate-200 dark:divide-slate-800">
          {visible.map((n) => (
            <div key={n.notificationId} className="p-5 flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-cyan-400">
                  <Bell className="w-4 h-4" />
                </div>
                <div>
                  <div className="font-semibold text-sm text-slate-900 dark:text-white">
                    {n.title} {!n.isRead && <span className="text-xs font-medium text-blue-700 dark:text-cyan-400 ml-2">New</span>}
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5">{n.message}</p>
                  <div className="text-xs text-slate-400 mt-1 tabular-nums">
                    {n.category} · {n.createdAt}
                  </div>
                </div>
              </div>
              {!n.isRead && (
                <button
                  type="button"
                  onClick={async () => {
                    await apiRequest(`/api/notifications/${n.notificationId}/read`, { method: 'PATCH', token });
                    await onRefresh();
                  }}
                  className="px-3 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                >
                  Mark Read
                </button>
              )}
            </div>
          ))}
          {visible.length === 0 && (
            <div className="p-10 text-center text-sm text-slate-500">No notifications in this view.</div>
          )}
        </div>
      </div>
    );
  }

  if (screen === 'profile') {
    const handleSaveProfile = async (e: React.FormEvent) => {
      e.preventDefault();
      setBusy(true);
      try {
        const res = await apiRequest<{ user: AuthUser }>('/api/profile', {
          method: 'PUT',
          token,
          body: { fullName, phoneNumber, twoFactorEnabled },
        });
        onUserUpdated(res.user);
        onToast('Profile & 2FA settings updated.');
      } catch (err: any) {
        onToast(err.message, 'error');
      } finally {
        setBusy(false);
      }
    };

    const handleChangePassword = async (e: React.FormEvent) => {
      e.preventDefault();
      setBusy(true);
      try {
        await apiRequest('/api/profile/change-password', {
          method: 'POST',
          token,
          body: { currentPassword, newPassword },
        });
        setCurrentPassword('');
        setNewPassword('');
        onToast('Password updated securely using scrypt hashing.');
      } catch (err: any) {
        onToast(err.message, 'error');
      } finally {
        setBusy(false);
      }
    };

    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-6 space-y-5">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-cyan-400">
              <User className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-xl font-bold">Profile &amp; Two-Factor Authentication</h2>
              <p className="text-xs text-slate-500">{user.email} · Role: {user.role}</p>
            </div>
          </div>

          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div>
              <label htmlFor="prof-name" className="block text-xs font-semibold mb-1">Full Name</label>
              <input
                id="prof-name"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
            </div>
            <div>
              <label htmlFor="prof-phone" className="block text-xs font-semibold mb-1">Phone Number</label>
              <input
                id="prof-phone"
                type="text"
                required
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
            </div>
            <div className="flex items-center justify-between p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <div>
                  <div className="text-xs font-semibold">Two-Factor OTP Verification</div>
                  <div className="text-xs text-slate-500">Require 6-digit OTP code on password login</div>
                </div>
              </div>
              <input
                type="checkbox"
                aria-label="Enable two-factor authentication"
                checked={twoFactorEnabled}
                onChange={(e) => setTwoFactorEnabled(e.target.checked)}
                className="w-4 h-4"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold"
            >
              Save Profile Settings
            </button>
          </form>
        </div>

        <div className="lg:col-span-6 space-y-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-600">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display text-lg font-bold">Password &amp; Security</h3>
                <p className="text-xs text-slate-500">Passwords are salted and hashed with scrypt on the server.</p>
              </div>
            </div>
            <form onSubmit={handleChangePassword} className="space-y-3.5">
              <div>
                <label htmlFor="prof-curr-pw" className="block text-xs font-semibold mb-1">
                  Current Password (leave blank if setting first password)
                </label>
                <input
                  id="prof-curr-pw"
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                />
              </div>
              <div>
                <label htmlFor="prof-new-pw" className="block text-xs font-semibold mb-1">
                  New Strong Password (8+ chars, Aa1)
                </label>
                <input
                  id="prof-new-pw"
                  type="password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="px-5 py-2.5 rounded-lg bg-slate-900 dark:bg-blue-700 text-white text-xs font-semibold"
              >
                Update Password
              </button>
            </form>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-6 flex items-center justify-between">
            <div>
              <div className="font-semibold text-sm">Appearance Mode</div>
              <div className="text-xs text-slate-500">Switch between Deep Obsidian Navy and Crisp Light Mode</div>
            </div>
            <button
              type="button"
              onClick={onToggleTheme}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
            >
              {darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Help & Support Screen
  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/api/support', {
        method: 'POST',
        token,
        body: { subject, category, priority, message },
      });
      setSubject('');
      setMessage('');
      await onRefresh();
      onToast('Support ticket submitted.');
    } catch (err: any) {
      onToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <HelpCircle className="w-5 h-5 text-blue-700 dark:text-cyan-400" />
          <h2 className="font-display text-xl font-bold">Help &amp; Customer Support</h2>
        </div>

        <form onSubmit={handleSubmitTicket} className="space-y-3.5">
          <div>
            <label htmlFor="sup-subj" className="block text-xs font-semibold mb-1">Subject</label>
            <input
              id="sup-subj"
              type="text"
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Card dispute or FX wire inquiry"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="sup-cat" className="block text-xs font-semibold mb-1">Category</label>
              <select
                id="sup-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              >
                <option value="Account & Transfers">Account &amp; Transfers</option>
                <option value="Cards & Security">Cards &amp; Security</option>
                <option value="Loans & Credit">Loans &amp; Credit</option>
                <option value="Limits & FX">Limits &amp; FX</option>
              </select>
            </div>
            <div>
              <label htmlFor="sup-pri" className="block text-xs font-semibold mb-1">Priority</label>
              <select
                id="sup-pri"
                value={priority}
                onChange={(e) => setPriority(e.target.value as any)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              >
                <option value="LOW">Low</option>
                <option value="MEDIUM">Medium</option>
                <option value="HIGH">High</option>
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="sup-msg" className="block text-xs font-semibold mb-1">Details</label>
            <textarea
              id="sup-msg"
              rows={4}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Describe how our operations team can assist..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold"
          >
            Submit Support Ticket
          </button>
        </form>

        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
          Prototype Security Advisory: 3D SmartBank is an academic and architectural banking prototype. Independent penetration testing, PCI-DSS compliance verification, and formal security auditing are required prior to any real-world production deployment.
        </div>
      </div>

      <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b152d] p-6 space-y-4">
        <h3 className="font-display text-lg font-bold">Support Requests ({tickets.length})</h3>
        <div className="space-y-3">
          {tickets.map((t) => (
            <div key={t.ticketId} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="font-semibold text-sm">{t.subject}</div>
                <span className="text-xs font-medium text-blue-700 dark:text-cyan-400">{t.status}</span>
              </div>
              <div className="text-xs text-slate-500">
                {t.userName} · {t.category} · Priority {t.priority}
              </div>
              <p className="text-sm text-slate-700 dark:text-slate-200">{t.message}</p>
              {t.staffResponse && (
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 text-xs text-slate-600 dark:text-slate-300">
                  Staff Response: {t.staffResponse}
                </div>
              )}
              {(user.role === 'EMPLOYEE' || user.role === 'ADMIN') && t.status !== 'RESOLVED' && (
                <div className="flex items-center gap-2 pt-2">
                  <input
                    type="text"
                    placeholder="Write official staff response..."
                    value={staffReply[t.ticketId] || ''}
                    onChange={(e) => setStaffReply((r) => ({ ...r, [t.ticketId]: e.target.value }))}
                    className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/api/support/${t.ticketId}`, {
                        method: 'PATCH',
                        token,
                        body: { status: 'RESOLVED', staffResponse: staffReply[t.ticketId] || 'Resolved by SmartBank Operations.' },
                      });
                      await onRefresh();
                      onToast(`Ticket #${t.ticketId} resolved.`);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                  >
                    Resolve
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
