package org.bdinetwork.marketplace.asr.document.rest;

import jakarta.ws.rs.BadRequestException;

import org.bdinetwork.marketplace.asr.document.DocumentEvidenceTypes;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class DocumentUploadKindTest {

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = { " ", "mandate" })
    @DisplayName("no kind, a blank one or mandate records a mandate")
    void of_absentOrMandate_recordsAMandate(String kind) {
        assertThat(DocumentUploadKind.of(kind).evidenceType()).isEqualTo(DocumentEvidenceTypes.EVIDENCE_TYPE);
    }

    @Test
    @DisplayName("register-extract records the uploaded register extract type")
    void of_registerExtract_recordsTheUploadedExtractType() {
        assertThat(DocumentUploadKind.of("register-extract").evidenceType())
                .isEqualTo(DocumentEvidenceTypes.REGISTER_EXTRACT_DOCUMENT);
    }

    @ParameterizedTest
    @ValueSource(strings = { "passport", "MANDATE", "REGISTER_EXTRACT" })
    @DisplayName("any other kind, the constant names included, is a bad request naming the known kinds")
    void of_unknownKind_isABadRequestNamingTheKnownKinds(String kind) {
        assertThatThrownBy(() -> DocumentUploadKind.of(kind)).isInstanceOf(BadRequestException.class)
                .hasMessageContaining(kind).hasMessageContaining("mandate, register-extract");
    }

    @Test
    @DisplayName("every kind round-trips through the name the form field carries")
    void of_wireName_roundTripsEveryKind() {
        for (var kind : DocumentUploadKind.values()) {
            assertThat(DocumentUploadKind.of(kind.wireName())).isEqualTo(kind);
        }
    }
}
