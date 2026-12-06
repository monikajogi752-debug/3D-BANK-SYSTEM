import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { db, getUserWithRoleById, initDatabaseSchema, seedDatabaseIfEmpty } from './server/db';
import {
  decryptSensitive,
  encryptSensitive,
  generateOtpCode,
  generateReferenceNumber,
  generateSessionToken,
  hashPassword,
  hashToken,
  verifyPassword,
} from './server/security';
import {
  assessTransactionRisk,
  calculateMonthlyPaymentCents,
  convertCurrencyCents,
  parseAmountToCents,
  validateAccountNumber,
  validateEmail,
  validatePasswordStrength,
} from './src/utils/bankingMath';

initDatabaseSchema();
seedDatabaseIfEmpty();

const app = express();
app.use(express.json({ limit: '1mb' }));

interface AuthedRequest extends Request {
  authUser?: {
    userId: number;
    customerId: number | null;
    username: string;
    email: string;
    fullName: string;
    phoneNumber: string;
    role: 'CUSTOMER' | 'EMPLOYEE' | 'ADMIN';
    twoFactorEnabled: boolean;
    status: string;
    kycVerified: boolean;
    createdAt: string;
    sessionTokenHash: string;
  };
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || '127.0.0.1';
}

function writeAuditLog(
  userId: number | null,
  actorName: string,
  actorRole: string,
  action: string,
  resource: string,
  details: string,
  ipAddress: string,
) {
  db.prepare(`
    INSERT INTO audit_logs (user_id, actor_name, actor_role, action, resource, details, ip_address)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(userId, actorName, actorRole, action, resource, details, ipAddress);
}

function createNotification(
  userId: number,
  title: string,
  message: string,
  category: 'SECURITY' | 'TRANSACTION' | 'LOAN' | 'CARD' | 'SYSTEM',
) {
  db.prepare(`
    INSERT INTO notifications (user_id, title, message, category)
    VALUES (?, ?, ?, ?)
  `).run(userId, title, message, category);
}

function getSessionTtlMinutes(): number {
  const row = db.prepare(`SELECT setting_value FROM system_settings WHERE setting_key = 'SESSION_TIMEOUT_MINUTES'`).get() as { setting_value: string } | undefined;
  const parsed = Number(row?.setting_value || process.env.SMARTBANK_SESSION_TTL_MINUTES || 15);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 15;
}

function createUserSession(userId: number): string {
  const rawToken = generateSessionToken();
  const tokenHash = hashToken(rawToken);
  const ttlMinutes = getSessionTtlMinutes();
  db.prepare(`
    INSERT INTO sessions (user_id, token_hash, last_active_at, expires_at)
    VALUES (?, ?, datetime('now'), datetime('now', ?))
  `).run(userId, tokenHash, `+${ttlMinutes} minutes`);
  return rawToken;
}

function formatUserPayload(u: any) {
  return {
    userId: u.user_id,
    username: u.username,
    email: u.email,
    fullName: u.full_name,
    phoneNumber: u.phone_number,
    role: u.role,
    twoFactorEnabled: Boolean(u.two_factor_enabled),
    status: u.status,
    kycVerified: Boolean(u.kyc_verified),
    createdAt: u.created_at,
  };
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const tokenHash = hashToken(token);

  const session = db.prepare(`
    SELECT session_id, user_id, expires_at, revoked
    FROM sessions
    WHERE token_hash = ?
  `).get(tokenHash) as { session_id: number; user_id: number; expires_at: string; revoked: number } | undefined;

  if (!session || session.revoked) {
    res.status(401).json({ error: 'Session expired or revoked. Please sign in again.' });
    return;
  }

  const expiredCheck = db.prepare(`SELECT datetime(?) <= datetime('now') as is_expired`).get(session.expires_at) as { is_expired: number };
  if (expiredCheck.is_expired) {
    db.prepare(`UPDATE sessions SET revoked = 1 WHERE session_id = ?`).run(session.session_id);
    res.status(401).json({ error: 'Session timed out due to inactivity.' });
    return;
  }

  const u = getUserWithRoleById(session.user_id);
  if (!u || u.status !== 'ACTIVE') {
    res.status(403).json({ error: 'Account is inactive or suspended.' });
    return;
  }

  // Sliding session window
  const ttlMinutes = getSessionTtlMinutes();
  db.prepare(`
    UPDATE sessions
    SET last_active_at = datetime('now'), expires_at = datetime('now', ?)
    WHERE session_id = ?
  `).run(`+${ttlMinutes} minutes`, session.session_id);

  req.authUser = {
    userId: u.user_id,
    customerId: u.customer_id ?? null,
    username: u.username,
    email: u.email,
    fullName: u.full_name,
    phoneNumber: u.phone_number,
    role: u.role,
    twoFactorEnabled: Boolean(u.two_factor_enabled),
    status: u.status,
    kycVerified: Boolean(u.kyc_verified),
    createdAt: u.created_at,
    sessionTokenHash: tokenHash,
  };
  next();
}

function requireRole(...roles: Array<'CUSTOMER' | 'EMPLOYEE' | 'ADMIN'>) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.authUser || !roles.includes(req.authUser.role)) {
      res.status(403).json({ error: 'Insufficient permissions for this operation.' });
      return;
    }
    next();
  };
}

// ---------- AUTH ROUTES ----------

app.get('/api/auth/bootstrap-status', (_req, res) => {
  const admin = db.prepare(`SELECT password_hash FROM users WHERE email = 'admin@smartbank.io'`).get() as { password_hash: string | null } | undefined;
  const hasEnvAdminPasscode = Boolean(process.env.SMARTBANK_ADMIN_PASSCODE);
  const adminPasswordClaimed = Boolean(admin?.password_hash);
  res.json({
    demoEnabled: process.env.SMARTBANK_DISABLE_DEMO !== 'true',
    adminPasswordConfigured: hasEnvAdminPasscode || adminPasswordClaimed,
  });
});

app.post('/api/auth/claim-admin', (req, res) => {
  const { password } = req.body || {};
  if (process.env.SMARTBANK_ADMIN_PASSCODE) {
    res.status(409).json({ error: 'Admin passcode is managed by environment secrets.' });
    return;
  }
  const admin = db.prepare(`SELECT user_id, password_hash, full_name FROM users WHERE email = 'admin@smartbank.io'`).get() as any;
  if (!admin) {
    res.status(404).json({ error: 'Admin account not found.' });
    return;
  }
  if (admin.password_hash) {
    res.status(409).json({ error: 'Admin password has already been claimed.' });
    return;
  }
  const check = validatePasswordStrength(String(password || ''));
  if (!check.valid) {
    res.status(400).json({ error: check.message });
    return;
  }
  const hashed = hashPassword(String(password));
  db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE user_id = ?`).run(hashed, admin.user_id);
  writeAuditLog(admin.user_id, admin.full_name, 'ADMIN', 'ADMIN_CREDENTIAL_CLAIMED', 'USER', 'Initial administrator password configured.', getClientIp(req));
  res.json({ success: true, message: 'Administrator password configured. You may now sign in.' });
});

app.post('/api/auth/register', (req, res) => {
  const { fullName, username, email, phoneNumber, password, address, dateOfBirth, nationalId } = req.body || {};
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanUsername = String(username || '').trim().toLowerCase();
  const cleanName = String(fullName || '').trim();
  const cleanPhone = String(phoneNumber || '').trim();

  if (!cleanName || cleanName.length < 2) {
    res.status(400).json({ error: 'Full name is required.' });
    return;
  }
  if (!/^[a-z0-9._-]{3,30}$/.test(cleanUsername)) {
    res.status(400).json({ error: 'Username must be 3-30 alphanumeric characters.' });
    return;
  }
  if (!validateEmail(cleanEmail)) {
    res.status(400).json({ error: 'Valid email address is required.' });
    return;
  }
  const pwCheck = validatePasswordStrength(String(password || ''));
  if (!pwCheck.valid) {
    res.status(400).json({ error: pwCheck.message });
    return;
  }

  const dup = db.prepare(`SELECT user_id FROM users WHERE email = ? OR username = ?`).get(cleanEmail, cleanUsername);
  if (dup) {
    res.status(409).json({ error: 'An account with this email or username already exists.' });
    return;
  }

  const pwHash = hashPassword(String(password));
  const ip = getClientIp(req);

  db.exec('BEGIN IMMEDIATE');
  try {
    const userId = Number(
      db.prepare(`
        INSERT INTO users (username, email, password_hash, full_name, phone_number, two_factor_enabled, status)
        VALUES (?, ?, ?, ?, ?, 1, 'ACTIVE')
      `).run(cleanUsername, cleanEmail, pwHash, cleanName, cleanPhone || '+1 (555) 010-2000').lastInsertRowid,
    );

    const roleId = (db.prepare(`SELECT role_id FROM roles WHERE role_name = 'CUSTOMER'`).get() as { role_id: number }).role_id;
    db.prepare(`INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)`).run(userId, roleId);

    const customerId = Number(
      db.prepare(`
        INSERT INTO customers (user_id, national_id_encrypted, address, date_of_birth, kyc_verified)
        VALUES (?, ?, ?, ?, 1)
      `).run(
        userId,
        encryptSensitive(String(nationalId || 'ID-PENDING-KYC')),
        String(address || 'Address on file'),
        String(dateOfBirth || '1995-01-01'),
      ).lastInsertRowid,
    );

    const chkType = (db.prepare(`SELECT account_type_id FROM account_types WHERE type_code = 'CHECKING'`).get() as { account_type_id: number }).account_type_id;
    const acctNum = `SB-CHK-${Math.floor(100000 + Math.random() * 899999)}`;
    const accountId = Number(
      db.prepare(`
        INSERT INTO accounts (customer_id, account_number, account_type_id, balance_cents, available_balance_cents, currency, status)
        VALUES (?, ?, ?, 250000, 250000, 'USD', 'ACTIVE')
      `).run(customerId, acctNum, chkType).lastInsertRowid,
    );

    db.prepare(`
      INSERT INTO transactions (sender_account_id, receiver_account_id, amount_cents, currency, transaction_type, description, reference_number, transaction_status)
      VALUES (NULL, ?, 250000, 'USD', 'DEPOSIT', 'Welcome Opening Credit', ?, 'COMPLETED')
    `).run(accountId, generateReferenceNumber('OPN'));

    createNotification(userId, 'Welcome to 3D SmartBank', `Your Smart Checking account ${acctNum} is open with $2,500.00 starter balance.`, 'SYSTEM');
    writeAuditLog(userId, cleanName, 'CUSTOMER', 'CUSTOMER_REGISTERED', 'USER', `Registered account ${cleanEmail}`, ip);

    const otp = generateOtpCode();
    const challengeToken = generateSessionToken();
    db.prepare(`
      INSERT INTO otp_verifications (user_id, challenge_token, otp_hash, purpose, expires_at)
      VALUES (?, ?, ?, 'REGISTRATION_VERIFY', datetime('now', '+5 minutes'))
    `).run(userId, challengeToken, hashToken(otp));

    db.exec('COMMIT');

    res.status(201).json({
      otpRequired: true,
      challengeToken,
      email: cleanEmail,
      sandboxOtpPreview: process.env.SMARTBANK_DISABLE_DEMO === 'true' ? undefined : otp,
      message: 'Account created. Enter the 6-digit verification code to enter your vault.',
    });
  } catch (err: any) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message || 'Registration failed.' });
  }
});

