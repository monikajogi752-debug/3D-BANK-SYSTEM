-- 3D SmartBank – Normalized Relational Database Schema (PostgreSQL / MySQL Compatible)
-- Prototype Schema: 21 Tables with Primary Keys, Foreign Keys, Constraints & Indexes

CREATE TABLE roles (
    role_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    role_name VARCHAR(32) NOT NULL UNIQUE,
    description VARCHAR(255) NOT NULL
);

CREATE TABLE users (
    user_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username VARCHAR(64) NOT NULL UNIQUE,
    email VARCHAR(160) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    phone_number VARCHAR(32) NOT NULL,
    two_factor_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    failed_attempts INT NOT NULL DEFAULT 0,
    locked_until TIMESTAMP NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE user_roles (
    user_id BIGINT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    role_id BIGINT NOT NULL REFERENCES roles(role_id) ON DELETE CASCADE,
    assigned_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, role_id)
);

CREATE TABLE customers (
    customer_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL UNIQUE REFERENCES users(user_id) ON DELETE CASCADE,
    national_id_encrypted VARCHAR(255) NOT NULL,
    address VARCHAR(255) NOT NULL,
    date_of_birth DATE NOT NULL,
    kyc_verified BOOLEAN NOT NULL DEFAULT FALSE,
    risk_tier VARCHAR(16) NOT NULL DEFAULT 'LOW',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE employees (
    employee_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL UNIQUE REFERENCES users(user_id) ON DELETE CASCADE,
    employee_code VARCHAR(32) NOT NULL UNIQUE,
    department VARCHAR(80) NOT NULL,
    branch_code VARCHAR(32) NOT NULL,
    approval_limit DECIMAL(19, 4) NOT NULL DEFAULT 50000.0000,
    hired_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE account_types (
    account_type_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    type_code VARCHAR(32) NOT NULL UNIQUE,
    type_name VARCHAR(80) NOT NULL,
    interest_rate DECIMAL(6, 4) NOT NULL DEFAULT 0.0000,
    minimum_balance DECIMAL(19, 4) NOT NULL DEFAULT 0.0000
);

CREATE TABLE accounts (
    account_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    customer_id BIGINT NOT NULL REFERENCES customers(customer_id) ON DELETE CASCADE,
    account_number VARCHAR(32) NOT NULL UNIQUE,
    account_type_id BIGINT NOT NULL REFERENCES account_types(account_type_id),
    balance DECIMAL(19, 4) NOT NULL DEFAULT 0.0000 CHECK (balance >= 0),
    available_balance DECIMAL(19, 4) NOT NULL DEFAULT 0.0000 CHECK (available_balance >= 0),
    currency CHAR(3) NOT NULL DEFAULT 'USD',
    status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
    opened_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE transaction_types (
    transaction_type_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code VARCHAR(40) NOT NULL UNIQUE,
    label VARCHAR(120) NOT NULL
);

CREATE TABLE transactions (
    transaction_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sender_account_id BIGINT NULL REFERENCES accounts(account_id),
    receiver_account_id BIGINT NULL REFERENCES accounts(account_id),
    amount DECIMAL(19, 4) NOT NULL CHECK (amount > 0),
    currency CHAR(3) NOT NULL DEFAULT 'USD',
    transaction_type VARCHAR(40) NOT NULL,
    description VARCHAR(255) NOT NULL,
    reference_number VARCHAR(64) NOT NULL UNIQUE,
    idempotency_key VARCHAR(96) UNIQUE,
    transaction_status VARCHAR(24) NOT NULL DEFAULT 'COMPLETED',
    fraud_flagged BOOLEAN NOT NULL DEFAULT FALSE,
    fraud_reason VARCHAR(255),
    transaction_date TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE beneficiaries (
    beneficiary_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    customer_id BIGINT NOT NULL REFERENCES customers(customer_id) ON DELETE CASCADE,
    name VARCHAR(120) NOT NULL,
    nickname VARCHAR(80) NOT NULL,
    account_number VARCHAR(32) NOT NULL,
    bank_name VARCHAR(120) NOT NULL,
    swift_code VARCHAR(16) NOT NULL DEFAULT 'SMBKUS33',
    country VARCHAR(64) NOT NULL DEFAULT 'United States',
    currency CHAR(3) NOT NULL DEFAULT 'USD',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE cards (
    card_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    customer_id BIGINT NOT NULL REFERENCES customers(customer_id) ON DELETE CASCADE,
    account_id BIGINT NOT NULL REFERENCES accounts(account_id) ON DELETE CASCADE,
    card_holder_name VARCHAR(120) NOT NULL,
    masked_number VARCHAR(32) NOT NULL,
    last_four CHAR(4) NOT NULL,
    card_type VARCHAR(16) NOT NULL,
    network VARCHAR(24) NOT NULL,
    tier VARCHAR(32) NOT NULL DEFAULT 'PLATINUM_NAVY',
    expiry_date CHAR(5) NOT NULL,
    cvv_encrypted VARCHAR(255) NOT NULL,
    credit_limit DECIMAL(19, 4) NOT NULL DEFAULT 0.0000,
    daily_limit DECIMAL(19, 4) NOT NULL DEFAULT 5000.0000,
    status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE card_transactions (
    card_tx_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    card_id BIGINT NOT NULL REFERENCES cards(card_id) ON DELETE CASCADE,
    merchant_name VARCHAR(120) NOT NULL,
    category VARCHAR(64) NOT NULL,
    amount DECIMAL(19, 4) NOT NULL CHECK (amount > 0),
    currency CHAR(3) NOT NULL DEFAULT 'USD',
    status VARCHAR(24) NOT NULL DEFAULT 'SETTLED',
    tx_date TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE loans (
    loan_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    customer_id BIGINT NOT NULL REFERENCES customers(customer_id) ON DELETE CASCADE,
    account_id BIGINT NOT NULL REFERENCES accounts(account_id),
    loan_type VARCHAR(32) NOT NULL,
    requested_amount DECIMAL(19, 4) NOT NULL CHECK (requested_amount > 0),
    approved_amount DECIMAL(19, 4) NOT NULL DEFAULT 0.0000,
    interest_rate DECIMAL(6, 4) NOT NULL,
    duration_months INT NOT NULL CHECK (duration_months > 0),
    monthly_payment DECIMAL(19, 4) NOT NULL,
    loan_status VARCHAR(24) NOT NULL DEFAULT 'PENDING',
    application_date TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE loan_payments (
    loan_payment_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    loan_id BIGINT NOT NULL REFERENCES loans(loan_id) ON DELETE CASCADE,
    account_id BIGINT NOT NULL REFERENCES accounts(account_id),
    amount DECIMAL(19, 4) NOT NULL CHECK (amount > 0),
    principal_component DECIMAL(19, 4) NOT NULL,
    interest_component DECIMAL(19, 4) NOT NULL,
    reference_number VARCHAR(64) NOT NULL UNIQUE,
    payment_date TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE bill_payments (
    bill_payment_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    account_id BIGINT NOT NULL REFERENCES accounts(account_id),
    biller_name VARCHAR(120) NOT NULL,
    category VARCHAR(40) NOT NULL,
    consumer_number VARCHAR(64) NOT NULL,
    amount DECIMAL(19, 4) NOT NULL CHECK (amount > 0),
    reference_number VARCHAR(64) NOT NULL UNIQUE,
    status VARCHAR(24) NOT NULL DEFAULT 'PAID',
    paid_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE notifications (
    notification_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    title VARCHAR(160) NOT NULL,
    message TEXT NOT NULL,
    category VARCHAR(32) NOT NULL,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE support_tickets (
    ticket_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    subject VARCHAR(160) NOT NULL,
    category VARCHAR(64) NOT NULL,
    priority VARCHAR(16) NOT NULL DEFAULT 'MEDIUM',
    message TEXT NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'OPEN',
    staff_response TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE audit_logs (
    audit_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NULL REFERENCES users(user_id),
    actor_name VARCHAR(120) NOT NULL,
    actor_role VARCHAR(32) NOT NULL,
    action VARCHAR(64) NOT NULL,
    resource VARCHAR(64) NOT NULL,
    details TEXT NOT NULL,
    ip_address VARCHAR(64) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE login_attempts (
    attempt_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    identifier VARCHAR(160) NOT NULL,
    success BOOLEAN NOT NULL,
    ip_address VARCHAR(64) NOT NULL,
    reason VARCHAR(160) NOT NULL,
    attempted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE otp_verifications (
    otp_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    challenge_token VARCHAR(128) NOT NULL UNIQUE,
    otp_hash VARCHAR(128) NOT NULL,
    purpose VARCHAR(32) NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    consumed BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE system_settings (
    setting_key VARCHAR(64) PRIMARY KEY,
    setting_value VARCHAR(255) NOT NULL,
    description VARCHAR(255) NOT NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_accounts_customer ON accounts(customer_id);
CREATE INDEX idx_transactions_sender ON transactions(sender_account_id);
CREATE INDEX idx_transactions_receiver ON transactions(receiver_account_id);
CREATE INDEX idx_transactions_date ON transactions(transaction_date);
CREATE INDEX idx_audit_logs_created ON audit_logs(created_at);
CREATE INDEX idx_notifications_user ON notifications(user_id, is_read);
