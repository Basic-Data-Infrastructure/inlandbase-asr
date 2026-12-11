package org.bdinetwork.asr.onboarding;

import java.sql.Connection;
import java.sql.SQLException;
import java.util.UUID;

/// Raw-JDBC moves a race test makes to play the verb that commits first: hold an onboarding request's row lock, and see
/// when an application verb is waiting on it.
final class RowLocks {

    private RowLocks() {
    }

    /// Takes the row lock on the onboarding request `requestId` in `holder`'s open transaction.
    static void lockRequest(Connection holder, UUID requestId) throws SQLException {
        try (var lock = holder
                .prepareStatement("select request_id from onboarding_request where request_id = ? for update")) {
            lock.setObject(1, requestId);
            lock.executeQuery().close();
        }
    }

    static int backendPid(Connection connection) throws SQLException {
        try (var statement = connection.createStatement();
                var rows = statement.executeQuery("select pg_backend_pid()")) {
            rows.next();
            return rows.getInt(1);
        }
    }

    /// Returns whether some backend is waiting on a lock that `blockerPid` holds right now.
    static boolean aBackendIsBlockedBy(Connection observer, int blockerPid) throws SQLException {
        try (var query = observer
                .prepareStatement("select 1 from pg_stat_activity where ? = any (pg_blocking_pids(pid))")) {
            query.setInt(1, blockerPid);
            try (var rows = query.executeQuery()) {
                return rows.next();
            }
        }
    }
}