app.post('/api/auth/login', (req, res) => {
  const { identifier, password } = req.body || {};
  const id = String(identifier || '').trim().toLowerCase();
  const pw = String(password || '');
  const ip = getClientIp(req);

  if (!id || !pw) {
    res.status(400).json({ error: 'Email/username and password are required.' });
    return;
  }

  const user = db.prepare(`
    SELECT u.*, r.role_name as role
    FROM users u
    JOIN user_roles ur ON u.user_id = ur.user_id
    JOIN roles r ON ur.role_id = r.role_id
    WHERE lower(u.email) = ? OR lower(u.username) = ?
  `).get(id, id) as any;

  if (!user) {
    db.prepare(`INSERT INTO login_attempts (identifier, success, ip_address, reason) VALUES (?, 0, ?, 'Unknown account')`).run(id, ip);
    res.status(401).json({ error: 'Invalid credentials.' });
    return;
  }

  if (user.status !== 'ACTIVE') {
    db.prepare(`INSERT INTO login_attempts (identifier, success, ip_address, reason) VALUES (?, 0, ?, 'Account suspended')`).run(id, ip);
    res.status(403).json({ error: 'Account is deactivated or suspended.' });
    return;
  }

  if (user.locked_until) {
    const stillLocked = db.prepare(`SELECT datetime(?) > datetime('now') as locked`).get(user.locked_until) as { locked: number };
    if (stillLocked.locked) {
      db.prepare(`INSERT INTO login_attempts (identifier, success, ip_address, reason) VALUES (?, 0, ?, 'Account locked out')`).run(id, ip);
      res.status(423).json({ error: 'Account temporarily locked after repeated failed attempts. Try again later.' });
      return;
    }
  }

  let valid = false;
  if (user.role === 'ADMIN' && process.env.SMARTBANK_ADMIN_PASSCODE) {
    valid = pw === process.env.SMARTBANK_ADMIN_PASSCODE || verifyPassword(pw, user.password_hash);
  } else {
    valid = verifyPassword(pw, user.password_hash);
  }

  if (!valid) {
    const nextFailed = (user.failed_attempts || 0) + 1;
    const maxAttempts = 5;
    if (nextFailed >= maxAttempts) {
      db.prepare(`UPDATE users SET failed_attempts = ?, locked_until = datetime('now', '+15 minutes') WHERE user_id = ?`).run(nextFailed, user.user_id);
      writeAuditLog(user.user_id, user.full_name, user.role, 'ACCOUNT_LOCKED', 'SECURITY', 'Locked after 5 failed login attempts.', ip);
    } else {
      db.prepare(`UPDATE users SET failed_attempts = ? WHERE user_id = ?`).run(nextFailed, user.user_id);
    }
    db.prepare(`INSERT INTO login_attempts (identifier, success, ip_address, reason) VALUES (?, 0, ?, 'Invalid password')`).run(id, ip);
    res.status(401).json({
      error: nextFailed >= maxAttempts
        ? 'Account locked for 15 minutes due to 5 failed attempts.'
        : `Invalid credentials (${maxAttempts - nextFailed} attempts remaining).`,
    });
    return;
  }

  db.prepare(`UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE user_id = ?`).run(user.user_id);
  db.prepare(`INSERT INTO login_attempts (identifier, success, ip_address, reason) VALUES (?, 1, ?, 'Password verified')`).run(id, ip);

  if (user.two_factor_enabled) {
    const otp = generateOtpCode();
    const challengeToken = generateSessionToken();
    db.prepare(`
      INSERT INTO otp_verifications (user_id, challenge_token, otp_hash, purpose, expires_at)
      VALUES (?, ?, ?, 'LOGIN_2FA', datetime('now', '+5 minutes'))
    `).run(user.user_id, challengeToken, hashToken(otp));

    res.json({
      otpRequired: true,
      challengeToken,
      email: user.email,
      sandboxOtpPreview: process.env.SMARTBANK_DISABLE_DEMO === 'true' ? undefined : otp,
    });
    return;
  }

  const token = createUserSession(user.user_id);
  const fullUser = getUserWithRoleById(user.user_id);
  writeAuditLog(user.user_id, user.full_name, user.role, 'USER_LOGIN', 'SESSION', 'Authenticated without 2FA', ip);
  res.json({ otpRequired: false, token, user: formatUserPayload(fullUser) });
});

app.post('/api/auth/demo-signin', (req, res) => {
  if (process.env.SMARTBANK_DISABLE_DEMO === 'true') {
    res.status(403).json({ error: 'Demo sandbox login is disabled.' });
    return;
  }
  const { role = 'CUSTOMER', withOtp = false } = req.body || {};
  const emailMap: Record<string, string> = {
    CUSTOMER: 'elena.vance@smartbank.io',
    EMPLOYEE: 'marcus.chen@smartbank.io',
    ADMIN: 'admin@smartbank.io',
  };
  const targetEmail = emailMap[String(role).toUpperCase()];
  if (!targetEmail) {
    res.status(400).json({ error: 'Invalid demo role.' });
    return;
  }
  const user = db.prepare(`SELECT user_id, email, full_name FROM users WHERE email = ?`).get(targetEmail) as any;
  if (!user) {
    res.status(404).json({ error: 'Demo profile not found.' });
    return;
  }

  const ip = getClientIp(req);
  if (withOtp) {
    const otp = generateOtpCode();
    const challengeToken = generateSessionToken();
    db.prepare(`
      INSERT INTO otp_verifications (user_id, challenge_token, otp_hash, purpose, expires_at)
      VALUES (?, ?, ?, 'LOGIN_2FA', datetime('now', '+5 minutes'))
    `).run(user.user_id, challengeToken, hashToken(otp));
    res.json({
      otpRequired: true,
      challengeToken,
      email: user.email,
      sandboxOtpPreview: otp,
    });
    return;
  }

  const token = createUserSession(user.user_id);
  const fullUser = getUserWithRoleById(user.user_id);
  db.prepare(`INSERT INTO login_attempts (identifier, success, ip_address, reason) VALUES (?, 1, ?, 'Sandbox quick sign-in')`).run(user.email, ip);
  writeAuditLog(user.user_id, fullUser.full_name, fullUser.role, 'SANDBOX_LOGIN', 'SESSION', `Signed in as ${fullUser.role}`, ip);
  res.json({ otpRequired: false, token, user: formatUserPayload(fullUser) });
});

app.post('/api/auth/verify-otp', (req, res) => {
  const { challengeToken, code } = req.body || {};
  const cleanCode = String(code || '').trim();
  if (!challengeToken || !/^\d{6}$/.test(cleanCode)) {
    res.status(400).json({ error: 'Valid 6-digit OTP code is required.' });
    return;
  }

  const row = db.prepare(`
    SELECT * FROM otp_verifications
    WHERE challenge_token = ? AND consumed = 0
  `).get(String(challengeToken)) as any;

  if (!row) {
    res.status(400).json({ error: 'Verification challenge not found or already used.' });
    return;
  }

  const expired = db.prepare(`SELECT datetime(?) <= datetime('now') as is_expired`).get(row.expires_at) as { is_expired: number };
  if (expired.is_expired) {
    res.status(400).json({ error: 'Verification code expired. Please sign in again.' });
    return;
  }

  if (hashToken(cleanCode) !== row.otp_hash) {
    res.status(401).json({ error: 'Incorrect 6-digit verification code.' });
    return;
  }

  db.prepare(`UPDATE otp_verifications SET consumed = 1 WHERE otp_id = ?`).run(row.otp_id);
  const token = createUserSession(row.user_id);
  const fullUser = getUserWithRoleById(row.user_id);
  writeAuditLog(row.user_id, fullUser.full_name, fullUser.role, 'OTP_VERIFIED', 'SESSION', `Verified ${row.purpose}`, getClientIp(req));
  res.json({ token, user: formatUserPayload(fullUser) });
});

app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
  db.prepare(`UPDATE sessions SET revoked = 1 WHERE token_hash = ?`).run(req.authUser!.sessionTokenHash);
  writeAuditLog(req.authUser!.userId, req.authUser!.fullName, req.authUser!.role, 'USER_LOGOUT', 'SESSION', 'User signed out', getClientIp(req));
  res.json({ success: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  const fullUser = getUserWithRoleById(req.authUser!.userId);
  res.json({ user: formatUserPayload(fullUser) });
});

// ---------- CUSTOMER BANKING ROUTES ----------

function getCustomerAccounts(customerId: number) {
  return db.prepare(`
    SELECT a.account_id as accountId, a.customer_id as customerId, a.account_number as accountNumber,
           at.type_name as accountType, a.balance_cents as balanceCents,
           a.available_balance_cents as availableBalanceCents, a.currency, a.status, a.opened_at as openedAt
    FROM accounts a
    JOIN account_types at ON a.account_type_id = at.account_type_id
    WHERE a.customer_id = ?
    ORDER BY a.account_id ASC
  `).all(customerId);
}

