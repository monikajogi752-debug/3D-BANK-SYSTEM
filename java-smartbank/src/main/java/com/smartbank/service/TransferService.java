package com.smartbank.service;

import com.smartbank.util.DatabaseConnection;
import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.UUID;

/**
 * ACID-compliant JDBC TransferService using BigDecimal arithmetic,
 * row-level locking (FOR UPDATE), duplicate idempotency checks,
 * fraud threshold screening, and full rollback on failure.
 */
public class TransferService {

    private static final BigDecimal FRAUD_THRESHOLD = new BigDecimal("10000.00");

    public String executeTransfer(
            long senderAccountId,
            String receiverAccountNumber,
            BigDecimal amount,
            String description,
            String idempotencyKey) throws SQLException {

        if (amount == null || amount.compareTo(BigDecimal.ZERO) <= 0) {
            throw new IllegalArgumentException("Transfer amount must be strictly positive.");
        }

        try (Connection conn = DatabaseConnection.getConnection()) {
            conn.setAutoCommit(false);
            try {
                // 1. Prevent duplicate submission via idempotency key
                if (idempotencyKey != null && !idempotencyKey.isBlank()) {
                    try (PreparedStatement dupStmt = conn.prepareStatement(
                        "SELECT reference_number FROM transactions WHERE idempotency_key = ?")) {
                        dupStmt.setString(1, idempotencyKey);
                        try (ResultSet rs = dupStmt.executeQuery()) {
                            if (rs.next()) {
                                conn.commit();
                                return rs.getString("reference_number");
                            }
                        }
                    }
                }

                // 2. Lock and verify sender account
                BigDecimal senderBalance;
                String senderCurrency;
                try (PreparedStatement senderStmt = conn.prepareStatement(
                    "SELECT available_balance, currency, status FROM accounts WHERE account_id = ? FOR UPDATE")) {
                    senderStmt.setLong(1, senderAccountId);
                    try (ResultSet rs = senderStmt.executeQuery()) {
                        if (!rs.next()) throw new IllegalStateException("Sender account does not exist.");
                        if (!"ACTIVE".equals(rs.getString("status"))) throw new IllegalStateException("Sender account is inactive.");
                        senderBalance = rs.getBigDecimal("available_balance");
                        senderCurrency = rs.getString("currency");
                    }
                }

                if (senderBalance.compareTo(amount) < 0) {
                    throw new IllegalStateException("Insufficient funds for transfer.");
                }

                // 3. Verify receiver account
                long receiverAccountId;
                try (PreparedStatement recStmt = conn.prepareStatement(
                    "SELECT account_id, status FROM accounts WHERE account_number = ? FOR UPDATE")) {
                    recStmt.setString(1, receiverAccountNumber);
                    try (ResultSet rs = recStmt.executeQuery()) {
                        if (!rs.next()) throw new IllegalStateException("Receiver account does not exist.");
                        if (!"ACTIVE".equals(rs.getString("status"))) throw new IllegalStateException("Receiver account is inactive.");
                        receiverAccountId = rs.getLong("account_id");
                    }
                }

                boolean fraudFlagged = amount.compareTo(FRAUD_THRESHOLD) >= 0;
                String txStatus = fraudFlagged ? "PENDING_REVIEW" : "COMPLETED";
                String ref = "SB-TXN-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();

                // 4. Deduct from sender
                try (PreparedStatement debitStmt = conn.prepareStatement(
                    "UPDATE accounts SET available_balance = available_balance - ?, balance = balance - ? WHERE account_id = ?")) {
                    debitStmt.setBigDecimal(1, amount);
                    debitStmt.setBigDecimal(2, fraudFlagged ? BigDecimal.ZERO : amount);
                    debitStmt.setLong(3, senderAccountId);
                    debitStmt.executeUpdate();
                }

                // 5. Credit receiver if cleared
                if (!fraudFlagged) {
                    try (PreparedStatement creditStmt = conn.prepareStatement(
                        "UPDATE accounts SET balance = balance + ?, available_balance = available_balance + ? WHERE account_id = ?")) {
                        creditStmt.setBigDecimal(1, amount);
                        creditStmt.setBigDecimal(2, amount);
                        creditStmt.setLong(3, receiverAccountId);
                        creditStmt.executeUpdate();
                    }
                }

                // 6. Persist transaction ledger entry
                try (PreparedStatement txStmt = conn.prepareStatement(
                    "INSERT INTO transactions (sender_account_id, receiver_account_id, amount, currency, transaction_type, description, reference_number, idempotency_key, transaction_status, fraud_flagged) " +
                    "VALUES (?, ?, ?, ?, 'TRANSFER', ?, ?, ?, ?, ?)")) {
                    txStmt.setLong(1, senderAccountId);
                    txStmt.setLong(2, receiverAccountId);
                    txStmt.setBigDecimal(3, amount);
                    txStmt.setString(4, senderCurrency);
                    txStmt.setString(5, description);
                    txStmt.setString(6, ref);
                    txStmt.setString(7, idempotencyKey);
                    txStmt.setString(8, txStatus);
                    txStmt.setBoolean(9, fraudFlagged);
                    txStmt.executeUpdate();
                }

                conn.commit();
                return ref;
            } catch (Exception ex) {
                conn.rollback();
                throw ex;
            } finally {
                conn.setAutoCommit(true);
            }
        }
    }
}
