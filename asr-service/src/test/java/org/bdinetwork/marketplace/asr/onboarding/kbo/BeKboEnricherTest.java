package org.bdinetwork.marketplace.asr.onboarding.kbo;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;

import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.RegisterFacts;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.EnrichmentView;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.marketplace.asr.onboarding.RegisterExtractArchival.ReasonCode;
import org.bdinetwork.marketplace.asr.onboarding.WriteBackDoubles.RecordingEvidenceWriter;
import org.bdinetwork.marketplace.asr.onboarding.WriteBackDoubles.RecordingRegisterExtracts;
import org.bdinetwork.marketplace.asr.onboarding.WriteBackDoubles.RecordingRequestWriter;
import org.bdinetwork.marketplace.asr.onboarding.kbo.EnterpriseSnapshot.Denomination;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain POJO unit test of [BeKboEnricher] (TDR-MARKETPLACE-0097, step-owned) against a counting fake CBE client: the
/// enterprise snapshot maps into register facts carrying the first `001` denomination as the official name and **every**
/// other denomination as an alternative name (so `register.name-match` compares against all of them), a request without
/// a KBO identifier costs nothing, and `enrich()` spends **exactly one** paid call — the one-call invariant
/// TDR-CORE-0008 A2 hangs on. Its own [BeKboEnricher#write] archives the register facts (it derives no
/// additional identifier).
class BeKboEnricherTest {

    private static final SchemeUri KBO = new SchemeUri("urn:iso6523:0208");

    private final AtomicInteger calls = new AtomicInteger();
    private final RecordingRequestWriter requestWriter = new RecordingRequestWriter();
    private final RecordingEvidenceWriter evidenceWriter = new RecordingEvidenceWriter();
    private final RecordingRegisterExtracts registerExtracts = new RecordingRegisterExtracts();

    @Test
    void enrich_mapsSnapshotToRegisterFactsWithEveryAlternativeName() {
        var enricher = enricher(new EnterpriseSnapshot("0314595348",
                List.of(new Denomination("001", "nl", "Federale Overheidsdienst Economie"),
                        new Denomination("001", "fr", "Service public fédéral Economie"),
                        new Denomination("002", "nl", "FOD Economie"), new Denomination("003", "fr", "SPF Economie")),
                "Vooruitgangsstraat 50, 1210 Sint-Joost-ten-Node", null, null, null));

        var result = enricher.enrich(EnrichmentView.of(requestWithKbo("0314595348")));

        // Exactly one fact, and it is register facts: the step's EnrichmentStep<RegisterFacts> type already rules out a
        // derived identifier, so only the count still needs asserting.
        assertThat(result.facts()).singleElement().satisfies(facts -> {
            assertThat(facts.source()).isEqualTo(new IdentifierUri(KBO, "0314595348"));
            assertThat(facts.officialName()).isEqualTo("Federale Overheidsdienst Economie");
            assertThat(facts.alternativeNames()).containsExactly("Service public fédéral Economie", "FOD Economie",
                    "SPF Economie");
            assertThat(facts.address()).isEqualTo("Vooruitgangsstraat 50, 1210 Sint-Joost-ten-Node");
            assertThat(facts.registrationEndDate()).isNull();
        });
    }

    /// A discontinued enterprise carries its cessation date as the deregistration fact `register.active` fails on.
    @Test
    void enrich_discontinuedEnterprise_mapsCessationDateToRegistrationEndDate() {
        var enricher = enricher(new EnterpriseSnapshot("0439291125",
                List.of(new Denomination("001", "nl", "Gestopte Onderneming")), null, LocalDate.of(2011, 3, 23), null,
                null));

        var result = enricher.enrich(EnrichmentView.of(requestWithKbo("0439291125")));

        assertThat(result.facts().getFirst().registrationEndDate()).isEqualTo(LocalDate.of(2011, 3, 23));
    }

    /// The register's legal form and registration start date reach the extract, so the admin sees them the way a KvK
    /// extract shows them.
    @Test
    void enrich_carriesLegalFormAndStartDateIntoRegisterFacts() {
        var enricher = enricher(new EnterpriseSnapshot("0439291125",
                List.of(new Denomination("001", "nl", "Contargo Road Logistics Belgium")),
                "Noorderlaan 139, 2030 Antwerpen",
                null, "Besloten Vennootschap", LocalDate.of(1989, 12, 14)));

        var result = enricher.enrich(EnrichmentView.of(requestWithKbo("0439291125")));

        assertThat(result.facts().getFirst()).satisfies(facts -> {
            assertThat(facts.legalForm()).isEqualTo("Besloten Vennootschap");
            assertThat(facts.registrationStartDate()).isEqualTo(LocalDate.of(1989, 12, 14));
        });
    }

    /// A found, still-active enterprise with no denomination is archived without an official name rather than thrown: a
    /// throw would archive nothing, so every later trigger would spend the paid calls again and fail again.
    @Test
    void enrich_foundEnterpriseWithoutDenomination_archivesWithoutOfficialName() {
        var enricher = enricher(new EnterpriseSnapshot("0439291125", List.of(), "Noorderlaan 139, 2030 Antwerpen", null,
                "Besloten Vennootschap", LocalDate.of(1989, 12, 14)));

        var result = enricher.enrich(EnrichmentView.of(requestWithKbo("0439291125")));

        assertThat(result.facts().getFirst()).satisfies(facts -> {
            assertThat(facts.entryFound()).isTrue();
            assertThat(facts.officialName()).isNull();
            assertThat(facts.legalForm()).isEqualTo("Besloten Vennootschap");
        });
    }