app.get('/api/dashboard', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  if (!user.customerId) {
    // Employee or Admin viewing personal dashboard fallback -> return bank summary + personal profile
    res.json({
      accounts: [],
      transactions: [],
      loans: [],
      cards: [],
      unreadNotifications: (db.prepare(`SELECT COUNT(*) as c FROM notifications WHERE user_id = ? AND is_read = 0`).get(user.userId) as { c: number }).c,
      monthlyStats: [],
      spendingByCategory: [],
    });
    return;
  }

  const accounts = getCustomerAccounts(user.customerId) as any[];
  const accountIds = accounts.map((a) => a.accountId);
  let transactions: any[] = [];
  if (accountIds.length > 0) {
    const placeholders = accountIds.map(() => '?').join(',');
    transactions = db.prepare(`
      SELECT t.transaction_id as transactionId, t.sender_account_id as senderAccountId,
             t.receiver_account_id as receiverAccountId, sa.account_number as senderAccountNumber,
             ra.account_number as receiverAccountNumber, t.amount_cents as amountCents,
             t.currency, t.transaction_type as transactionType, t.description,
             t.reference_number as referenceNumber, t.transaction_status as transactionStatus,
             t.fraud_flagged as fraudFlagged, t.fraud_reason as fraudReason,
             t.transaction_date as transactionDate
      FROM transactions t
      LEFT JOIN accounts sa ON t.sender_account_id = sa.account_id
      LEFT JOIN accounts ra ON t.receiver_account_id = ra.account_id
      WHERE t.sender_account_id IN (${placeholders}) OR t.receiver_account_id IN (${placeholders})
      ORDER BY t.transaction_date DESC, t.transaction_id DESC
      LIMIT 15
    `).all(...accountIds, ...accountIds);
  }

  const loans = db.prepare(`
    SELECT loan_id as loanId, customer_id as customerId, account_id as accountId,
           loan_type as loanType, requested_amount_cents as requestedAmountCents,
           approved_amount_cents as approvedAmountCents, paid_amount_cents as paidAmountCents,
           interest_rate as interestRate, duration_months as durationMonths,
           monthly_payment_cents as monthlyPaymentCents, purpose, loan_status as loanStatus,
           application_date as applicationDate
    FROM loans WHERE customer_id = ? ORDER BY loan_id DESC
  `).all(user.customerId);

  const cards = db.prepare(`
    SELECT c.card_id as cardId, c.customer_id as customerId, c.account_id as accountId,
           a.account_number as accountNumber, c.card_holder_name as cardHolderName,
           c.masked_number as maskedNumber, c.last_four as lastFour,
           c.card_type as cardType, c.network, c.tier, c.expiry_date as expiryDate,
           c.credit_limit_cents as creditLimitCents, c.spent_this_month_cents as spentThisMonthCents,
           c.daily_limit_cents as dailyLimitCents, c.status,
           c.contactless_enabled as contactlessEnabled, c.international_enabled as internationalEnabled
    FROM cards c
    JOIN accounts a ON c.account_id = a.account_id
    WHERE c.customer_id = ?
  `).all(user.customerId);

  const unreadNotifications = (db.prepare(`SELECT COUNT(*) as c FROM notifications WHERE user_id = ? AND is_read = 0`).get(user.userId) as { c: number }).c;

  // Compute monthly income vs expense from customer transactions + baseline historical curve
  let totalIncomeCents = 0;
  let totalExpenseCents = 0;
  for (const tx of transactions) {
    const isIncoming = tx.receiverAccountId && accountIds.includes(tx.receiverAccountId) && (!tx.senderAccountId || !accountIds.includes(tx.senderAccountId));
    if (isIncoming) totalIncomeCents += tx.amountCents;
    else if (tx.senderAccountId && accountIds.includes(tx.senderAccountId)) totalExpenseCents += tx.amountCents;
  }

  const monthlyStats = [
    { month: 'Jul', income: 16400, expense: 6800 },
    { month: 'Aug', income: 18200, expense: 7450 },
    { month: 'Sep', income: 17900, expense: 6120 },
    { month: 'Oct', income: 21500, expense: 8900 },
    { month: 'Nov', income: 19800, expense: 7340 },
    { month: 'Dec', income: Math.round(totalIncomeCents / 100) || 23700, expense: Math.round(totalExpenseCents / 100) || 7338 },
  ];

  const spendingByCategory = [
    { category: 'International & Wires', amountCents: 340000 },
    { category: 'Hardware & Retail', amountCents: 129900 },
    { category: 'Utilities & Bills', amountCents: 48440 },
    { category: 'Travel & Wellness', amountCents: 213500 },
  ];

  res.json({
    accounts,
    transactions,
    loans,
    cards,
    unreadNotifications,
    monthlyStats,
    spendingByCategory,
  });
});

app.get('/api/accounts', requireAuth, (req: AuthedRequest, res) => {
  if (!req.authUser!.customerId) {
    res.json({ accounts: [] });
    return;
  }
  res.json({ accounts: getCustomerAccounts(req.authUser!.customerId) });
});

