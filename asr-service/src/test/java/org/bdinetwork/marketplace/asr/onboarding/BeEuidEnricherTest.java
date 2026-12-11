package org.bdinetwork.marketplace.asr.onboarding;

import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.DerivedIdentifier;
import org.bdinetwork.asr.onboarding.EnrichmentView;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.marketplace.asr.onboarding.WriteBackDoubles.RecordingRequestWriter;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain POJO unit test of the Submission BE EUID enricher (ADR-00026): it derives `BEKBOBCE.<4-3-3 dotted kbo>` under
/// the BDI EUID scheme from the stored ISO 6523 `0208` (KBO/BCE) value as an additional identifier (pure offline
/// formatting, research asset §2 — no lookup, no network), and its own [BeEuidEnricher#write] persists that derivation
/// through the new-fact writer.
class BeEuidEnricherTest {

    private static final SchemeUri KBO = new SchemeUri("urn:iso6523:0208");
    private static final SchemeUri EUID = new SchemeUri("urn:bdi:legal-id:euid");

    private final RecordingRequestWriter requestWriter = new RecordingRequestWriter();
    private final BeEuidEnricher enricher = new BeEuidEnricher(requestWriter);

    @Test
    void enrich_derivesEuidWithLiteralDotUnderEuidScheme() {
        var result = enricher.enrich(EnrichmentView.of(requestWith(new IdentifierUri(KBO, "0439291125"))));

        assertThat(result.facts()).singleElement().satisfies(derived -> {
            assertThat(derived.identifier()).isEqualTo(new IdentifierUri(EUID, "BEKBOBCE.0439.291.125"));
            assertThat(derived.source()).isEqualTo(new IdentifierUri(KBO, "0439291125"));
            assertThat(derived.evidenceType()).isEqualTo(BeEuidEnricher.EVIDENCE_TYPE);
        });
    }

    @Test
    void enrich_mintsDotted433Euid_forLeadingZeroAndLeadingOneNumbers() {
        var result = enricher.enrich(EnrichmentView
                .of(requestWith(new IdentifierUri(KBO, "0108000986"), new IdentifierUri(KBO, "1529158212"))));

        assertThat(result.facts()).extracting(DerivedIdentifier::identifier).containsExactly(
                new IdentifierUri(EUID, "BEKBOBCE.0108.000.986"), new IdentifierUri(EUID, "BEKBOBCE.1529.158.212"));
        assertThat(result.facts()).allSatisfy(
                derived -> assertThat(derived.identifier().value())
                        .matches("^BEKBOBCE\\.[01]\\d{3}\\.\\d{3}\\.\\d{3}$"));
        assertThat(result.facts()).extracting(DerivedIdentifier::source).containsExactly(
                new IdentifierUri(KBO, "0108000986"), new IdentifierUri(KBO, "1529158212"));
    }

    @Test
    void enrich_kboValueNotExactlyTenDigits_derivesNothing() {
        for (var value : new String[] { "010800098", "01080009861", "0108.000.986", "010800098X" }) {
            assertThat(enricher.enrich(EnrichmentView.of(requestWith(new IdentifierUri(KBO, value)))).facts()).as(value)
                    .isEmpty();
        }
    }

    @Test
    void enrich_tenDigitKboNotStartingWithZeroOrOne_derivesNothing() {
        assertThat(enricher.enrich(EnrichmentView.of(requestWith(new IdentifierUri(KBO, "2123456789")))).facts())
                .isEmpty();
    }

    @Test
    void enrich_noKboIdentifier_derivesNothing() {
        var result = enricher.enrich(
                EnrichmentView.of(requestWith(new IdentifierUri(new SchemeUri("urn:iso6523:0106"), "68750110"))));

        assertThat(result.facts()).isEmpty();
    }

    /// Every KBO source mints its own EUID (no findFirst) — N matching sources yield N derivations, in request order —
    /// since a downstream guard, not the enricher, owns any one-value-per-company narrowing.
    @Test
    void enrich_multipleKboIdentifiers_derivesEuidPerSourceInRequestOrder() {
        var result = enricher
                .enrich(EnrichmentView
                        .of(requestWith(new IdentifierUri(KBO, "0439291125"), new IdentifierUri(KBO, "0417497106"))));

        assertThat(result.facts()).extracting(DerivedIdentifier::identifier).containsExactly(
                new IdentifierUri(EUID, "BEKBOBCE.0439.291.125"), new IdentifierUri(EUID, "BEKBOBCE.0417.497.106"));
    }

    /// Write-back: the step persists each derived EUID through its own new-fact writer, in processing order.
    @Test
    void write_persistsEachDerivedEuidThroughTheNewFactWriter() {
        var request = requestWith(new IdentifierUri(KBO, "0439291125"), new IdentifierUri(KBO, "0417497106"));
        var result = enricher.enrich(EnrichmentView.of(request));

        enricher.write(result.facts(), request);

        assertThat(requestWriter.written).extracting(RecordingRequestWriter.Written::identifier).containsExactly(
                new IdentifierUri(EUID, "BEKBOBCE.0439.291.125"), new IdentifierUri(EUID, "BEKBOBCE.0417.497.106"));
    }

    private static OnboardingRequest requestWith(IdentifierUri... uris) {
        var request = new OnboardingRequest();
        for (var uri : uris) {
            var identifier = new LegalEntityIdentifier();
            identifier.identifierUri = uri;
            request.addIdentifier(identifier);
        }
        return request;
    }
}
