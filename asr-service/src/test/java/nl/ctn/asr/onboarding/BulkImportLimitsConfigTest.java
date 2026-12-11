package nl.ctn.asr.onboarding;

import jakarta.inject.Inject;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;

/// [BulkImportLimits] resolves the documented defaults in production and the tiny %test overrides in
/// `application.properties`, the same defaults-present-plus-override-honoured proof [DocumentIngestGuardsTest]'s config
/// carries; enforcement against these caps is COMP-401.
@QuarkusTest
@Tag("requires-database")
class BulkImportLimitsConfigTest {

    @Inject
    BulkImportLimits limits;

    @Test
    void maxRows_underTestProfile_resolvesTheTinyOverride() {
        assertThat(limits.maxRows()).isEqualTo(3);
    }

    @Test
    void maxUploadBytes_underTestProfile_resolvesTheTinyOverride() {
        assertThat(limits.maxUploadBytes()).isEqualTo(8192);
    }
}