app.post('/api/accounts', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  if (!user.customerId) {
    res.status(400).json({ error: 'Only customer profiles can open retail accounts.' });
    return;
  }
  const { typeCode = 'SAVINGS', currency = 'USD', initialDeposit = '0' } = req.body || {};
  const allowedCurrencies = ['USD', 'EUR', 'GBP'];
  if (!allowedCurrencies.includes(currency)) {
    res.status(400).json({ error: 'Unsupported currency.' });
    return;
  }
  const typeRow = db.prepare(`SELECT account_type_id, type_name FROM account_types WHERE type_code = ?`).get(String(typeCode)) as any;
  if (!typeRow) {
    res.status(400).json({ error: 'Invalid account type.' });
    return;
  }

  let depositCents = 0;
  if (String(initialDeposit).trim() && Number(initialDeposit) > 0) {
    try {
      depositCents = parseAmountToCents(initialDeposit);
    } catch (e: any) {
      res.status(400).json({ error: e.message });
      return;
    }
  }

  const prefix = typeCode === 'SAVINGS' ? 'SAV' : typeCode === 'MULTI_FX' ? 'FXM' : 'CHK';
  const accountNumber = `SB-${prefix}-${Math.floor(100000 + Math.random() * 899999)}`;

  db.exec('BEGIN IMMEDIATE');
  try {
    const accountId = Number(
      db.prepare(`
        INSERT INTO accounts (customer_id, account_number, account_type_id, balance_cents, available_balance_cents, currency, status)
        VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE')
      `).run(user.customerId, accountNumber, typeRow.account_type_id, depositCents, depositCents, currency).lastInsertRowid,
    );

    if (depositCents > 0) {
      db.prepare(`
        INSERT INTO transactions (sender_account_id, receiver_account_id, amount_cents, currency, transaction_type, description, reference_number, transaction_status)
        VALUES (NULL, ?, ?, ?, 'DEPOSIT', 'Initial Account Opening Deposit', ?, 'COMPLETED')
      `).run(accountId, depositCents, currency, generateReferenceNumber('DEP'));
    }

    writeAuditLog(user.userId, user.fullName, user.role, 'ACCOUNT_OPENED', 'ACCOUNT', `Opened ${typeRow.type_name} (${accountNumber})`, getClientIp(req));
    db.exec('COMMIT');
    res.status(201).json({ accounts: getCustomerAccounts(user.customerId), accountNumber });
  } catch (err: any) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/accounts/:id/deposit', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const accountId = Number(req.params.id);
  const { amount, description = 'Vault Deposit' } = req.body || {};

  let amountCents: number;
  try {
    amountCents = parseAmountToCents(amount);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
    return;
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const acct = db.prepare(`SELECT * FROM accounts WHERE account_id = ?`).get(accountId) as any;
    if (!acct || (user.role === 'CUSTOMER' && acct.customer_id !== user.customerId)) {
      db.exec('ROLLBACK');
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    if (acct.status !== 'ACTIVE') {
      db.exec('ROLLBACK');
      res.status(400).json({ error: 'Account is not active.' });
      return;
    }

    db.prepare(`
      UPDATE accounts
      SET balance_cents = balance_cents + ?, available_balance_cents = available_balance_cents + ?
      WHERE account_id = ?
    `).run(amountCents, amountCents, accountId);

    const ref = generateReferenceNumber('DEP');
    db.prepare(`
      INSERT INTO transactions (sender_account_id, receiver_account_id, amount_cents, currency, transaction_type, description, reference_number, transaction_status)
      VALUES (NULL, ?, ?, ?, 'DEPOSIT', ?, ?, 'COMPLETED')
    `).run(accountId, amountCents, acct.currency, String(description).slice(0, 140), ref);

    createNotification(user.userId, 'Deposit Confirmed', `Credited ${acct.account_number} (${ref}).`, 'TRANSACTION');
    writeAuditLog(user.userId, user.fullName, user.role, 'ACCOUNT_DEPOSIT', 'TRANSACTION', `Deposited ${amountCents} cents into ${acct.account_number}`, getClientIp(req));
    db.exec('COMMIT');

    res.json({ referenceNumber: ref, accounts: getCustomerAccounts(acct.customer_id) });
  } catch (err: any) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/accounts/:id/withdraw', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const accountId = Number(req.params.id);
  const { amount, description = 'Branch / ATM Withdrawal' } = req.body || {};

  let amountCents: number;
  try {
    amountCents = parseAmountToCents(amount);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
    return;
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const acct = db.prepare(`SELECT * FROM accounts WHERE account_id = ?`).get(accountId) as any;
    if (!acct || (user.role === 'CUSTOMER' && acct.customer_id !== user.customerId)) {
      db.exec('ROLLBACK');
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    if (acct.status !== 'ACTIVE') {
      db.exec('ROLLBACK');
      res.status(400).json({ error: 'Account is frozen or closed.' });
      return;
    }
    if (acct.available_balance_cents < amountCents) {
      db.exec('ROLLBACK');
      res.status(400).json({ error: 'Insufficient available balance for withdrawal.' });
      return;
    }

    db.prepare(`
      UPDATE accounts
      SET balance_cents = balance_cents - ?, available_balance_cents = available_balance_cents - ?
      WHERE account_id = ?
    `).run(amountCents, amountCents, accountId);

    const ref = generateReferenceNumber('WDR');
    db.prepare(`
      INSERT INTO transactions (sender_account_id, receiver_account_id, amount_cents, currency, transaction_type, description, reference_number, transaction_status)
      VALUES (?, NULL, ?, ?, 'WITHDRAWAL', ?, ?, 'COMPLETED')
    `).run(accountId, amountCents, acct.currency, String(description).slice(0, 140), ref);

    writeAuditLog(user.userId, user.fullName, user.role, 'ACCOUNT_WITHDRAWAL', 'TRANSACTION', `Withdrew ${amountCents} cents from ${acct.account_number}`, getClientIp(req));
    db.exec('COMMIT');

    res.json({ referenceNumber: ref, accounts: getCustomerAccounts(acct.customer_id) });
  } catch (err: any) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

// Atomic Fund Transfer
app.post('/api/transfers', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const {
    senderAccountId,
    receiverAccountNumber,
    amount,
    description = 'Online Transfer',
    isInternational = false,
    swiftCode,
    idempotencyKey,
  } = req.body || {};

  let amountCents: number;
  try {
    amountCents = parseAmountToCents(amount);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
    return;
  }

  const cleanReceiver = String(receiverAccountNumber || '').trim().toUpperCase();
  if (!validateAccountNumber(cleanReceiver)) {
    res.status(400).json({ error: 'Enter a valid destination account number (e.g. SB-CHK-100881).' });
    return;
  }

  const cleanIdem = idempotencyKey ? String(idempotencyKey).trim() : null;
  if (cleanIdem) {
    const existing = db.prepare(`SELECT * FROM transactions WHERE idempotency_key = ?`).get(cleanIdem) as any;
    if (existing) {
      res.json({
        duplicatePrevented: true,
        receipt: {
          referenceNumber: existing.reference_number,
          status: existing.transaction_status,
          amountCents: existing.amount_cents,
          currency: existing.currency,
          receiverAccountNumber: cleanReceiver,
          transactionDate: existing.transaction_date,
        },
      });
      return;
    }
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const sender = db.prepare(`SELECT * FROM accounts WHERE account_id = ?`).get(Number(senderAccountId)) as any;
    if (!sender || (user.role === 'CUSTOMER' && sender.customer_id !== user.customerId)) {
      db.exec('ROLLBACK');
      res.status(404).json({ error: 'Sender account not found.' });
      return;
    }
    if (sender.status !== 'ACTIVE') {
      db.exec('ROLLBACK');
      res.status(400).json({ error: 'Sender account is frozen or inactive.' });
      return;
    }
    if (sender.account_number.toUpperCase() === cleanReceiver) {
      db.exec('ROLLBACK');
      res.status(400).json({ error: 'Sender and receiver accounts must be different.' });
      return;
    }

    const receiver = db.prepare(`SELECT * FROM accounts WHERE upper(account_number) = ?`).get(cleanReceiver) as any;
    if (!isInternational && !receiver) {
      db.exec('ROLLBACK');
      res.status(404).json({ error: 'Destination SmartBank account not found. Enable International Wire for external SWIFT accounts.' });
      return;
    }
    if (receiver && receiver.status !== 'ACTIVE') {
      db.exec('ROLLBACK');
      res.status(400).json({ error: 'Destination account is currently inactive.' });
      return;
    }

    if (sender.available_balance_cents < amountCents) {
      db.exec('ROLLBACK');
      res.status(400).json({ error: 'Insufficient available balance to complete transfer.' });
      return;
    }

    // Fraud & velocity check
    const recentRow = db.prepare(`
      SELECT COUNT(*) as cnt, COALESCE(AVG(amount_cents), 0) as avg_amt
      FROM transactions
      WHERE sender_account_id = ? AND transaction_date >= datetime('now', '-10 minutes')
    `).get(sender.account_id) as { cnt: number; avg_amt: number };

    const risk = assessTransactionRisk({
      amountCents,
      averageTxCents: recentRow.avg_amt,
      recentTxCountInWindow: recentRow.cnt,
      isInternational: Boolean(isInternational),
    });

    // Deduct from sender immediately (held in pending if flagged for review)
    db.prepare(`
      UPDATE accounts
      SET available_balance_cents = available_balance_cents - ?,
          balance_cents = balance_cents - ?
      WHERE account_id = ?
    `).run(amountCents, risk.flagged ? 0 : amountCents, sender.account_id);

    let creditedCents = amountCents;
    let fxRate = 1;
    if (receiver && !risk.flagged) {
      const fx = convertCurrencyCents(amountCents, sender.currency, receiver.currency);
      creditedCents = fx.convertedCents;
      fxRate = fx.rate;
      db.prepare(`
        UPDATE accounts
        SET balance_cents = balance_cents + ?, available_balance_cents = available_balance_cents + ?
        WHERE account_id = ?
      `).run(creditedCents, creditedCents, receiver.account_id);
    }

    const txType = isInternational ? 'INTERNATIONAL_TRANSFER' : 'TRANSFER';
    const ref = generateReferenceNumber(isInternational ? 'FXW' : 'TXN');
    const finalDesc = isInternational && swiftCode
      ? `${String(description).trim()} (SWIFT: ${String(swiftCode).toUpperCase()})`
      : String(description).trim() || 'Account Transfer';

    db.prepare(`
      INSERT INTO transactions (
        sender_account_id, receiver_account_id, amount_cents, currency,
        transaction_type, description, reference_number, idempotency_key,
        transaction_status, fraud_flagged, fraud_reason
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      sender.account_id,
      receiver ? receiver.account_id : null,
      amountCents,
      sender.currency,
      txType,
      finalDesc.slice(0, 180),
      ref,
      cleanIdem,
      risk.decision === 'APPROVED' ? 'COMPLETED' : 'PENDING_REVIEW',
      risk.flagged ? 1 : 0,
      risk.reasons.length ? risk.reasons.join('; ') : null,
    );

    if (risk.flagged) {
      createNotification(user.userId, 'Transfer Under Compliance Review', `Transfer ${ref} was held for security verification (${risk.reasons.join(', ')}).`, 'SECURITY');
      // Notify Admins
      const admins = db.prepare(`SELECT u.user_id FROM users u JOIN user_roles ur ON u.user_id = ur.user_id JOIN roles r ON ur.role_id = r.role_id WHERE r.role_name = 'ADMIN'`).all() as any[];
      for (const a of admins) {
        createNotification(a.user_id, 'Suspicious Transfer Flagged', `Ref ${ref} flagged (Risk Score ${risk.riskScore}/100).`, 'SECURITY');
      }
    } else {
      createNotification(user.userId, 'Transfer Completed', `Sent ${sender.currency} ${(amountCents / 100).toFixed(2)} to ${cleanReceiver} (${ref}).`, 'TRANSACTION');
      if (receiver) {
        const recUser = db.prepare(`SELECT c.user_id FROM customers c WHERE c.customer_id = ?`).get(receiver.customer_id) as { user_id: number } | undefined;
        if (recUser) {
          createNotification(recUser.user_id, 'Funds Received', `Received ${receiver.currency} ${(creditedCents / 100).toFixed(2)} from ${sender.account_number} (${ref}).`, 'TRANSACTION');
        }
      }
    }

    writeAuditLog(
      user.userId,
      user.fullName,
      user.role,
      risk.flagged ? 'TRANSFER_FLAGGED' : 'TRANSFER_EXECUTED',
      'TRANSACTION',
      `Ref ${ref}: ${sender.account_number} -> ${cleanReceiver} (${amountCents} cents)`,
      getClientIp(req),
    );

    db.exec('COMMIT');

    res.status(201).json({
      receipt: {
        referenceNumber: ref,
        senderAccountNumber: sender.account_number,
        receiverAccountNumber: cleanReceiver,
        amountCents,
        creditedCents,
        currency: sender.currency,
        receiverCurrency: receiver?.currency || sender.currency,
        fxRate,
        status: risk.flagged ? 'PENDING_REVIEW' : 'COMPLETED',
        fraudFlagged: risk.flagged,
        fraudReasons: risk.reasons,
        description: finalDesc,
        transactionDate: new Date().toISOString(),
      },
    });
  } catch (err: any) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message || 'Transfer failed and was rolled back.' });
  }
});

app.get('/api/transactions', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const search = String(req.query.q || '').trim().toLowerCase();
  const type = String(req.query.type || '').trim();
  const status = String(req.query.status || '').trim();

  let rows: any[] = [];
  if (user.role === 'CUSTOMER' && user.customerId) {
    rows = db.prepare(`
      SELECT t.transaction_id as transactionId, t.sender_account_id as senderAccountId,
             t.receiver_account_id as receiverAccountId, sa.account_number as senderAccountNumber,
             ra.account_number as receiverAccountNumber, t.amount_cents as amountCents,
             t.currency, t.transaction_type as transactionType, t.description,
             t.reference_number as referenceNumber, t.transaction_status as transactionStatus,
             t.fraud_flagged as fraudFlagged, t.fraud_reason as fraudReason,
             t.transaction_date as transactionDate
      FROM transactions t
      LEFT JOIN accounts sa ON t.sender_account_id = sa.account_id
      LEFT JOIN accounts ra ON t.receiver_account_id = ra.account_id
      WHERE (sa.customer_id = ? OR ra.customer_id = ?)
      ORDER BY t.transaction_date DESC, t.transaction_id DESC
      LIMIT 200
    `).all(user.customerId, user.customerId);
  } else {
    rows = db.prepare(`
      SELECT t.transaction_id as transactionId, t.sender_account_id as senderAccountId,
             t.receiver_account_id as receiverAccountId, sa.account_number as senderAccountNumber,
             ra.account_number as receiverAccountNumber, t.amount_cents as amountCents,
             t.currency, t.transaction_type as transactionType, t.description,
             t.reference_number as referenceNumber, t.transaction_status as transactionStatus,
             t.fraud_flagged as fraudFlagged, t.fraud_reason as fraudReason,
             t.transaction_date as transactionDate
      FROM transactions t
      LEFT JOIN accounts sa ON t.sender_account_id = sa.account_id
      LEFT JOIN accounts ra ON t.receiver_account_id = ra.account_id
      ORDER BY t.transaction_date DESC, t.transaction_id DESC
      LIMIT 300
    `).all();
  }

  const filtered = rows.filter((r) => {
    if (type && type !== 'ALL' && r.transactionType !== type) return false;
    if (status && status !== 'ALL' && r.transactionStatus !== status) return false;
    if (search) {
      const hay = `${r.description} ${r.referenceNumber} ${r.senderAccountNumber || ''} ${r.receiverAccountNumber || ''}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  res.json({ transactions: filtered });
});

// Beneficiaries CRUD
app.get('/api/beneficiaries', requireAuth, (req: AuthedRequest, res) => {
  if (!req.authUser!.customerId && req.authUser!.role === 'CUSTOMER') {
    res.json({ beneficiaries: [] });
    return;
  }
  const rows = req.authUser!.role === 'CUSTOMER'
    ? db.prepare(`SELECT beneficiary_id as beneficiaryId, customer_id as customerId, name, nickname, account_number as accountNumber, bank_name as bankName, swift_code as swiftCode, country, currency, created_at as createdAt FROM beneficiaries WHERE customer_id = ? ORDER BY beneficiary_id DESC`).all(req.authUser!.customerId)
    : db.prepare(`SELECT beneficiary_id as beneficiaryId, customer_id as customerId, name, nickname, account_number as accountNumber, bank_name as bankName, swift_code as swiftCode, country, currency, created_at as createdAt FROM beneficiaries ORDER BY beneficiary_id DESC`).all();
  res.json({ beneficiaries: rows });
});

app.post('/api/beneficiaries', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  if (!user.customerId) {
    res.status(400).json({ error: 'Customer profile required.' });
    return;
  }
  const { name, nickname, accountNumber, bankName, swiftCode = 'SMBKUS33', country = 'United States', currency = 'USD' } = req.body || {};
  if (!name || !validateAccountNumber(String(accountNumber || ''))) {
    res.status(400).json({ error: 'Beneficiary name and valid account number (e.g. SB-CHK-100881) are required.' });
    return;
  }
  db.prepare(`
    INSERT INTO beneficiaries (customer_id, name, nickname, account_number, bank_name, swift_code, country, currency)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(user.customerId, String(name).trim(), String(nickname || name).trim(), String(accountNumber).trim().toUpperCase(), String(bankName || '3D SmartBank').trim(), String(swiftCode).trim().toUpperCase(), String(country).trim(), String(currency).trim());

  writeAuditLog(user.userId, user.fullName, user.role, 'BENEFICIARY_ADDED', 'BENEFICIARY', `Added ${name} (${accountNumber})`, getClientIp(req));
  const rows = db.prepare(`SELECT beneficiary_id as beneficiaryId, customer_id as customerId, name, nickname, account_number as accountNumber, bank_name as bankName, swift_code as swiftCode, country, currency, created_at as createdAt FROM beneficiaries WHERE customer_id = ? ORDER BY beneficiary_id DESC`).all(user.customerId);
  res.status(201).json({ beneficiaries: rows });
});

app.put('/api/beneficiaries/:id', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const id = Number(req.params.id);
  const existing = db.prepare(`SELECT * FROM beneficiaries WHERE beneficiary_id = ?`).get(id) as any;
  if (!existing || (user.role === 'CUSTOMER' && existing.customer_id !== user.customerId)) {
    res.status(404).json({ error: 'Beneficiary not found.' });
    return;
  }
  const { name, nickname, accountNumber, bankName, swiftCode, country, currency } = req.body || {};
  db.prepare(`
    UPDATE beneficiaries
    SET name = ?, nickname = ?, account_number = ?, bank_name = ?, swift_code = ?, country = ?, currency = ?
    WHERE beneficiary_id = ?
  `).run(
    String(name || existing.name).trim(),
    String(nickname || existing.nickname).trim(),
    String(accountNumber || existing.account_number).trim().toUpperCase(),
    String(bankName || existing.bank_name).trim(),
    String(swiftCode || existing.swift_code).trim().toUpperCase(),
    String(country || existing.country).trim(),
    String(currency || existing.currency).trim(),
    id,
  );
  const rows = db.prepare(`SELECT beneficiary_id as beneficiaryId, customer_id as customerId, name, nickname, account_number as accountNumber, bank_name as bankName, swift_code as swiftCode, country, currency, created_at as createdAt FROM beneficiaries WHERE customer_id = ? ORDER BY beneficiary_id DESC`).all(existing.customer_id);
  res.json({ beneficiaries: rows });
});

app.delete('/api/beneficiaries/:id', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const id = Number(req.params.id);
  const existing = db.prepare(`SELECT * FROM beneficiaries WHERE beneficiary_id = ?`).get(id) as any;
  if (!existing || (user.role === 'CUSTOMER' && existing.customer_id !== user.customerId)) {
    res.status(404).json({ error: 'Beneficiary not found.' });
    return;
  }
  db.prepare(`DELETE FROM beneficiaries WHERE beneficiary_id = ?`).run(id);
  writeAuditLog(user.userId, user.fullName, user.role, 'BENEFICIARY_DELETED', 'BENEFICIARY', `Removed beneficiary ${existing.name}`, getClientIp(req));
  res.json({ success: true });
});

// Bill Payments
app.get('/api/bills', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const bills = user.customerId
    ? db.prepare(`
        SELECT b.bill_payment_id as billPaymentId, b.account_id as accountId, b.biller_name as billerName,
               b.category, b.consumer_number as consumerNumber, b.amount_cents as amountCents,
               b.reference_number as referenceNumber, b.status, b.paid_at as paidAt
        FROM bill_payments b
        JOIN accounts a ON b.account_id = a.account_id
        WHERE a.customer_id = ?
        ORDER BY b.bill_payment_id DESC
      `).all(user.customerId)
    : [];
  res.json({ bills });
});

app.post('/api/bills', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const { accountId, billerName, category = 'ELECTRICITY', consumerNumber, amount } = req.body || {};
  let amountCents: number;
  try {
    amountCents = parseAmountToCents(amount);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
    return;
  }
  if (!billerName || !consumerNumber) {
    res.status(400).json({ error: 'Biller name and consumer account number are required.' });
    return;
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const acct = db.prepare(`SELECT * FROM accounts WHERE account_id = ?`).get(Number(accountId)) as any;
    if (!acct || (user.role === 'CUSTOMER' && acct.customer_id !== user.customerId)) {
      db.exec('ROLLBACK');
      res.status(404).json({ error: 'Funding account not found.' });
      return;
    }
    if (acct.status !== 'ACTIVE' || acct.available_balance_cents < amountCents) {
      db.exec('ROLLBACK');
      res.status(400).json({ error: 'Insufficient balance or inactive account.' });
      return;
    }

    db.prepare(`
      UPDATE accounts
      SET balance_cents = balance_cents - ?, available_balance_cents = available_balance_cents - ?
      WHERE account_id = ?
    `).run(amountCents, amountCents, acct.account_id);

    const ref = generateReferenceNumber('BIL');
    db.prepare(`
      INSERT INTO bill_payments (account_id, biller_name, category, consumer_number, amount_cents, reference_number, status)
      VALUES (?, ?, ?, ?, ?, ?, 'PAID')
    `).run(acct.account_id, String(billerName).trim(), String(category), String(consumerNumber).trim(), amountCents, ref);

    db.prepare(`
      INSERT INTO transactions (sender_account_id, receiver_account_id, amount_cents, currency, transaction_type, description, reference_number, transaction_status)
      VALUES (?, NULL, ?, ?, 'BILL_PAYMENT', ?, ?, 'COMPLETED')
    `).run(acct.account_id, amountCents, acct.currency, `${String(billerName).trim()} (${String(consumerNumber).trim()})`, ref);

    createNotification(user.userId, 'Utility Bill Paid', `Paid ${String(billerName).trim()} (${ref}).`, 'TRANSACTION');
    writeAuditLog(user.userId, user.fullName, user.role, 'BILL_PAID', 'BILL_PAYMENT', `Paid ${billerName} ref ${ref}`, getClientIp(req));
    db.exec('COMMIT');
    res.status(201).json({ referenceNumber: ref });
  } catch (err: any) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

// Loans
app.get('/api/loans', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const loans = user.customerId
    ? db.prepare(`
        SELECT loan_id as loanId, customer_id as customerId, account_id as accountId,
               loan_type as loanType, requested_amount_cents as requestedAmountCents,
               approved_amount_cents as approvedAmountCents, paid_amount_cents as paidAmountCents,
               interest_rate as interestRate, duration_months as durationMonths,
               monthly_payment_cents as monthlyPaymentCents, purpose, loan_status as loanStatus,
               application_date as applicationDate
        FROM loans WHERE customer_id = ? ORDER BY loan_id DESC
      `).all(user.customerId)
    : [];
  res.json({ loans });
});

app.post('/api/loans', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  if (!user.customerId) {
    res.status(400).json({ error: 'Customer profile required.' });
    return;
  }
  const { accountId, loanType = 'PERSONAL', amount, durationMonths = 24, purpose } = req.body || {};
  let amountCents: number;
  try {
    amountCents = parseAmountToCents(amount);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
    return;
  }
  const months = Number(durationMonths);
  if (!Number.isInteger(months) || months < 6 || months > 360) {
    res.status(400).json({ error: 'Loan duration must be between 6 and 360 months.' });
    return;
  }
  const acct = db.prepare(`SELECT * FROM accounts WHERE account_id = ? AND customer_id = ?`).get(Number(accountId), user.customerId) as any;
  if (!acct) {
    res.status(404).json({ error: 'Disbursement account not found.' });
    return;
  }
  const rates: Record<string, number> = { PERSONAL: 8.5, AUTO: 5.4, MORTGAGE: 4.9, BUSINESS: 6.8 };
  const interestRate = rates[String(loanType)] ?? 7.5;
  const monthlyPaymentCents = calculateMonthlyPaymentCents(amountCents, interestRate, months);

  const loanId = Number(
    db.prepare(`
      INSERT INTO loans (customer_id, account_id, loan_type, requested_amount_cents, interest_rate, duration_months, monthly_payment_cents, purpose, loan_status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING')
    `).run(user.customerId, acct.account_id, String(loanType), amountCents, interestRate, months, monthlyPaymentCents, String(purpose || 'General Financing').trim()).lastInsertRowid,
  );

  createNotification(user.userId, 'Loan Application Submitted', `Application #${loanId} for ${(amountCents / 100).toFixed(2)} is pending credit review.`, 'LOAN');
  writeAuditLog(user.userId, user.fullName, user.role, 'LOAN_APPLIED', 'LOAN', `Loan #${loanId} requested ${amountCents} cents`, getClientIp(req));
  res.status(201).json({ loanId });
});

app.post('/api/loans/:id/repay', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const loanId = Number(req.params.id);
  const { accountId } = req.body || {};

  db.exec('BEGIN IMMEDIATE');
  try {
    const loan = db.prepare(`SELECT * FROM loans WHERE loan_id = ?`).get(loanId) as any;
    if (!loan || (user.role === 'CUSTOMER' && loan.customer_id !== user.customerId)) {
      db.exec('ROLLBACK');
      res.status(404).json({ error: 'Loan not found.' });
      return;
    }
    if (loan.loan_status !== 'APPROVED') {
      db.exec('ROLLBACK');
      res.status(400).json({ error: 'Only approved active loans can be repaid.' });
      return;
    }
    const remaining = Math.max(0, loan.approved_amount_cents - loan.paid_amount_cents);
    if (remaining <= 0) {
      db.exec('ROLLBACK');
      res.status(400).json({ error: 'Loan is already paid off.' });
      return;
    }
    const payCents = Math.min(remaining, loan.monthly_payment_cents);
    const acct = db.prepare(`SELECT * FROM accounts WHERE account_id = ? AND customer_id = ?`).get(Number(accountId || loan.account_id), loan.customer_id) as any;
    if (!acct || acct.available_balance_cents < payCents) {
      db.exec('ROLLBACK');
      res.status(400).json({ error: 'Insufficient funds in selected account for installment.' });
      return;
    }

    const interestPortion = Math.round(remaining * (loan.interest_rate / 100 / 12));
    const principalPortion = Math.max(0, payCents - interestPortion);
    const newPaid = loan.paid_amount_cents + payCents;
    const newStatus = newPaid >= loan.approved_amount_cents ? 'PAID_OFF' : 'APPROVED';

    db.prepare(`UPDATE accounts SET balance_cents = balance_cents - ?, available_balance_cents = available_balance_cents - ? WHERE account_id = ?`).run(payCents, payCents, acct.account_id);
    db.prepare(`UPDATE loans SET paid_amount_cents = ?, loan_status = ? WHERE loan_id = ?`).run(newPaid, newStatus, loanId);

    const ref = generateReferenceNumber('LNP');
    db.prepare(`INSERT INTO loan_payments (loan_id, account_id, amount_cents, principal_cents, interest_cents, reference_number) VALUES (?, ?, ?, ?, ?, ?)`).run(loanId, acct.account_id, payCents, principalPortion, interestPortion, ref);
    db.prepare(`INSERT INTO transactions (sender_account_id, receiver_account_id, amount_cents, currency, transaction_type, description, reference_number, transaction_status) VALUES (?, NULL, ?, ?, 'LOAN_REPAYMENT', ?, ?, 'COMPLETED')`).run(acct.account_id, payCents, acct.currency, `Loan #${loanId} Installment Payment`, ref);

    writeAuditLog(user.userId, user.fullName, user.role, 'LOAN_REPAID', 'LOAN', `Paid ${payCents} cents on Loan #${loanId}`, getClientIp(req));
    db.exec('COMMIT');
    res.json({ referenceNumber: ref, newStatus });
  } catch (err: any) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

// Cards
app.get('/api/cards', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const cards = user.role === 'CUSTOMER' && user.customerId
    ? db.prepare(`
        SELECT c.card_id as cardId, c.customer_id as customerId, c.account_id as accountId,
               a.account_number as accountNumber, c.card_holder_name as cardHolderName,
               c.masked_number as maskedNumber, c.last_four as lastFour,
               c.card_type as cardType, c.network, c.tier, c.expiry_date as expiryDate,
               c.credit_limit_cents as creditLimitCents, c.spent_this_month_cents as spentThisMonthCents,
               c.daily_limit_cents as dailyLimitCents, c.status,
               c.contactless_enabled as contactlessEnabled, c.international_enabled as internationalEnabled
        FROM cards c JOIN accounts a ON c.account_id = a.account_id
        WHERE c.customer_id = ?
        ORDER BY c.card_id ASC
      `).all(user.customerId)
    : db.prepare(`
        SELECT c.card_id as cardId, c.customer_id as customerId, c.account_id as accountId,
               a.account_number as accountNumber, c.card_holder_name as cardHolderName,
               c.masked_number as maskedNumber, c.last_four as lastFour,
               c.card_type as cardType, c.network, c.tier, c.expiry_date as expiryDate,
               c.credit_limit_cents as creditLimitCents, c.spent_this_month_cents as spentThisMonthCents,
               c.daily_limit_cents as dailyLimitCents, c.status,
               c.contactless_enabled as contactlessEnabled, c.international_enabled as internationalEnabled
        FROM cards c JOIN accounts a ON c.account_id = a.account_id
        ORDER BY c.card_id ASC
      `).all();
  res.json({ cards });
});

app.post('/api/cards', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  if (!user.customerId) {
    res.status(400).json({ error: 'Customer profile required.' });
    return;
  }
  const { accountId, cardType = 'DEBIT', network = 'VISA', tier = 'ROYAL_CYAN' } = req.body || {};
  const acct = db.prepare(`SELECT * FROM accounts WHERE account_id = ? AND customer_id = ?`).get(Number(accountId), user.customerId) as any;
  if (!acct) {
    res.status(404).json({ error: 'Linked account not found.' });
    return;
  }
  const lastFour = String(Math.floor(1000 + Math.random() * 9000));
  const prefix = network === 'MASTERCARD' ? '5412' : '4532';
  const masked = `${prefix} •••• •••• ${lastFour}`;
  const cvv = String(Math.floor(100 + Math.random() * 899));
  const creditLimit = cardType === 'CREDIT' ? 15000_00 : 0;

  db.prepare(`
    INSERT INTO cards (customer_id, account_id, card_holder_name, masked_number, last_four, card_type, network, tier, expiry_date, cvv_encrypted, credit_limit_cents, daily_limit_cents, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, '12/30', ?, ?, 500000, 'ACTIVE')
  `).run(user.customerId, acct.account_id, user.fullName.toUpperCase(), masked, lastFour, cardType, network, tier, encryptSensitive(cvv), creditLimit);

  writeAuditLog(user.userId, user.fullName, user.role, 'CARD_ISSUED', 'CARD', `Issued ${cardType} ending in ${lastFour}`, getClientIp(req));
  res.status(201).json({ success: true });
});

app.patch('/api/cards/:id', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const cardId = Number(req.params.id);
  const card = db.prepare(`SELECT * FROM cards WHERE card_id = ?`).get(cardId) as any;
  if (!card || (user.role === 'CUSTOMER' && card.customer_id !== user.customerId)) {
    res.status(404).json({ error: 'Card not found.' });
    return;
  }
  const { status, dailyLimitDollars, contactlessEnabled, internationalEnabled } = req.body || {};
  const nextStatus = status && ['ACTIVE', 'BLOCKED'].includes(status) ? status : card.status;
  const nextDaily = dailyLimitDollars !== undefined ? Math.max(100_00, Math.min(50000_00, Math.round(Number(dailyLimitDollars) * 100))) : card.daily_limit_cents;
  const nextContactless = contactlessEnabled !== undefined ? (contactlessEnabled ? 1 : 0) : card.contactless_enabled;
  const nextIntl = internationalEnabled !== undefined ? (internationalEnabled ? 1 : 0) : card.international_enabled;

  db.prepare(`
    UPDATE cards
    SET status = ?, daily_limit_cents = ?, contactless_enabled = ?, international_enabled = ?
    WHERE card_id = ?
  `).run(nextStatus, nextDaily, nextContactless, nextIntl, cardId);

  writeAuditLog(user.userId, user.fullName, user.role, 'CARD_UPDATED', 'CARD', `Card ****${card.last_four} status=${nextStatus}`, getClientIp(req));
  res.json({ success: true });
});

app.get('/api/cards/:id/cvv', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const cardId = Number(req.params.id);
  const card = db.prepare(`SELECT * FROM cards WHERE card_id = ?`).get(cardId) as any;
  if (!card || (user.role === 'CUSTOMER' && card.customer_id !== user.customerId)) {
    res.status(404).json({ error: 'Card not found.' });
    return;
  }
  writeAuditLog(user.userId, user.fullName, user.role, 'CARD_CVV_REVEALED', 'CARD', `Revealed encrypted CVV for ****${card.last_four}`, getClientIp(req));
  res.json({ cvv: decryptSensitive(card.cvv_encrypted) });
});

// Notifications
app.get('/api/notifications', requireAuth, (req: AuthedRequest, res) => {
  const rows = db.prepare(`
    SELECT notification_id as notificationId, user_id as userId, title, message, category,
           is_read as isRead, created_at as createdAt
    FROM notifications WHERE user_id = ?
    ORDER BY notification_id DESC
    LIMIT 60
  `).all(req.authUser!.userId);
  res.json({ notifications: rows });
});

app.post('/api/notifications/read-all', requireAuth, (req: AuthedRequest, res) => {
  db.prepare(`UPDATE notifications SET is_read = 1 WHERE user_id = ?`).run(req.authUser!.userId);
  res.json({ success: true });
});

app.patch('/api/notifications/:id/read', requireAuth, (req: AuthedRequest, res) => {
  db.prepare(`UPDATE notifications SET is_read = 1 WHERE notification_id = ? AND user_id = ?`).run(Number(req.params.id), req.authUser!.userId);
  res.json({ success: true });
});

// Profile & Security Settings
app.put('/api/profile', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const { fullName, phoneNumber, twoFactorEnabled } = req.body || {};
  db.prepare(`
    UPDATE users
    SET full_name = ?, phone_number = ?, two_factor_enabled = ?, updated_at = datetime('now')
    WHERE user_id = ?
  `).run(
    String(fullName || user.fullName).trim(),
    String(phoneNumber || user.phoneNumber).trim(),
    twoFactorEnabled === undefined ? (user.twoFactorEnabled ? 1 : 0) : (twoFactorEnabled ? 1 : 0),
    user.userId,
  );
  writeAuditLog(user.userId, user.fullName, user.role, 'PROFILE_UPDATED', 'USER', 'Updated profile or 2FA setting', getClientIp(req));
  const updated = getUserWithRoleById(user.userId);
  res.json({ user: formatUserPayload(updated) });
});

app.post('/api/profile/change-password', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const { currentPassword, newPassword } = req.body || {};
  const record = db.prepare(`SELECT password_hash FROM users WHERE user_id = ?`).get(user.userId) as { password_hash: string | null };
  if (record?.password_hash && !verifyPassword(String(currentPassword || ''), record.password_hash)) {
    res.status(401).json({ error: 'Current password is incorrect.' });
    return;
  }
  const check = validatePasswordStrength(String(newPassword || ''));
  if (!check.valid) {
    res.status(400).json({ error: check.message });
    return;
  }
  db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE user_id = ?`).run(hashPassword(String(newPassword)), user.userId);
  writeAuditLog(user.userId, user.fullName, user.role, 'PASSWORD_CHANGED', 'SECURITY', 'Password updated securely via scrypt', getClientIp(req));
  res.json({ success: true });
});

// Support Tickets
app.get('/api/support', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const tickets = user.role === 'CUSTOMER'
    ? db.prepare(`
        SELECT t.ticket_id as ticketId, t.user_id as userId, u.full_name as userName, t.subject,
               t.category, t.priority, t.message, t.status, t.staff_response as staffResponse,
               t.created_at as createdAt, t.updated_at as updatedAt
        FROM support_tickets t JOIN users u ON t.user_id = u.user_id
        WHERE t.user_id = ? ORDER BY t.ticket_id DESC
      `).all(user.userId)
    : db.prepare(`
        SELECT t.ticket_id as ticketId, t.user_id as userId, u.full_name as userName, t.subject,
               t.category, t.priority, t.message, t.status, t.staff_response as staffResponse,
               t.created_at as createdAt, t.updated_at as updatedAt
        FROM support_tickets t JOIN users u ON t.user_id = u.user_id
        ORDER BY t.ticket_id DESC
      `).all();
  res.json({ tickets });
});

app.post('/api/support', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const { subject, category = 'General', priority = 'MEDIUM', message } = req.body || {};
  if (!subject || !message) {
    res.status(400).json({ error: 'Subject and message are required.' });
    return;
  }
  db.prepare(`
    INSERT INTO support_tickets (user_id, subject, category, priority, message, status)
    VALUES (?, ?, ?, ?, ?, 'OPEN')
  `).run(user.userId, String(subject).trim(), String(category), String(priority), String(message).trim());
  writeAuditLog(user.userId, user.fullName, user.role, 'SUPPORT_TICKET_CREATED', 'SUPPORT', `Created ticket: ${subject}`, getClientIp(req));
  res.status(201).json({ success: true });
});

app.patch('/api/support/:id', requireAuth, requireRole('EMPLOYEE', 'ADMIN'), (req: AuthedRequest, res) => {
  const { status = 'RESOLVED', staffResponse } = req.body || {};
  const id = Number(req.params.id);
  db.prepare(`
    UPDATE support_tickets
    SET status = ?, staff_response = ?, updated_at = datetime('now')
    WHERE ticket_id = ?
  `).run(String(status), String(staffResponse || '').trim(), id);
  writeAuditLog(req.authUser!.userId, req.authUser!.fullName, req.authUser!.role, 'SUPPORT_TICKET_UPDATED', 'SUPPORT', `Updated ticket #${id} -> ${status}`, getClientIp(req));
  res.json({ success: true });
});

