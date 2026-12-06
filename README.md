# 3D SmartBank – Innovative Online Banking Management System

> **Prototype & Academic Security Notice**: 3D SmartBank is a banking prototype designed for architectural, academic, and demonstration purposes. It must undergo an independent professional security audit, penetration testing, and regulatory compliance review (PCI-DSS, SOC 2, KYC/AML) before any real-world production deployment.

## Project Structure

- `/` — Full-Stack Interactive 3D Web Application (React + TypeScript + Three.js WebGL + Express + SQLite relational SQL engine)
- `/java-smartbank/` — Complete Java 21 + JavaFX 3D + JDBC + PostgreSQL/MySQL Maven Project:
  - `pom.xml` — Maven dependencies (JavaFX 21, PostgreSQL/MySQL JDBC, jBCrypt, JUnit 5)
  - `sql/schema.sql` — 21-table normalized relational schema
  - `sql/seed.sql` — Reference roles, account types, and system settings
  - `src/main/java/com/smartbank/model/` — Domain POJOs (`User`, `Customer`, `Employee`, `Account`, `Transaction`, `Beneficiary`, `Card`, `Loan`, `LoanPayment`, `BillPayment`, `Notification`, `SupportTicket`, `AuditLog`)
  - `src/main/java/com/smartbank/dao/` — Prepared-statement JDBC DAOs
  - `src/main/java/com/smartbank/service/` — Transactional business services (`TransferService` with `BigDecimal` & JDBC `COMMIT`/`ROLLBACK`, `FraudDetectionService`, `AuthenticationService`, `LoanService`, `CardService`, `BillPaymentService`, `ReportService`)
  - `src/main/java/com/smartbank/controller/` — MVC controllers
  - `src/main/java/com/smartbank/util/` — `DatabaseConnection`, `PasswordUtil`, `OTPUtil`, `ValidationUtil`, `CurrencyUtil`, `ReceiptGenerator`, `EmailService`, `SessionManager`, `AuditLogger`
  - `src/main/java/com/smartbank/ui3d/` — `SmartBank3DApp` JavaFX 3D vault & animated metallic card GUI
  - `src/test/java/com/smartbank/` — JUnit 5 unit & integration tests

## Running the Interactive Web Prototype

1. Install dependencies: `npm install`
2. Configure environment variables from `.env.example` (never commit secrets).
3. Start the server: `npm run dev` (runs on port `3000`).
4. Run unit tests: `npx --yes tsx --test src/utils/bankingMath.test.ts`

## Running the JavaFX 3D Desktop Application

1. Create a PostgreSQL or MySQL database and run `java-smartbank/sql/schema.sql` and `java-smartbank/sql/seed.sql`.
2. Set environment variables (never hardcode credentials):
   ```bash
   export SMARTBANK_DB_URL="jdbc:postgresql://localhost:5432/smartbank"
   export SMARTBANK_DB_USER="smartbank_app"
   export SMARTBANK_DB_PASSWORD="your_secure_password"
   ```
3. Launch with Maven:
   ```bash
   cd java-smartbank
   mvn javafx:run
   ```

## Database Backup Instructions

- **PostgreSQL**: `pg_dump -U smartbank_app -F c -b -v -f smartbank_backup_$(date +%F).dump smartbank`
- **MySQL**: `mysqldump -u smartbank_app -p --single-transaction --routines --triggers smartbank > smartbank_backup_$(date +%F).sql`
- **SQLite (Web Prototype)**: `sqlite3 data/smartbank.db ".backup 'data/smartbank_backup.db'"`

## Future Improvements

1. Hardware Security Module (HSM) / Cloud KMS key rotation for field-level encryption.
2. WebAuthn / FIDO2 passkey authentication alongside OTP 2FA.
3. Real-time ISO 20022 / SEPA / FedNow clearing gateway adapters.
4. Double-entry general ledger reconciliation engine with automated end-of-day batch settlement.