    /// A discontinued enterprise whose names the register no longer returns still lands as an extract: its cessation
    /// date is what `register.active` fails on, so the run must not throw it away with the missing name.
    @Test
    void enrich_discontinuedEnterpriseWithoutDenomination_keepsCessationDateAndNullName() {
        var enricher = enricher(new EnterpriseSnapshot("0439291125", List.of(), "Noorderlaan 139, 2030 Antwerpen",
                LocalDate.of(2011, 3, 23), "Besloten Vennootschap", LocalDate.of(1989, 12, 14)));

        var result = enricher.enrich(EnrichmentView.of(requestWithKbo("0439291125")));

        assertThat(result.facts().getFirst()).satisfies(facts -> {
            assertThat(facts.entryFound()).isTrue();
            assertThat(facts.officialName()).isNull();
            assertThat(facts.alternativeNames()).isEmpty();
            assertThat(facts.registrationEndDate()).isEqualTo(LocalDate.of(2011, 3, 23));
            assertThat(facts.address()).isEqualTo("Noorderlaan 139, 2030 Antwerpen");
        });
    }

    /// No KBO identifier on the request: nothing to consult, and — crucially — no paid call is spent.
    @Test
    void enrich_requestWithoutKboIdentifier_emptyAndNoPaidCall() {
        var enricher = enricher(new EnterpriseSnapshot("0", List.of(), null, null, null, null));

        var result = enricher.enrich(EnrichmentView.of(new OnboardingRequest()));

        assertThat(result.isEmpty()).isTrue();
        assertThat(calls).hasValue(0);
    }

    /// The one-call invariant (TDR-CORE-0008 A2): one `enrich()` = exactly one CBE invocation.
    @Test
    void enrich_spendsExactlyOneCbeCall() {
        var enricher = enricher(new EnterpriseSnapshot("0314595348",
                List.of(new Denomination("001", "nl", "Whatever BV")), null, null, null, null));

        enricher.enrich(EnrichmentView.of(requestWithKbo("0314595348")));

        assertThat(calls).hasValue(1);
    }

    /// COMP-308 write-back: the step archives the register facts (a base `RegisterExtract` Evidence row plus the
    /// specialised satellite) and derives no additional identifier, so the new-fact writer stays untouched.
    @Test
    void write_archivesRegisterFactsAndDerivesNoIdentifier() {
        var enricher = enricher(new EnterpriseSnapshot("0314595348",
                List.of(new Denomination("001", "nl", "Whatever BV")), null, null, null, null));
        var request = requestWithKbo("0314595348");
        var result = enricher.enrich(EnrichmentView.of(request));

        enricher.write(result.facts(), request);

        assertThat(requestWriter.written).isEmpty();
        assertThat(evidenceWriter.appended).singleElement()
                .satisfies(evidence -> {
                    assertThat(evidence.type()).isEqualTo(EvidenceTypes.REGISTER_EXTRACT);
                    assertThat(evidence.reason()).isNull();
                    assertThat(evidence.reasonCode()).isNull();
                });
        assertThat(registerExtracts.recorded).extracting(RegisterFacts::officialName).containsExactly("Whatever BV");
    }

    @Test
    void write_negativeRegisterFacts_recordsReasonAndRejectedStatus() {
        var enricher = enricher(null);
        var request = requestWithKbo("0314595348");
        var result = enricher.enrich(EnrichmentView.of(request));

        enricher.write(result.facts(), request);

        assertThat(evidenceWriter.appended).singleElement().satisfies(evidence -> {
            assertThat(evidence.type()).isEqualTo(EvidenceTypes.REGISTER_EXTRACT);
            assertThat(evidence.validationStatus()).isEqualTo(Evidence.Status.Rejected);
            assertThat(evidence.reasonCode()).isEqualTo(ReasonCode.NotFoundInRegister.name());
            assertThat(evidence.reason()).isEqualTo(ReasonCode.NotFoundInRegister.reason());
        });
    }

    @Test
    void enrich_onNotFound_returnsNegativeRegisterFacts() {
        var enricher = enricher(null);

        var result = enricher.enrich(EnrichmentView.of(requestWithKbo("0314595348")));

        assertThat(result.facts()).singleElement().satisfies(facts -> {
            assertThat(facts.source()).isEqualTo(new IdentifierUri(KBO, "0314595348"));
            assertThat(facts.entryFound()).isFalse();
            assertThat(facts.officialName()).isNull();
        });
    }

    private BeKboEnricher enricher(@Nullable EnterpriseSnapshot canned) {
        return new BeKboEnricher(enterpriseNumber -> {
            calls.incrementAndGet();
            return Optional.ofNullable(canned);
        }, requestWriter, evidenceWriter, registerExtracts);
    }

    private static OnboardingRequest requestWithKbo(String kboNumber) {
        var request = new OnboardingRequest();
        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(KBO, kboNumber);
        request.addIdentifier(identifier);
        return request;
    }
}