// ---------- EMPLOYEE & ADMIN ROUTES ----------

app.get('/api/admin/overview', requireAuth, requireRole('EMPLOYEE', 'ADMIN'), (_req, res) => {
  const totalLiquidity = (db.prepare(`SELECT COALESCE(SUM(balance_cents), 0) as s FROM accounts WHERE status = 'ACTIVE'`).get() as { s: number }).s;
  const totalCustomers = (db.prepare(`SELECT COUNT(*) as c FROM customers`).get() as { c: number }).c;
  const totalAccounts = (db.prepare(`SELECT COUNT(*) as c FROM accounts`).get() as { c: number }).c;
  const pendingLoans = (db.prepare(`SELECT COUNT(*) as c FROM loans WHERE loan_status IN ('PENDING', 'UNDER_REVIEW')`).get() as { c: number }).c;
  const flaggedTx = (db.prepare(`SELECT COUNT(*) as c FROM transactions WHERE fraud_flagged = 1 AND transaction_status = 'PENDING_REVIEW'`).get() as { c: number }).c;
  const failedLogins24h = (db.prepare(`SELECT COUNT(*) as c FROM login_attempts WHERE success = 0`).get() as { c: number }).c;
  const openTickets = (db.prepare(`SELECT COUNT(*) as c FROM support_tickets WHERE status != 'RESOLVED'`).get() as { c: number }).c;
  const txVolume = (db.prepare(`SELECT COALESCE(SUM(amount_cents), 0) as s FROM transactions WHERE transaction_status = 'COMPLETED'`).get() as { s: number }).s;

  res.json({
    totalLiquidityCents: totalLiquidity,
    totalCustomers,
    totalAccounts,
    pendingLoans,
    flaggedTransactions: flaggedTx,
    failedLogins: failedLogins24h,
    openTickets,
    transactionVolumeCents: txVolume,
  });
});

