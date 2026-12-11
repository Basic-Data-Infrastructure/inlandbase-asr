package org.bdinetwork.asr.governance.internal.persistence;

import java.io.File;
import java.io.IOException;
import java.util.UUID;

import jakarta.inject.Inject;
import jakarta.persistence.PersistenceException;

import org.bdinetwork.asr.DevLiquibaseContextProfile;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.governance.FakePdfUpload;
import org.bdinetwork.asr.governance.TermsAndConditionsService;
import org.bdinetwork.asr.governance.exceptions.DuplicateTermsAndConditionsVersionException;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import static org.assertj.core.api.Assertions.assertThatExceptionOfType;

import io.quarkus.test.junit.QuarkusMock;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;

/// Guards `create()`'s flush-time catch against silently widening: a [PersistenceException] that violates a constraint
/// OTHER than the (version, locale) unique index must surface as-is, not be mapped to the same 409 a real duplicate
/// gets. Without this, a later edit to `violatesVersionLocaleUniqueIndex` that over-matches would turn an unrelated
/// flush failure into a false 409 with nothing here to catch it.
@QuarkusTest
@Tag("requires-database")
@TestProfile(DevLiquibaseContextProfile.class)
class TermsAndConditionsServiceUnrelatedConstraintTest {

    @Inject
    TermsAndConditionsService service;

    @SuppressWarnings("NullAway.Init") // JUnit injects @TempDir before each test
    @TempDir
    File tempDir;

    @Test
    void create_flushFailsOnAnUnrelatedConstraint_surfacesThePersistenceExceptionUnmapped() throws IOException {
        QuarkusMock.installMockForType(new UnrelatedConstraintTermsAndConditionsRepository(),
                TermsAndConditionsRepository.class);
        var actor = new Actor(UUID.randomUUID());
        var upload = FakePdfUpload.writtenTo(tempDir, "unrelated-constraint.pdf");

        assertThatExceptionOfType(PersistenceException.class)
                .isThrownBy(() -> service.create(actor, "unrelated-1.0.0", "en", upload))
                .isNotInstanceOf(DuplicateTermsAndConditionsVersionException.class);
    }
}
