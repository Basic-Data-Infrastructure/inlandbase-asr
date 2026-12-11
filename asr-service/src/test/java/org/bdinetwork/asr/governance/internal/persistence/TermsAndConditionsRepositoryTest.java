package org.bdinetwork.asr.governance.internal.persistence;

import jakarta.inject.Inject;

import org.bdinetwork.asr.DevLiquibaseContextProfile;
import org.bdinetwork.asr.governance.entity.TermsAndConditions;
import org.bdinetwork.asr.onboarding.OnboardingFixtures;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.quarkus.test.TestTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;

@QuarkusTest
@Tag("requires-database")
@TestProfile(DevLiquibaseContextProfile.class)
class TermsAndConditionsRepositoryTest {

    @Inject
    TermsAndConditionsRepository repository;

    @Inject
    OnboardingFixtures fixtures;

    @BeforeEach
    void setUp() {
        fixtures.deleteAllOnboardingData();
        repository.getEntityManager().clear();
    }

    @Test
    @TestTransaction
    void findCurrent_returnsTheActiveVersion() {
        // Given the dev seed has version 2.0.0 as current for 'en'
        var current = repository.findCurrent("en");

        assertThat(current).isPresent();
        assertThat(current.get().version).isEqualTo("2.0.0");
        assertThat(current.get().locale).isEqualTo("en");
        assertThat(current.get().isCurrent).isTrue();
    }

    @Test
    @TestTransaction
    void findCurrent_perLocale_returnsCorrectVersion() {
        // NL version
        var nl = repository.findCurrent("nl");
        assertThat(nl).isPresent();
        assertThat(nl.get().locale).isEqualTo("nl");

        // DE version
        var de = repository.findCurrent("de");
        assertThat(de).isPresent();
        assertThat(de.get().locale).isEqualTo("de");
    }

    @Test
    @TestTransaction
    void enforceUniqueness_preventsMultipleCurrentVersionsPerLocale() {
        // Given we already have a current version (2.0.0 from seed) for 'en'

        // When we try to add another current version for 'en'
        var tc = new TermsAndConditions();
        tc.version = "3.0.0";
        tc.locale = "en";
        tc.isCurrent = true;
        tc.documentId = repository.findCurrent("en").get().documentId; // Reuse existing document for simplicity

        // Then it should fail at the database level
        assertThatThrownBy(() -> {
            repository.persistAndFlush(tc);
        }).hasRootCauseInstanceOf(org.postgresql.util.PSQLException.class)
                .hasStackTraceContaining("idx_terms_and_conditions_is_current_unique");
    }

    @Test
    @TestTransaction
    void enforceUniqueness_allowsDifferentCurrentVersionsPerLocale() {
        // Given we have current versions for 'en', 'nl', 'de'
        assertThat(repository.findCurrent("en")).isPresent();
        assertThat(repository.findCurrent("nl")).isPresent();
        assertThat(repository.findCurrent("de")).isPresent();
    }

    @Test
    @TestTransaction
    void existsByVersionAndLocale_forSeedVersion_returnsTrue() {
        assertThat(repository.existsByVersionAndLocale("2.0.0", "en")).isTrue();
        assertThat(repository.existsByVersionAndLocale("no-such-version", "en")).isFalse();
    }

    @Test
    @TestTransaction
    void enforceUniqueVersionLocale_preventsDuplicateVersionForSameLocale() {
        // Given the seed already has version 2.0.0 for 'en'
        var tc = new TermsAndConditions();
        tc.version = "2.0.0";
        tc.locale = "en";
        tc.isCurrent = false;
        tc.documentId = repository.findCurrent("en").get().documentId;

        assertThatThrownBy(() -> repository.persistAndFlush(tc))
                .hasRootCauseInstanceOf(org.postgresql.util.PSQLException.class)
                .hasStackTraceContaining("idx_terms_and_conditions_version_locale_unique");
    }

    @Test
    @TestTransaction
    void enforceUniqueVersionLocale_allowsSameVersionForDifferentLocale() {
        // The seed already carries version 2.0.0 for 'en', 'nl' and 'de' distinctly, so this invariant already
        // holds for the seed data; assert it explicitly for a fresh pair of locales too.
        var documentId = repository.findCurrent("en").get().documentId;

        var a = new TermsAndConditions();
        a.version = "9.9.9-locale-test";
        a.locale = "test-locale-a";
        a.isCurrent = false;
        a.documentId = documentId;
        repository.persistAndFlush(a);

        var b = new TermsAndConditions();
        b.version = "9.9.9-locale-test";
        b.locale = "test-locale-b";
        b.isCurrent = false;
        b.documentId = documentId;
        repository.persistAndFlush(b);

        assertThat(repository.existsByVersionAndLocale("9.9.9-locale-test", "test-locale-a")).isTrue();
        assertThat(repository.existsByVersionAndLocale("9.9.9-locale-test", "test-locale-b")).isTrue();
    }

    @Test
    @TestTransaction
    void metaFields_arePopulated() {
        var current = repository.findCurrent("en").get();

        assertThat(current.createdAt).isNotNull();
        assertThat(current.deleted).isFalse();
    }
}