app.get('/api/admin/users', requireAuth, requireRole('EMPLOYEE', 'ADMIN'), (_req, res) => {
  const users = db.prepare(`
    SELECT u.user_id as userId, u.username, u.email, u.full_name as fullName,
           u.phone_number as phoneNumber, u.status, u.two_factor_enabled as twoFactorEnabled,
           u.failed_attempts as failedAttempts, u.locked_until as lockedUntil,
           r.role_name as role, c.customer_id as customerId, c.kyc_verified as kycVerified
    FROM users u
    JOIN user_roles ur ON u.user_id = ur.user_id
    JOIN roles r ON ur.role_id = r.role_id
    LEFT JOIN customers c ON u.user_id = c.user_id
    ORDER BY u.user_id ASC
  `).all();

  const accounts = db.prepare(`
    SELECT a.account_id as accountId, a.customer_id as customerId, u.full_name as ownerName,
           u.email as ownerEmail, a.account_number as accountNumber, at.type_name as accountType,
           a.balance_cents as balanceCents, a.available_balance_cents as availableBalanceCents,
           a.currency, a.status, a.opened_at as openedAt
    FROM accounts a
    JOIN customers c ON a.customer_id = c.customer_id
    JOIN users u ON c.user_id = u.user_id
    JOIN account_types at ON a.account_type_id = at.account_type_id
    ORDER BY a.account_id ASC
  `).all();

  res.json({ users, accounts });
});

