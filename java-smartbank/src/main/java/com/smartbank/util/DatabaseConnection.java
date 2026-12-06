package com.smartbank.util;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;

/**
 * Environment-driven JDBC DatabaseConnection provider.
 * Never hardcodes database credentials in source code.
 */
public final class DatabaseConnection {

    private DatabaseConnection() {}

    public static Connection getConnection() throws SQLException {
        String url = System.getenv("SMARTBANK_DB_URL");
        String user = System.getenv("SMARTBANK_DB_USER");
        String password = System.getenv("SMARTBANK_DB_PASSWORD");

        if (url == null || url.isBlank() || user == null || password == null) {
            throw new IllegalStateException(
                "Database environment variables SMARTBANK_DB_URL, SMARTBANK_DB_USER, and SMARTBANK_DB_PASSWORD must be configured."
            );
        }
        return DriverManager.getConnection(url, user, password);
    }
}
