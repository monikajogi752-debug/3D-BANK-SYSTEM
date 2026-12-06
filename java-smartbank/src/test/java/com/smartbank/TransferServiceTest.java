package com.smartbank;

import com.smartbank.util.PasswordUtil;
import org.junit.jupiter.api.Test;
import java.math.BigDecimal;
import static org.junit.jupiter.api.Assertions.*;

class TransferServiceTest {

    @Test
    void bcryptPasswordHashingVerifiesCorrectly() {
        String hash = PasswordUtil.hashPassword("SmartBank2026!");
        assertNotEquals("SmartBank2026!", hash);
        assertTrue(PasswordUtil.verifyPassword("SmartBank2026!", hash));
        assertFalse(PasswordUtil.verifyPassword("WrongPass123", hash));
    }

    @Test
    void bigDecimalFinancialAdditionMaintainsExactScale() {
        BigDecimal a = new BigDecimal("19.99");
        BigDecimal b = new BigDecimal("0.01");
        assertEquals(new BigDecimal("20.00"), a.add(b));
    }
}