app.patch('/api/admin/users/:id/status', requireAuth, requireRole('EMPLOYEE', 'ADMIN'), (req: AuthedRequest, res) => {
  const targetId = Number(req.params.id);
  const { status, unlock, kycVerified } = req.body || {};

  if (status && req.authUser!.role !== 'ADMIN') {
    res.status(403).json({ error: 'Only Administrators can change account activation status.' });
    return;
  }

  if (status && ['ACTIVE', 'SUSPENDED', 'DEACTIVATED'].includes(status)) {
    db.prepare(`UPDATE users SET status = ?, updated_at = datetime('now') WHERE user_id = ?`).run(status, targetId);
  }
  if (unlock) {
    db.prepare(`UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE user_id = ?`).run(targetId);
  }
  if (kycVerified !== undefined) {
    db.prepare(`UPDATE customers SET kyc_verified = ? WHERE user_id = ?`).run(kycVerified ? 1 : 0, targetId);
  }

  writeAuditLog(req.authUser!.userId, req.authUser!.fullName, req.authUser!.role, 'USER_ADMIN_UPDATED', 'USER', `Updated user #${targetId}`, getClientIp(req));
  res.json({ success: true });
});

app.patch('/api/admin/accounts/:id/status', requireAuth, requireRole('ADMIN'), (req: AuthedRequest, res) => {
  const acctId = Number(req.params.id);
  const { status } = req.body || {};
  if (!['ACTIVE', 'FROZEN', 'CLOSED'].includes(status)) {
    res.status(400).json({ error: 'Invalid status.' });
    return;
  }
  db.prepare(`UPDATE accounts SET status = ? WHERE account_id = ?`).run(status, acctId);
  writeAuditLog(req.authUser!.userId, req.authUser!.fullName, req.authUser!.role, 'ACCOUNT_STATUS_CHANGED', 'ACCOUNT', `Account #${acctId} -> ${status}`, getClientIp(req));
  res.json({ success: true });
});

app.get('/api/admin/loans', requireAuth, requireRole('EMPLOYEE', 'ADMIN'), (_req, res) => {
  const loans = db.prepare(`
    SELECT l.loan_id as loanId, l.customer_id as customerId, u.full_name as customerName,
           l.account_id as accountId, l.loan_type as loanType, l.requested_amount_cents as requestedAmountCents,
           l.approved_amount_cents as approvedAmountCents, l.paid_amount_cents as paidAmountCents,
           l.interest_rate as interestRate, l.duration_months as durationMonths,
           l.monthly_payment_cents as monthlyPaymentCents, l.purpose, l.loan_status as loanStatus,
           l.application_date as applicationDate
    FROM loans l
    JOIN customers c ON l.customer_id = c.customer_id
    JOIN users u ON c.user_id = u.user_id
    ORDER BY l.loan_id DESC
  `).all();
  res.json({ loans });
});

app.post('/api/admin/loans/:id/decision', requireAuth, requireRole('EMPLOYEE', 'ADMIN'), (req: AuthedRequest, res) => {
  const loanId = Number(req.params.id);
  const { decision } = req.body || {};
  if (!['APPROVED', 'REJECTED'].includes(decision)) {
    res.status(400).json({ error: 'Decision must be APPROVED or REJECTED.' });
    return;
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const loan = db.prepare(`SELECT * FROM loans WHERE loan_id = ?`).get(loanId) as any;
    if (!loan || !['PENDING', 'UNDER_REVIEW'].includes(loan.loan_status)) {
      db.exec('ROLLBACK');
      res.status(400).json({ error: 'Loan is not pending review.' });
      return;
    }

    if (decision === 'APPROVED') {
      db.prepare(`UPDATE loans SET loan_status = 'APPROVED', approved_amount_cents = requested_amount_cents WHERE loan_id = ?`).run(loanId);
      db.prepare(`UPDATE accounts SET balance_cents = balance_cents + ?, available_balance_cents = available_balance_cents + ? WHERE account_id = ?`).run(loan.requested_amount_cents, loan.requested_amount_cents, loan.account_id);
      db.prepare(`
        INSERT INTO transactions (sender_account_id, receiver_account_id, amount_cents, currency, transaction_type, description, reference_number, transaction_status)
        VALUES (NULL, ?, ?, 'USD', 'LOAN_DISBURSEMENT', ?, ?, 'COMPLETED')
      `).run(loan.account_id, loan.requested_amount_cents, `Loan #${loanId} (${loan.loan_type}) Disbursement`, generateReferenceNumber('LND'));
    } else {
      db.prepare(`UPDATE loans SET loan_status = 'REJECTED' WHERE loan_id = ?`).run(loanId);
    }

    const cust = db.prepare(`SELECT user_id FROM customers WHERE customer_id = ?`).get(loan.customer_id) as { user_id: number };
    createNotification(cust.user_id, `Loan Application ${decision}`, `Your ${loan.loan_type} loan #${loanId} has been ${decision.toLowerCase()}.`, 'LOAN');
    writeAuditLog(req.authUser!.userId, req.authUser!.fullName, req.authUser!.role, `LOAN_${decision}`, 'LOAN', `Loan #${loanId} ${decision}`, getClientIp(req));
    db.exec('COMMIT');
    res.json({ success: true });
  } catch (err: any) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/transactions/flagged', requireAuth, requireRole('EMPLOYEE', 'ADMIN'), (_req, res) => {
  const rows = db.prepare(`
    SELECT t.transaction_id as transactionId, sa.account_number as senderAccountNumber,
           ra.account_number as receiverAccountNumber, t.amount_cents as amountCents,
           t.currency, t.transaction_type as transactionType, t.description,
           t.reference_number as referenceNumber, t.transaction_status as transactionStatus,
           t.fraud_flagged as fraudFlagged, t.fraud_reason as fraudReason,
           t.transaction_date as transactionDate
    FROM transactions t
    LEFT JOIN accounts sa ON t.sender_account_id = sa.account_id
    LEFT JOIN accounts ra ON t.receiver_account_id = ra.account_id
    WHERE t.fraud_flagged = 1
    ORDER BY t.transaction_id DESC
  `).all();
  res.json({ transactions: rows });
});

