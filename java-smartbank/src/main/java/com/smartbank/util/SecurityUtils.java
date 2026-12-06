package com.smartbank.util;

import org.mindrot.jbcrypt.BCrypt;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.UUID;

public final class PasswordUtil {
    private static final int BCRYPT_COST = 12;

    private PasswordUtil() {}

    public static String hashPassword(String plainPassword) {
        if (plainPassword == null || plainPassword.length() < 8) {
            throw new IllegalArgumentException("Password must be at least 8 characters.");
        }
        return BCrypt.hashpw(plainPassword, BCrypt.gensalt(BCRYPT_COST));
    }

    public static boolean verifyPassword(String plainPassword, String storedHash) {
        if (plainPassword == null || storedHash == null || storedHash.isBlank()) {
            return false;
        }
        return BCrypt.checkpw(plainPassword, storedHash);
    }
}

final class OTPUtil {
    private static final SecureRandom RANDOM = new SecureRandom();

    private OTPUtil() {}

    public static String generateSixDigitOtp() {
        return String.format("%06d", RANDOM.nextInt(1_000_000));
    }
}

final class ValidationUtil {
    private ValidationUtil() {}

    public static boolean isValidAccountNumber(String accountNumber) {
        return accountNumber != null && accountNumber.matches("^SB-[A-Z0-9-]{6,20}$");
    }

    public static BigDecimal parsePositiveAmount(String raw) {
        BigDecimal value = new BigDecimal(raw).setScale(2, RoundingMode.HALF_EVEN);
        if (value.compareTo(BigDecimal.ZERO) <= 0) {
            throw new IllegalArgumentException("Amount must be positive.");
        }
        return value;
    }
}

final class ReceiptGenerator {
    private ReceiptGenerator() {}

    public static String generateReference(String prefix) {
        return "SB-" + prefix + "-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
    }

    public static String formatReceipt(String ref, String from, String to, BigDecimal amount, String currency) {
        return String.format(
            "3D SmartBank Receipt [%s]%nTimestamp: %s%nFrom: %s -> To: %s%nAmount: %s %s",
            ref, Instant.now(), from, to, amount.toPlainString(), currency
        );
    }
}
