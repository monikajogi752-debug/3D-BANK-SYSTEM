-- 3D SmartBank Sample Seed Data
-- Note: Replace password_hash placeholders with BCrypt hashes generated via PasswordUtil.hashPassword()

INSERT INTO roles (role_name, description) VALUES
('CUSTOMER', 'Retail & Premier Banking Customer'),
('EMPLOYEE', 'Bank Operations & Loan Officer'),
('ADMIN', 'System & Security Administrator');

INSERT INTO account_types (type_code, type_name, interest_rate, minimum_balance) VALUES
('CHECKING', 'Smart Checking', 0.2500, 0.0000),
('SAVINGS', 'High-Yield Vault Savings', 4.3500, 500.0000),
('MULTI_FX', 'Global Multi-Currency Reserve', 1.5000, 0.0000);

INSERT INTO transaction_types (code, label) VALUES
('TRANSFER', 'Domestic Account Transfer'),
('INTERNATIONAL_TRANSFER', 'International SWIFT Wire'),
('DEPOSIT', 'Vault Cash / Check Deposit'),
('WITHDRAWAL', 'ATM / Branch Withdrawal'),
('BILL_PAYMENT', 'Utility & Merchant Bill Pay'),
('LOAN_DISBURSEMENT', 'Loan Principal Disbursement'),
('LOAN_REPAYMENT', 'Loan Installment Repayment');

INSERT INTO system_settings (setting_key, setting_value, description) VALUES
('DAILY_TRANSFER_LIMIT_USD', '50000.00', 'Maximum daily domestic transfer limit'),
('FRAUD_THRESHOLD_USD', '10000.00', 'Automatic compliance review threshold'),
('MAX_LOGIN_ATTEMPTS', '5', 'Failed password attempts before temporary lockout'),
('SESSION_TIMEOUT_MINUTES', '15', 'Inactivity session expiry window');
