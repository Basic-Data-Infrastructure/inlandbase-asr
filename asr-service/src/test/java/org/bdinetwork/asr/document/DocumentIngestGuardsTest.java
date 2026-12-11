package org.bdinetwork.asr.document;

import java.io.ByteArrayInputStream;
import java.time.LocalDate;
import java.util.Set;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.document.exceptions.DisallowedMimeTypeException;
import org.bdinetwork.asr.document.exceptions.DocumentTooLargeException;
import org.bdinetwork.asr.document.exceptions.ExpiryPolicyViolationException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThatExceptionOfType;
import static org.assertj.core.api.Assertions.assertThatNoException;

import io.quarkus.test.junit.QuarkusTest;

/// The store-time ingest guards (ADR-00021): off-allow-list MIME types and over-cap payloads are rejected, the size cap
/// is genuinely per-MIME-type (a map, not one global ceiling), and the document type's expiry policy is enforced. Under
/// the %test profile the caps are tiny (pdf=100, png=10 bytes) so a handful of bytes trips them.
@QuarkusTest
@Tag("requires-database")
class DocumentIngestGuardsTest {

    @Inject
    DocumentService service;

    private final CallerContext uploader = new CallerContext(UUID.randomUUID(), Set.of());

    private static ByteArrayInputStream bytes(int count) {
        return new ByteArrayInputStream(new byte[count]);
    }

    @Test
    @DisplayName("off-list MIME rejected")
    void store_disallowedMimeType_rejected() {
        var request = new NewDocument(DocumentTypes.CONTRACT_ACCEPTANCE, "text/html", "evil.html", null);
        assertThatExceptionOfType(DisallowedMimeTypeException.class)
                .isThrownBy(() -> service.store(uploader, request, bytes(10)));
    }

    @Test
    @DisplayName("oversize rejected")
    void store_oversizeForItsMimeCap_rejected() {
        // %test pdf cap is 100 bytes.
        var request = new NewDocument(DocumentTypes.REGISTRY_EXTRACT, "application/pdf", "big.pdf", null);
        assertThatExceptionOfType(DocumentTooLargeException.class)
                .isThrownBy(() -> service.store(uploader, request, bytes(200)));
    }

    @Test
    @DisplayName("caps differ per MIME")
    void store_sizeCap_isPerMimeType() {
        // png cap (10) is far below the pdf cap (100): 50 bytes passes as a pdf but fails as a png.
        var asPdf = new NewDocument(DocumentTypes.REGISTRY_EXTRACT, "application/pdf", "ok.pdf", null);
        var asPng = new NewDocument(DocumentTypes.CONTRACT_ACCEPTANCE, "image/png", "too-big.png", null);

        assertThatNoException().isThrownBy(() -> service.store(uploader, asPdf, bytes(50)));
        assertThatExceptionOfType(DocumentTooLargeException.class)
                .isThrownBy(() -> service.store(uploader, asPng, bytes(50)));
    }

    @Test
    @DisplayName("FORBIDDEN type rejects expiry")
    void store_expiryOnForbiddenType_rejected() {
        // ContractAcceptance carries ExpiryPolicy.FORBIDDEN.
        var request = new NewDocument(DocumentTypes.CONTRACT_ACCEPTANCE, "application/pdf", "contract.pdf",
                LocalDate.of(2030, 1, 1));
        assertThatExceptionOfType(ExpiryPolicyViolationException.class)
                .isThrownBy(() -> service.store(uploader, request, bytes(10)));
    }

    @Test
    @DisplayName("uncategorised document permits absent and present expiry date")
    void store_uncategorisedDocument_permitsOptionalExpiry() {
        var withExpiry = new NewDocument(null, "application/pdf", "uncategorised-expiring.pdf",
                LocalDate.of(2030, 1, 1));
        var withoutExpiry = new NewDocument(null, "application/pdf", "uncategorised-no-expiry.pdf", null);

        assertThatNoException().isThrownBy(() -> service.store(uploader, withExpiry, bytes(10)));
        assertThatNoException().isThrownBy(() -> service.store(uploader, withoutExpiry, bytes(10)));
    }
}