app.post('/api/admin/transactions/:id/decision', requireAuth, requireRole('EMPLOYEE', 'ADMIN'), (req: AuthedRequest, res) => {
  const txId = Number(req.params.id);
  const { decision } = req.body || {};
  if (!['APPROVE', 'REJECT'].includes(decision)) {
    res.status(400).json({ error: 'Invalid decision.' });
    return;
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const tx = db.prepare(`SELECT * FROM transactions WHERE transaction_id = ?`).get(txId) as any;
    if (!tx || tx.transaction_status !== 'PENDING_REVIEW') {
      db.exec('ROLLBACK');
      res.status(400).json({ error: 'Transaction is not pending compliance review.' });
      return;
    }

    if (decision === 'APPROVE') {
      db.prepare(`UPDATE transactions SET transaction_status = 'COMPLETED' WHERE transaction_id = ?`).run(txId);
      if (tx.sender_account_id) {
        db.prepare(`UPDATE accounts SET balance_cents = balance_cents - ? WHERE account_id = ?`).run(tx.amount_cents, tx.sender_account_id);
      }
      if (tx.receiver_account_id) {
        db.prepare(`UPDATE accounts SET balance_cents = balance_cents + ?, available_balance_cents = available_balance_cents + ? WHERE account_id = ?`).run(tx.amount_cents, tx.amount_cents, tx.receiver_account_id);
      }
    } else {
      db.prepare(`UPDATE transactions SET transaction_status = 'REJECTED' WHERE transaction_id = ?`).run(txId);
      if (tx.sender_account_id) {
        // Release held available balance back to sender
        db.prepare(`UPDATE accounts SET available_balance_cents = available_balance_cents + ? WHERE account_id = ?`).run(tx.amount_cents, tx.sender_account_id);
      }
    }

    writeAuditLog(req.authUser!.userId, req.authUser!.fullName, req.authUser!.role, `FLAGGED_TX_${decision}`, 'TRANSACTION', `Ref ${tx.reference_number} ${decision}`, getClientIp(req));
    db.exec('COMMIT');
    res.json({ success: true });
  } catch (err: any) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/reports/:type', requireAuth, requireRole('EMPLOYEE', 'ADMIN'), (req: AuthedRequest, res) => {
  const reportType = String(req.params.type);
  let rows: any[] = [];

  if (reportType === 'daily-transactions') {
    rows = db.prepare(`
      SELECT date(transaction_date) as day, COUNT(*) as transactionCount,
             SUM(amount_cents) as totalAmountCents, currency
      FROM transactions
      GROUP BY date(transaction_date), currency
      ORDER BY day DESC
    `).all();
  } else if (reportType === 'monthly-income') {
    rows = db.prepare(`
      SELECT strftime('%Y-%m', transaction_date) as month, transaction_type as source,
             COUNT(*) as count, SUM(amount_cents) as totalAmountCents
      FROM transactions
      WHERE transaction_type IN ('DEPOSIT', 'LOAN_DISBURSEMENT') AND transaction_status = 'COMPLETED'
      GROUP BY month, transaction_type
      ORDER BY month DESC
    `).all();
  } else if (reportType === 'monthly-expense') {
    rows = db.prepare(`
      SELECT strftime('%Y-%m', transaction_date) as month, transaction_type as category,
             COUNT(*) as count, SUM(amount_cents) as totalAmountCents
      FROM transactions
      WHERE transaction_type IN ('WITHDRAWAL', 'BILL_PAYMENT', 'CARD_PURCHASE', 'INTERNATIONAL_TRANSFER', 'TRANSFER') AND transaction_status = 'COMPLETED'
      GROUP BY month, transaction_type
      ORDER BY month DESC
    `).all();
  } else if (reportType === 'customer-accounts') {
    rows = db.prepare(`
      SELECT u.full_name as customerName, u.email, a.account_number as accountNumber,
             at.type_name as accountType, a.balance_cents as balanceCents,
             a.currency, a.status, a.opened_at as openedAt
      FROM accounts a
      JOIN customers c ON a.customer_id = c.customer_id
      JOIN users u ON c.user_id = u.user_id
      JOIN account_types at ON a.account_type_id = at.account_type_id
      ORDER BY a.balance_cents DESC
    `).all();
  } else if (reportType === 'loans') {
    rows = db.prepare(`
      SELECT l.loan_id as loanId, u.full_name as customerName, l.loan_type as loanType,
             l.requested_amount_cents as requestedAmountCents, l.approved_amount_cents as approvedAmountCents,
             l.paid_amount_cents as paidAmountCents, l.interest_rate as interestRate,
             l.loan_status as status, l.application_date as applicationDate
      FROM loans l
      JOIN customers c ON l.customer_id = c.customer_id
      JOIN users u ON c.user_id = u.user_id
      ORDER BY l.loan_id DESC
    `).all();
  } else if (reportType === 'suspicious-transactions') {
    rows = db.prepare(`
      SELECT t.reference_number as referenceNumber, sa.account_number as senderAccount,
             ra.account_number as receiverAccount, t.amount_cents as amountCents,
             t.currency, t.transaction_status as status, t.fraud_reason as reason,
             t.transaction_date as transactionDate
      FROM transactions t
      LEFT JOIN accounts sa ON t.sender_account_id = sa.account_id
      LEFT JOIN accounts ra ON t.receiver_account_id = ra.account_id
      WHERE t.fraud_flagged = 1
      ORDER BY t.transaction_id DESC
    `).all();
  } else if (reportType === 'failed-logins') {
    rows = db.prepare(`
      SELECT attempt_id as attemptId, identifier, ip_address as ipAddress,
             reason, attempted_at as attemptedAt
      FROM login_attempts
      WHERE success = 0
      ORDER BY attempt_id DESC
      LIMIT 100
    `).all();
  } else {
    res.status(400).json({ error: 'Unknown report type.' });
    return;
  }

  res.json({ reportType, rows });
});

app.get('/api/admin/audit-logs', requireAuth, requireRole('ADMIN'), (_req, res) => {
  const logs = db.prepare(`
    SELECT audit_id as auditId, user_id as userId, actor_name as actorName,
           actor_role as actorRole, action, resource, details, ip_address as ipAddress,
           created_at as createdAt
    FROM audit_logs
    ORDER BY audit_id DESC
    LIMIT 200
  `).all();
  res.json({ logs });
});

app.get('/api/admin/settings', requireAuth, requireRole('ADMIN'), (_req, res) => {
  const settings = db.prepare(`SELECT setting_key as key, setting_value as value, description, updated_at as updatedAt FROM system_settings`).all();
  res.json({ settings });
});

app.put('/api/admin/settings', requireAuth, requireRole('ADMIN'), (req: AuthedRequest, res) => {
  const { key, value } = req.body || {};
  if (!key || value === undefined) {
    res.status(400).json({ error: 'Setting key and value are required.' });
    return;
  }
  db.prepare(`UPDATE system_settings SET setting_value = ?, updated_at = datetime('now') WHERE setting_key = ?`).run(String(value).trim(), String(key).trim());
  writeAuditLog(req.authUser!.userId, req.authUser!.fullName, req.authUser!.role, 'SETTING_UPDATED', 'SYSTEM_SETTINGS', `${key} = ${value}`, getClientIp(req));
  res.json({ success: true });
});

app.get('/api/architecture-blueprint', requireAuth, (_req, res) => {
  const blueprintFiles = [
    { path: 'java-smartbank/sql/schema.sql', language: 'SQL (21-Table DDL)' },
    { path: 'java-smartbank/sql/seed.sql', language: 'SQL (Seed Data)' },
    { path: 'java-smartbank/pom.xml', language: 'Maven (Java 21 + JavaFX 3D)' },
    { path: 'java-smartbank/src/main/java/com/smartbank/ui3d/SmartBank3DApp.java', language: 'JavaFX 3D GUI' },
    { path: 'java-smartbank/src/main/java/com/smartbank/service/TransferService.java', language: 'Java JDBC ACID Service' },
    { path: 'java-smartbank/src/main/java/com/smartbank/util/DatabaseConnection.java', language: 'Java JDBC Utility' },
    { path: 'java-smartbank/src/main/java/com/smartbank/util/SecurityUtils.java', language: 'Java BCrypt & Validation' },
    { path: 'java-smartbank/src/main/java/com/smartbank/model/BankingModels.java', language: 'Java 21 Domain Models' },
    { path: 'java-smartbank/src/test/java/com/smartbank/TransferServiceTest.java', language: 'JUnit 5 Tests' },
    { path: 'README.md', language: 'Documentation & Backup Guide' },
  ];

  const files = blueprintFiles.map((item) => {
    const abs = path.resolve(process.cwd(), item.path);
    const content = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
    return {
      path: item.path,
      language: item.language,
      preview: content,
    };
  });
  res.json({ files });
});

// Start Vite in dev or serve static dist in production
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.SMARTBANK_PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`3D SmartBank server running on http://0.0.0.0:${port}`);
  });
}

startServer();
