import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { encryptSensitive, generateReferenceNumber } from './security';

const dbPath = path.resolve(
  process.cwd(),
  process.env.SMARTBANK_DB_PATH || './data/smartbank.db',
);

fs.mkdirSync(path.dirname(dbPath), { recursive: true });

export const db = new DatabaseSync(dbPath);
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

export function initDatabaseSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS roles (
      role_id INTEGER PRIMARY KEY AUTOINCREMENT,
      role_name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      user_id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT,
      full_name TEXT NOT NULL,
      phone_number TEXT NOT NULL,
      two_factor_enabled INTEGER NOT NULL DEFAULT 1,
      failed_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS user_roles (
      user_id INTEGER NOT NULL,
      role_id INTEGER NOT NULL,
      assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, role_id),
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
      FOREIGN KEY (role_id) REFERENCES roles(role_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS customers (
      customer_id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      national_id_encrypted TEXT NOT NULL,
      address TEXT NOT NULL,
      date_of_birth TEXT NOT NULL,
      kyc_verified INTEGER NOT NULL DEFAULT 1,
      risk_tier TEXT NOT NULL DEFAULT 'LOW',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS employees (
      employee_id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      employee_code TEXT NOT NULL UNIQUE,
      department TEXT NOT NULL,
      branch_code TEXT NOT NULL,
      approval_limit_cents INTEGER NOT NULL DEFAULT 5000000,
      hired_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS account_types (
      account_type_id INTEGER PRIMARY KEY AUTOINCREMENT,
      type_code TEXT NOT NULL UNIQUE,
      type_name TEXT NOT NULL,
      interest_rate REAL NOT NULL DEFAULT 0.0,
      minimum_balance_cents INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS accounts (
      account_id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL,
      account_number TEXT NOT NULL UNIQUE,
      account_type_id INTEGER NOT NULL,
      balance_cents INTEGER NOT NULL DEFAULT 0,
      available_balance_cents INTEGER NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'USD',
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      opened_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (customer_id) REFERENCES customers(customer_id) ON DELETE CASCADE,
      FOREIGN KEY (account_type_id) REFERENCES account_types(account_type_id)
    );

    CREATE TABLE IF NOT EXISTS transaction_types (
      transaction_type_id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS transactions (
      transaction_id INTEGER PRIMARY KEY AUTOINCREMENT,
      sender_account_id INTEGER,
      receiver_account_id INTEGER,
      amount_cents INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'USD',
      transaction_type TEXT NOT NULL,
      description TEXT NOT NULL,
      reference_number TEXT NOT NULL UNIQUE,
      idempotency_key TEXT UNIQUE,
      transaction_status TEXT NOT NULL DEFAULT 'COMPLETED',
      fraud_flagged INTEGER NOT NULL DEFAULT 0,
      fraud_reason TEXT,
      transaction_date TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (sender_account_id) REFERENCES accounts(account_id),
      FOREIGN KEY (receiver_account_id) REFERENCES accounts(account_id)
    );

    CREATE TABLE IF NOT EXISTS beneficiaries (
      beneficiary_id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      nickname TEXT NOT NULL,
      account_number TEXT NOT NULL,
      bank_name TEXT NOT NULL,
      swift_code TEXT NOT NULL DEFAULT 'SMBKUS33',
      country TEXT NOT NULL DEFAULT 'United States',
      currency TEXT NOT NULL DEFAULT 'USD',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (customer_id) REFERENCES customers(customer_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS cards (
      card_id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL,
      account_id INTEGER NOT NULL,
      card_holder_name TEXT NOT NULL,
      masked_number TEXT NOT NULL,
      last_four TEXT NOT NULL,
      card_type TEXT NOT NULL,
      network TEXT NOT NULL,
      tier TEXT NOT NULL DEFAULT 'PLATINUM_NAVY',
      expiry_date TEXT NOT NULL,
      cvv_encrypted TEXT NOT NULL,
      credit_limit_cents INTEGER NOT NULL DEFAULT 0,
      spent_this_month_cents INTEGER NOT NULL DEFAULT 0,
      daily_limit_cents INTEGER NOT NULL DEFAULT 500000,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      contactless_enabled INTEGER NOT NULL DEFAULT 1,
      international_enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (customer_id) REFERENCES customers(customer_id) ON DELETE CASCADE,
      FOREIGN KEY (account_id) REFERENCES accounts(account_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS card_transactions (
      card_tx_id INTEGER PRIMARY KEY AUTOINCREMENT,
      card_id INTEGER NOT NULL,
      merchant_name TEXT NOT NULL,
      category TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'USD',
      status TEXT NOT NULL DEFAULT 'SETTLED',
      tx_date TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (card_id) REFERENCES cards(card_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS loans (
      loan_id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL,
      account_id INTEGER NOT NULL,
      loan_type TEXT NOT NULL,
      requested_amount_cents INTEGER NOT NULL,
      approved_amount_cents INTEGER NOT NULL DEFAULT 0,
      paid_amount_cents INTEGER NOT NULL DEFAULT 0,
      interest_rate REAL NOT NULL,
      duration_months INTEGER NOT NULL,
      monthly_payment_cents INTEGER NOT NULL,
      purpose TEXT NOT NULL,
      loan_status TEXT NOT NULL DEFAULT 'PENDING',
      application_date TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (customer_id) REFERENCES customers(customer_id) ON DELETE CASCADE,
      FOREIGN KEY (account_id) REFERENCES accounts(account_id)
    );

    CREATE TABLE IF NOT EXISTS loan_payments (
      loan_payment_id INTEGER PRIMARY KEY AUTOINCREMENT,
      loan_id INTEGER NOT NULL,
      account_id INTEGER NOT NULL,
      amount_cents INTEGER NOT NULL,
      principal_cents INTEGER NOT NULL,
      interest_cents INTEGER NOT NULL,
      reference_number TEXT NOT NULL UNIQUE,
      payment_date TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (loan_id) REFERENCES loans(loan_id) ON DELETE CASCADE,
      FOREIGN KEY (account_id) REFERENCES accounts(account_id)
    );

    CREATE TABLE IF NOT EXISTS bill_payments (
      bill_payment_id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      biller_name TEXT NOT NULL,
      category TEXT NOT NULL,
      consumer_number TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      reference_number TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'PAID',
      paid_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (account_id) REFERENCES accounts(account_id)
    );

    CREATE TABLE IF NOT EXISTS notifications (
      notification_id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      category TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS support_tickets (
      ticket_id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      subject TEXT NOT NULL,
      category TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'MEDIUM',
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'OPEN',
      staff_response TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      audit_id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      resource TEXT NOT NULL,
      details TEXT NOT NULL,
      ip_address TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS login_attempts (
      attempt_id INTEGER PRIMARY KEY AUTOINCREMENT,
      identifier TEXT NOT NULL,
      success INTEGER NOT NULL,
      ip_address TEXT NOT NULL,
      reason TEXT NOT NULL,
      attempted_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS otp_verifications (
      otp_id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      challenge_token TEXT NOT NULL UNIQUE,
      otp_hash TEXT NOT NULL,
      purpose TEXT NOT NULL DEFAULT 'LOGIN_2FA',
      expires_at TEXT NOT NULL,
      consumed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      setting_key TEXT PRIMARY KEY,
      setting_value TEXT NOT NULL,
      description TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      session_id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      last_active_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL,
      revoked INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_accounts_customer ON accounts(customer_id);
    CREATE INDEX IF NOT EXISTS idx_tx_sender ON transactions(sender_account_id);
    CREATE INDEX IF NOT EXISTS idx_tx_receiver ON transactions(receiver_account_id);
    CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions(transaction_date);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, is_read);
  `);
}

export function seedDatabaseIfEmpty(): void {
  const existingUsers = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
  if (existingUsers.cnt > 0) return;

  db.exec('BEGIN IMMEDIATE');
  try {
    // Roles
    db.prepare(`INSERT INTO roles (role_name, description) VALUES (?, ?)`).run('CUSTOMER', 'Retail & Premier Banking Customer');
    db.prepare(`INSERT INTO roles (role_name, description) VALUES (?, ?)`).run('EMPLOYEE', 'Bank Operations & Loan Officer');
    db.prepare(`INSERT INTO roles (role_name, description) VALUES (?, ?)`).run('ADMIN', 'System & Security Administrator');

    // Account Types
    db.prepare(`INSERT INTO account_types (type_code, type_name, interest_rate, minimum_balance_cents) VALUES (?, ?, ?, ?)`).run('CHECKING', 'Smart Checking', 0.25, 0);
    db.prepare(`INSERT INTO account_types (type_code, type_name, interest_rate, minimum_balance_cents) VALUES (?, ?, ?, ?)`).run('SAVINGS', 'High-Yield Vault Savings', 4.35, 50000);
    db.prepare(`INSERT INTO account_types (type_code, type_name, interest_rate, minimum_balance_cents) VALUES (?, ?, ?, ?)`).run('MULTI_FX', 'Global Multi-Currency Reserve', 1.5, 0);

    // Transaction Types
    const txTypes = [
      ['TRANSFER', 'Domestic Account Transfer'],
      ['INTERNATIONAL_TRANSFER', 'International SWIFT Wire'],
      ['DEPOSIT', 'Vault Cash / Check Deposit'],
      ['WITHDRAWAL', 'ATM / Branch Withdrawal'],
      ['BILL_PAYMENT', 'Utility & Merchant Bill Pay'],
      ['LOAN_DISBURSEMENT', 'Loan Principal Disbursement'],
      ['LOAN_REPAYMENT', 'Loan Installment Repayment'],
      ['CARD_PURCHASE', 'Debit / Credit Card Settlement'],
    ];
    for (const [code, label] of txTypes) {
      db.prepare(`INSERT INTO transaction_types (code, label) VALUES (?, ?)`).run(code, label);
    }

    // Seed Users (Demo sandbox profiles have password_hash NULL until claimed or set; standard login & registration hash with scrypt)
    const insertUser = db.prepare(`
      INSERT INTO users (username, email, password_hash, full_name, phone_number, two_factor_enabled, status)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    const u1 = Number(insertUser.run('elena.vance', 'elena.vance@smartbank.io', null, 'Elena Vance', '+1 (415) 890-2411', 1, 'ACTIVE').lastInsertRowid);
    const u2 = Number(insertUser.run('daniel.mercer', 'daniel.mercer@smartbank.io', null, 'Daniel Mercer', '+1 (212) 541-8832', 1, 'ACTIVE').lastInsertRowid);
    const u3 = Number(insertUser.run('marcus.chen', 'marcus.chen@smartbank.io', null, 'Marcus Chen', '+1 (415) 700-1120', 1, 'ACTIVE').lastInsertRowid);
    const u4 = Number(insertUser.run('victoria.sterling', 'admin@smartbank.io', null, 'Victoria Sterling', '+1 (415) 700-0001', 1, 'ACTIVE').lastInsertRowid);

    const getRoleId = (name: string) =>
      (db.prepare('SELECT role_id FROM roles WHERE role_name = ?').get(name) as { role_id: number }).role_id;

    db.prepare(`INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)`).run(u1, getRoleId('CUSTOMER'));
    db.prepare(`INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)`).run(u2, getRoleId('CUSTOMER'));
    db.prepare(`INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)`).run(u3, getRoleId('EMPLOYEE'));
    db.prepare(`INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)`).run(u4, getRoleId('ADMIN'));

    // Customers
    const insertCustomer = db.prepare(`
      INSERT INTO customers (user_id, national_id_encrypted, address, date_of_birth, kyc_verified, risk_tier)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const c1 = Number(insertCustomer.run(u1, encryptSensitive('ID-US-8942-1190'), '440 Montgomery St, Suite 18, San Francisco, CA', '1991-04-18', 1, 'LOW').lastInsertRowid);
    const c2 = Number(insertCustomer.run(u2, encryptSensitive('ID-US-4421-9034'), '785 Fifth Ave, New York, NY', '1988-09-22', 1, 'LOW').lastInsertRowid);

    // Employee
    db.prepare(`
      INSERT INTO employees (user_id, employee_code, department, branch_code, approval_limit_cents)
      VALUES (?, ?, ?, ?, ?)
    `).run(u3, 'EMP-SF-042', 'Credit & Treasury Operations', 'SFO-HQ-01', 10000000);

    // Accounts
    const chkId = (db.prepare("SELECT account_type_id FROM account_types WHERE type_code = 'CHECKING'").get() as { account_type_id: number }).account_type_id;
    const savId = (db.prepare("SELECT account_type_id FROM account_types WHERE type_code = 'SAVINGS'").get() as { account_type_id: number }).account_type_id;
    const fxId = (db.prepare("SELECT account_type_id FROM account_types WHERE type_code = 'MULTI_FX'").get() as { account_type_id: number }).account_type_id;

    const insertAccount = db.prepare(`
      INSERT INTO accounts (customer_id, account_number, account_type_id, balance_cents, available_balance_cents, currency, status)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    const a1Chk = Number(insertAccount.run(c1, 'SB-CHK-100428', chkId, 48250_75, 48250_75, 'USD', 'ACTIVE').lastInsertRowid);
    const a1Sav = Number(insertAccount.run(c1, 'SB-SAV-200914', savId, 134800_00, 134800_00, 'USD', 'ACTIVE').lastInsertRowid);
    const a1Eur = Number(insertAccount.run(c1, 'SB-FXE-300512', fxId, 18420_50, 18420_50, 'EUR', 'ACTIVE').lastInsertRowid);
    const a2Chk = Number(insertAccount.run(c2, 'SB-CHK-100881', chkId, 92400_00, 92400_00, 'USD', 'ACTIVE').lastInsertRowid);

    // Beneficiaries for Elena
    const insertBeneficiary = db.prepare(`
      INSERT INTO beneficiaries (customer_id, name, nickname, account_number, bank_name, swift_code, country, currency)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertBeneficiary.run(c1, 'Daniel Mercer', 'Daniel Studio', 'SB-CHK-100881', '3D SmartBank Treasury', 'SMBKUS33', 'United States', 'USD');
    insertBeneficiary.run(c1, 'Nordic Design GmbH', 'Berlin Studio', 'SB-EXT-DE8937', 'Deutsche Clearing AG', 'DEUTDEFF', 'Germany', 'EUR');
    insertBeneficiary.run(c1, 'Clara Takahashi', 'Clara Rent', 'SB-EXT-UK4419', 'Thames Commercial Bank', 'TCBKGB2L', 'United Kingdom', 'GBP');

    // Cards for Elena & Daniel
    const insertCard = db.prepare(`
      INSERT INTO cards (customer_id, account_id, card_holder_name, masked_number, last_four, card_type, network, tier, expiry_date, cvv_encrypted, credit_limit_cents, spent_this_month_cents, daily_limit_cents, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const card1 = Number(insertCard.run(c1, a1Chk, 'ELENA VANCE', '4532 •••• •••• 8841', '8841', 'DEBIT', 'VISA', 'PLATINUM_NAVY', '09/29', encryptSensitive('742'), 0, 3120_40, 5000_00, 'ACTIVE').lastInsertRowid);
    const card2 = Number(insertCard.run(c1, a1Sav, 'ELENA VANCE', '5412 •••• •••• 3390', '3390', 'CREDIT', 'MASTERCARD', 'RESERVE_GOLD', '11/28', encryptSensitive('918'), 25000_00, 4890_00, 10000_00, 'ACTIVE').lastInsertRowid);
    insertCard.run(c2, a2Chk, 'DANIEL MERCER', '4916 •••• •••• 6104', '6104', 'DEBIT', 'VISA', 'ROYAL_CYAN', '06/29', encryptSensitive('503'), 0, 1450_00, 5000_00, 'ACTIVE');

    // Card transactions
    const insertCardTx = db.prepare(`
      INSERT INTO card_transactions (card_id, merchant_name, category, amount_cents, currency, status)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    insertCardTx.run(card1, 'Whole Foods Market SF', 'Groceries', 142_80, 'USD', 'SETTLED');
    insertCardTx.run(card1, 'Equinox Embarcadero', 'Wellness', 295_00, 'USD', 'SETTLED');
    insertCardTx.run(card2, 'Lufthansa Airlines', 'Travel', 1840_00, 'USD', 'SETTLED');
    insertCardTx.run(card2, 'Apple Store Union Square', 'Hardware', 1299_00, 'USD', 'SETTLED');

    // Transactions history (recent & historical across months for realistic Income vs Expense charts)
    const insertTx = db.prepare(`
      INSERT INTO transactions (sender_account_id, receiver_account_id, amount_cents, currency, transaction_type, description, reference_number, transaction_status, fraud_flagged, fraud_reason, transaction_date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', ?))
    `);
    insertTx.run(null, a1Chk, 11850_00, 'USD', 'DEPOSIT', 'Payroll Direct Deposit – Horizon Labs', generateReferenceNumber('DEP'), 'COMPLETED', 0, null, '-28 days');
    insertTx.run(a1Chk, a2Chk, 2450_00, 'USD', 'TRANSFER', 'Architectural Consultation Retainer', generateReferenceNumber('TXN'), 'COMPLETED', 0, null, '-22 days');
    insertTx.run(a1Chk, null, 189_40, 'USD', 'BILL_PAYMENT', 'Pacific Gas & Electric – Monthly Utility', generateReferenceNumber('BIL'), 'COMPLETED', 0, null, '-18 days');
    insertTx.run(null, a1Sav, 6500_00, 'USD', 'DEPOSIT', 'Quarterly Equity Dividend Credit', generateReferenceNumber('DEP'), 'COMPLETED', 0, null, '-14 days');
    insertTx.run(a1Chk, null, 1299_00, 'USD', 'CARD_PURCHASE', 'Apple Store Union Square', generateReferenceNumber('CRD'), 'COMPLETED', 0, null, '-9 days');
    insertTx.run(a1Chk, null, 3400_00, 'USD', 'INTERNATIONAL_TRANSFER', 'Nordic Design GmbH – Invoice #884', generateReferenceNumber('FXW'), 'COMPLETED', 0, null, '-5 days');
    insertTx.run(null, a1Chk, 11850_00, 'USD', 'DEPOSIT', 'Payroll Direct Deposit – Horizon Labs', generateReferenceNumber('DEP'), 'COMPLETED', 0, null, '-2 days');
    insertTx.run(a2Chk, a1Chk, 14500_00, 'USD', 'INTERNATIONAL_TRANSFER', 'Cross-border Settlement – Pending Compliance', generateReferenceNumber('FRD'), 'PENDING_REVIEW', 1, 'High-value transfer (>= $10,000.00); Cross-border international wire', '-1 days');

    // Loans
    const insertLoan = db.prepare(`
      INSERT INTO loans (customer_id, account_id, loan_type, requested_amount_cents, approved_amount_cents, paid_amount_cents, interest_rate, duration_months, monthly_payment_cents, purpose, loan_status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const l1 = Number(insertLoan.run(c1, a1Chk, 'AUTO', 32000_00, 32000_00, 6400_00, 5.4, 48, 742_79, 'Electric Sedan Financing', 'APPROVED').lastInsertRowid);
    insertLoan.run(c2, a2Chk, 'BUSINESS', 75000_00, 0, 0, 6.8, 36, 2308_95, 'Studio Equipment Expansion', 'PENDING');

    db.prepare(`
      INSERT INTO loan_payments (loan_id, account_id, amount_cents, principal_cents, interest_cents, reference_number)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(l1, a1Chk, 742_79, 598_79, 144_00, generateReferenceNumber('LNP'));

    // Bill payments
    db.prepare(`
      INSERT INTO bill_payments (account_id, biller_name, category, consumer_number, amount_cents, reference_number, status)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(a1Chk, 'Pacific Gas & Electric', 'ELECTRICITY', 'PGE-9920148', 189_40, generateReferenceNumber('BIL'), 'PAID');

    // Notifications
    const insertNotif = db.prepare(`
      INSERT INTO notifications (user_id, title, message, category, is_read)
      VALUES (?, ?, ?, ?, ?)
    `);
    insertNotif.run(u1, 'Direct Deposit Received', 'Payroll credit of $11,850.00 settled into Smart Checking SB-CHK-100428.', 'TRANSACTION', 0);
    insertNotif.run(u1, 'Two-Factor Vault Protection Active', 'OTP verification is enforced for high-value transfers and new sign-ins.', 'SECURITY', 0);
    insertNotif.run(u4, 'Compliance Review Required', 'Transfer exceeding $10,000.00 flagged for manual verification.', 'SECURITY', 0);

    // Support Tickets
    db.prepare(`
      INSERT INTO support_tickets (user_id, subject, category, priority, message, status, staff_response)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(u1, 'Increase daily EUR wire limit', 'Limits & FX', 'MEDIUM', 'Requesting temporary daily FX transfer limit increase to €25,000 for studio invoice.', 'IN_PROGRESS', 'Assigned to Marcus Chen in Treasury Operations for review.');

    // System Settings
    const settings = [
      ['DAILY_TRANSFER_LIMIT_USD', '50000.00', 'Maximum daily domestic transfer limit per customer account'],
      ['FRAUD_THRESHOLD_USD', '10000.00', 'Automatic compliance review threshold for single transfers'],
      ['MAX_LOGIN_ATTEMPTS', '5', 'Failed password attempts before temporary account lockout'],
      ['SESSION_TIMEOUT_MINUTES', '15', 'Inactivity timeout window for authenticated sessions'],
      ['OTP_EXPIRY_MINUTES', '5', 'One-time verification passcode validity window'],
    ];
    for (const [k, v, d] of settings) {
      db.prepare(`INSERT INTO system_settings (setting_key, setting_value, description) VALUES (?, ?, ?)`).run(k, v, d);
    }

    // Initial Audit Logs
    db.prepare(`
      INSERT INTO audit_logs (user_id, actor_name, actor_role, action, resource, details, ip_address)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(u4, 'Victoria Sterling', 'ADMIN', 'SYSTEM_INITIALIZED', 'DATABASE', 'Initialized 21 relational tables and baseline compliance settings.', '127.0.0.1');

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function getUserWithRoleById(userId: number) {
  return db.prepare(`
    SELECT u.user_id, u.username, u.email, u.full_name, u.phone_number,
           u.two_factor_enabled, u.status, u.created_at, u.password_hash,
           u.failed_attempts, u.locked_until,
           r.role_name as role,
           COALESCE(c.kyc_verified, 1) as kyc_verified,
           c.customer_id
    FROM users u
    JOIN user_roles ur ON u.user_id = ur.user_id
    JOIN roles r ON ur.role_id = r.role_id
    LEFT JOIN customers c ON u.user_id = c.user_id
    WHERE u.user_id = ?
  `).get(userId) as any;
}
