package com.smartbank.model;

import java.math.BigDecimal;
import java.time.Instant;

public class BankingModels {

    public enum Role { CUSTOMER, EMPLOYEE, ADMIN }

    public record User(long userId, String username, String email, String passwordHash, String phoneNumber, Role role, boolean twoFactorEnabled, String status) {}

    public record Customer(long customerId, long userId, String encryptedNationalId, String address, boolean kycVerified) {}

    public record Employee(long employeeId, long userId, String employeeCode, String department, BigDecimal approvalLimit) {}

    public record Account(long accountId, long customerId, String accountNumber, String accountType, BigDecimal balance, BigDecimal availableBalance, String currency, String status) {}

    public record Transaction(long transactionId, Long senderAccountId, Long receiverAccountId, BigDecimal amount, String currency, String transactionType, String description, String referenceNumber, String status, boolean fraudFlagged, Instant transactionDate) {}

    public record Beneficiary(long beneficiaryId, long customerId, String name, String nickname, String accountNumber, String bankName, String swiftCode) {}

    public record Card(long cardId, long customerId, long accountId, String maskedNumber, String cardType, String network, String expiryDate, BigDecimal dailyLimit, String status) {}

    public record Loan(long loanId, long customerId, long accountId, String loanType, BigDecimal requestedAmount, BigDecimal approvedAmount, BigDecimal interestRate, int durationMonths, BigDecimal monthlyPayment, String loanStatus) {}

    public record LoanPayment(long loanPaymentId, long loanId, BigDecimal amount, BigDecimal principal, BigDecimal interest, String referenceNumber) {}

    public record BillPayment(long billPaymentId, long accountId, String billerName, String category, String consumerNumber, BigDecimal amount, String referenceNumber) {}

    public record Notification(long notificationId, long userId, String title, String message, String category, boolean read) {}

    public record SupportTicket(long ticketId, long userId, String subject, String category, String priority, String status) {}

    public record AuditLog(long auditId, Long userId, String actorName, String action, String resource, String details, String ipAddress) {}
}
