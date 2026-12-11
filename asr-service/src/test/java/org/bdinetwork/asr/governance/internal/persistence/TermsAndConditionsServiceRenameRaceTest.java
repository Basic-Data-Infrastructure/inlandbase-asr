package org.bdinetwork.asr.governance.internal.persistence;

import java.io.File;
import java.io.IOException;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.DevLiquibaseContextProfile;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.governance.FakePdfUpload;
import org.bdinetwork.asr.governance.TermsAndConditionsService;
import org.bdinetwork.asr.governance.exceptions.DuplicateTermsAndConditionsVersionException;
import org.jboss.resteasy.reactive.multipart.FileUpload;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import static org.assertj.core.api.Assertions.assertThatExceptionOfType;

import io.quarkus.test.junit.QuarkusMock;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;

/// Proves `update()`'s flush-time catch handles the race condition (COMP-545): when a real concurrent rename would make
/// the pre-check blind, the unique index's constraint violation is caught and mapped to a 409.
@QuarkusTest
@Tag("requires-database")
@TestProfile(DevLiquibaseContextProfile.class)
class TermsAndConditionsServiceRenameRaceTest {

    @Inject
    TermsAndConditionsService service;

    @SuppressWarnings("NullAway.Init") // JUnit injects @TempDir before each test
    @TempDir
    File tempDir;

    @Test
    void update_racingRenameOntoDuplicate_throwsDuplicateException() throws IOException {
        QuarkusMock.installMockForType(new RaceOpenTermsAndConditionsRepository(), TermsAndConditionsRepository.class);
        var actor = new Actor(UUID.randomUUID());
        var first = service.create(actor, "race-rename-src.1.0.0", "en", fakePdfUpload("first.pdf"));

        // The dev seed already carries version '2.0.0' for locale 'en'; the race-open repository makes the
        // pre-check in update() blind to it, so it hits the unique index at flush.
        var duplicateVersion = "2.0.0";

        assertThatExceptionOfType(DuplicateTermsAndConditionsVersionException.class)
                .isThrownBy(() -> service.update(first.id(), duplicateVersion));
    }

    private FileUpload fakePdfUpload(String fileName) throws IOException {
        return FakePdfUpload.writtenTo(tempDir, fileName);
    }
}
