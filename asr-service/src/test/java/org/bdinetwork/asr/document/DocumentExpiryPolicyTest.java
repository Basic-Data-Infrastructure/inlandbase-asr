package org.bdinetwork.asr.document;

import java.time.LocalDate;

import org.bdinetwork.asr.document.internal.persistence.Document;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// The per-type expiry policy (ADR-00021) is pure logic — no database needed. Covers all three policy values including
/// REQUIRED, plus the [Document#isExpired] business-validity query.
class DocumentExpiryPolicyTest {

    @Test
    @DisplayName("FORBIDDEN: date no, absent yes")
    void expiryPolicy_forbidden_permitsOnlyAbsentDate() {
        assertThat(ExpiryPolicy.FORBIDDEN.permits(null)).isTrue();
        assertThat(ExpiryPolicy.FORBIDDEN.permits(LocalDate.now())).isFalse();
    }

    @Test
    @DisplayName("OPTIONAL: both ok")
    void expiryPolicy_optional_permitsPresentAndAbsentDate() {
        assertThat(ExpiryPolicy.OPTIONAL.permits(null)).isTrue();
        assertThat(ExpiryPolicy.OPTIONAL.permits(LocalDate.now())).isTrue();
    }

    @Test
    @DisplayName("REQUIRED: date yes, absent no")
    void expiryPolicy_required_permitsOnlyPresentDate() {
        assertThat(ExpiryPolicy.REQUIRED.permits(LocalDate.now())).isTrue();
        assertThat(ExpiryPolicy.REQUIRED.permits(null)).isFalse();
    }

    @Test
    @DisplayName("expired when past")
    void isExpired_pastDate_true() {
        var document = new Document();
        document.expiryDate = LocalDate.of(2020, 1, 1);
        assertThat(document.isExpired(LocalDate.of(2026, 6, 25))).isTrue();
    }

    @Test
    @DisplayName("not expired when future")
    void isExpired_futureDate_false() {
        var document = new Document();
        document.expiryDate = LocalDate.of(2030, 1, 1);
        assertThat(document.isExpired(LocalDate.of(2026, 6, 25))).isFalse();
    }

    @Test
    @DisplayName("no expiry never expires")
    void isExpired_noExpiryDate_false() {
        var document = new Document();
        document.expiryDate = null;
        assertThat(document.isExpired(LocalDate.of(2026, 6, 25))).isFalse();
    }
}
