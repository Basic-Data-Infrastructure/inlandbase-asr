package org.bdinetwork.asr.attribute.internal;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.bdinetwork.asr.attribute.RegisterExtracts.RegisterView;
import org.bdinetwork.asr.attribute.RegisterFacts;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.RegisterExtract;
import org.bdinetwork.asr.attribute.internal.persistence.RegisterExtractRepository;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/// Plain POJO unit test of the [RegisterExtractsImpl] mapping against a fake repository: the multi-name register answer
/// (COMP-194 — Belgian denominations) round-trips through the persisted extract row, so the offline `register.*` checks
/// judge from ALL names the register returned, not just the first.
class RegisterExtractsImplTest {

    private final FakeRegisterExtractRepository repository = new FakeRegisterExtractRepository();
    private final RegisterExtractsImpl registerExtracts = new RegisterExtractsImpl(repository);

    private static final IdentifierUri KBO = new IdentifierUri(new SchemeUri("urn:iso6523:0208"), "0314595348");

    @Test
    void record_persistsAllAlternativeNames() {
        var facts = new RegisterFacts(KBO, "Federale Overheidsdienst Economie", "Vooruitgangsstraat 50, 1210 Brussel",
                null, List.of("Service public fédéral Economie", "FOD Economie"));

        registerExtracts.record(new Evidence(), facts);

        assertThat(repository.persisted).isNotNull();
        assertThat(repository.persisted.officialName).isEqualTo("Federale Overheidsdienst Economie");
    }

    @Test
    void recordAndExtractOf_roundTripsExtendedFields() {
        var startDate = java.time.LocalDate.of(2020, 1, 15);
        var endDate = java.time.LocalDate.of(2025, 12, 31);
        var facts = new RegisterFacts(
                KBO,
                "0314595348",
                "Acme Logistics BV",
                "Acme Logistics Statutair BV",
                "Besloten Vennootschap",
                "000012345678",
                "Main St 1, Amsterdam",
                startDate,
                endDate,
                List.of("Acme Express", "Acme Cargo"));

        registerExtracts.record(new Evidence(), facts);

        var view = registerExtracts.extractOf(new Evidence()).orElseThrow();
        assertThat(view.entryFound()).isTrue();
        assertThat(view.registrationNumber()).isEqualTo("0314595348");
        assertThat(view.officialName()).isEqualTo("Acme Logistics BV");
        assertThat(view.statutoryName()).isEqualTo("Acme Logistics Statutair BV");
        assertThat(view.legalForm()).isEqualTo("Besloten Vennootschap");
        assertThat(view.establishmentNumber()).isEqualTo("000012345678");
        assertThat(view.address()).isEqualTo("Main St 1, Amsterdam");
        assertThat(view.registrationStartDate()).isEqualTo(startDate);
        assertThat(view.registrationEndDate()).isEqualTo(endDate);
        assertThat(view.alternativeNames()).containsExactly("Acme Express", "Acme Cargo");
    }

    @Test
    void extractOf_roundTripsAlternativeNamesIntoTheView() {
        var facts = new RegisterFacts(KBO, "Federale Overheidsdienst Economie", null, null,
                List.of("Service public fédéral Economie", "FOD Economie"));
        registerExtracts.record(new Evidence(), facts);

        var view = registerExtracts.extractOf(new Evidence()).orElseThrow();

        assertThat(view.officialName()).isEqualTo("Federale Overheidsdienst Economie");
        assertThat(view.alternativeNames()).containsExactly("Service public fédéral Economie", "FOD Economie");
    }

    /// The single-name shape of every KVK extract: no alternative names, an empty list in the view.
    @Test
    void extractOf_singleNameExtract_emptyAlternativeNames() {
        registerExtracts.record(new Evidence(), new RegisterFacts(KBO, "Test BV Donald", null, null));

        var view = registerExtracts.extractOf(new Evidence()).orElseThrow();

        assertThat(view.alternativeNames()).isEmpty();
    }

    @Test
    void extractOf_negativeExtract_roundTripsEntryFoundFalse() {
        registerExtracts.record(new Evidence(), RegisterFacts.notFound(KBO));

        var view = registerExtracts.extractOf(new Evidence()).orElseThrow();

        assertThat(view.entryFound()).isFalse();
        assertThat(view.officialName()).isNull();
        assertThat(view.address()).isNull();
        assertThat(view.registrationEndDate()).isNull();
        assertThat(view.alternativeNames()).isEmpty();
    }

    @Test
    @DisplayName("extract read inside prefetch -> from batch")
    void extractOf_insideAPrefetch_answersFromTheBatch() {
        var evidence = evidence();
        repository.batched = List.of(registerExtract(evidence, "Batched BV"));

        var view = registerExtracts.withPrefetched(List.of(evidence), () -> registerExtracts.extractOf(evidence));

        assertThat(view).map(RegisterView::officialName).contains("Batched BV");
    }

    @Test
    @DisplayName("extract read after prefetch -> database again")
    void extractOf_afterThePrefetchReturns_readsTheDatabaseAgain() {
        var evidence = evidence();
        repository.batched = List.of(registerExtract(evidence, "Batched BV"));
        registerExtracts.withPrefetched(List.of(evidence), () -> registerExtracts.extractOf(evidence));

        assertThat(registerExtracts.extractOf(evidence)).isEmpty();
    }

    @Test
    @DisplayName("extract read after prefetch body threw -> database again")
    void extractOf_afterThePrefetchBodyThrew_readsTheDatabaseAgain() {
        var evidence = evidence();
        repository.batched = List.of(registerExtract(evidence, "Batched BV"));

        assertThatThrownBy(() -> registerExtracts.withPrefetched(List.of(evidence), () -> {
            throw new IllegalStateException("row mapping failed");
        })).hasMessage("row mapping failed");

        assertThat(registerExtracts.extractOf(evidence)).isEmpty();
    }

    private static Evidence evidence() {
        var evidence = new Evidence();
        evidence.id = UUID.randomUUID();
        return evidence;
    }

    private static RegisterExtract registerExtract(Evidence evidence, String officialName) {
        var extract = new RegisterExtract();
        extract.evidence = evidence;
        extract.entryFound = true;
        extract.officialName = officialName;
        return extract;
    }

    /// Fake repository: captures the persisted extract and serves it back for any evidence, and `batched` to a
    /// batch read.
    private static final class FakeRegisterExtractRepository extends RegisterExtractRepository {

        @Nullable
        RegisterExtract persisted;

        List<RegisterExtract> batched = List.of();

        @Override
        public List<RegisterExtract> findByEvidences(Collection<Evidence> evidences) {
            return batched;
        }

        @Override
        public void persist(RegisterExtract extract) {
            persisted = extract;
        }

        @Override
        public Optional<RegisterExtract> findByEvidence(Evidence evidence) {
            return Optional.ofNullable(persisted);
        }

        @Override
        public Optional<RegisterExtract> findByEvidenceId(UUID evidenceId) {
            return Optional.ofNullable(persisted);
        }
    }
}
