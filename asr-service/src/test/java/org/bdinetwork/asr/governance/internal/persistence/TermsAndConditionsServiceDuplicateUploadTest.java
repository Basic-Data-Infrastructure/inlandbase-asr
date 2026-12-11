package org.bdinetwork.asr.governance.internal.persistence;

import java.io.File;
import java.io.IOException;
import java.util.UUID;
import java.util.concurrent.Callable;

import jakarta.enterprise.inject.Instance;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

import org.bdinetwork.asr.DevLiquibaseContextProfile;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.governance.FakePdfUpload;
import org.bdinetwork.asr.governance.TermsAndConditionsService;
import org.bdinetwork.asr.governance.exceptions.DuplicateTermsAndConditionsVersionException;
import org.jboss.resteasy.reactive.multipart.FileUpload;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusMock;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;

/// Proves the flush-time half of the duplicate-(version, locale) guard: [RaceOpenTermsAndConditionsRepository] opens
/// the same check-then-insert window a real second uploader would race into, so the unique index's constraint violation
/// is the only thing left standing between the create call and a 500.
@QuarkusTest
@Tag("requires-database")
@TestProfile(DevLiquibaseContextProfile.class)
class TermsAndConditionsServiceDuplicateUploadTest {

    @Inject
    TermsAndConditionsService service;

    @Inject
    TermsAndConditionsRepository repository;

    @Inject
    Instance<EntityManager> entityManager;

    @SuppressWarnings("NullAway.Init") // JUnit injects @TempDir before each test
    @TempDir
    File tempDir;

    @Test
    void create_racingDuplicate_throwsDuplicateException_andPersistsNothing() throws IOException {
        QuarkusMock.installMockForType(new RaceOpenTermsAndConditionsRepository(), TermsAndConditionsRepository.class);
        // The dev seed already carries version '2.0.0' as current for locale 'en' (see DevSeedFixture); the
        // race-open repository makes the pre-check blind to it, same as a real concurrent uploader would.
        var version = "2.0.0";
        var locale = "en";
        var actor = new Actor(UUID.randomUUID());
        var upload = fakePdfUpload("race-duplicate.pdf");

        Long termsCountBefore = countInNewTransaction(repository::count);
        var documentCountBefore = countRows("document");
        var blobCountBefore = countRows("document_blob");

        assertThatThrownBy(() -> service.create(actor, version, locale, upload))
                .isInstanceOf(DuplicateTermsAndConditionsVersionException.class);

        Long termsCountAfter = countInNewTransaction(repository::count);
        assertThat(termsCountAfter).isEqualTo(termsCountBefore);
        assertThat(countRows("document")).isEqualTo(documentCountBefore);
        assertThat(countRows("document_blob")).isEqualTo(blobCountBefore);
    }

    /// Counts a table by name, in its own transaction: the create call above rolled its own transaction back on the
    /// flush failure, so this must not share it.
    private long countRows(String table) {
        return countInNewTransaction(
                () -> ((Number) entityManager.get().createNativeQuery("select count(*) from " + table)
                        .getSingleResult()).longValue());
    }

    private static <T> T countInNewTransaction(Callable<T> query) {
        return QuarkusTransaction.requiringNew().call(query);
    }

    private FileUpload fakePdfUpload(String fileName) throws IOException {
        return FakePdfUpload.writtenTo(tempDir, fileName);
    }
}
