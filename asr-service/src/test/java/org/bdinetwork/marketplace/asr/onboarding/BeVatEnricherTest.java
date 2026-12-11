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
import static org.assertj.core.api.Assertions.assertThatNoException;

/// Plain POJO unit test of the Submission BE VAT enricher (ADR-00026, step-owned by COMP-308): it derives `BE<10
/// digits>` under the BDI VAT scheme from the stored ISO 6523 `0208` (KBO/BCE) value as an additional identifier — the
/// Belgian VAT number *is* the enterprise number (KBO research quirk 3), so the transform is pure offline concatenation.
/// Unlike the EUID sibling it validates the mod-97 check digits first (research quirk 5: shape-validation alone lets
/// typos through), and a failing number derives nothing without failing the run. Since COMP-308 its own
/// [BeVatEnricher#write] persists the derivation through the new-fact writer.
class BeVatEnricherTest {

    private static final SchemeUri KBO = new SchemeUri("urn:iso6523:0208");
    private static final SchemeUri VAT = new SchemeUri("urn:bdi:legal-id:vat");

    private final RecordingRequestWriter requestWriter = new RecordingRequestWriter();
    private final BeVatEnricher enricher = new BeVatEnricher(requestWriter);

    @Test
    void enrich_validKbo_derivesVatUnderVatScheme() {
        // 0439291125: 97 - (04392911 mod 97) = 97 - 72 = 25 — the known-good worked example from kbo-api-research.
        var result = enricher.enrich(EnrichmentView.of(requestWith(new IdentifierUri(KBO, "0439291125"))));

        assertThat(result.facts()).singleElement().satisfies(derived -> {
            assertThat(derived.identifier()).isEqualTo(new IdentifierUri(VAT, "BE0439291125"));
            assertThat(derived.source()).isEqualTo(new IdentifierUri(KBO, "0439291125"));
            assertThat(derived.evidenceType()).isEqualTo(BeVatEnricher.EVIDENCE_TYPE);
        });
    }

    /// Research quirk 5: a typo can pass the shape check, so a wrong check digit must derive nothing — and must not
    /// throw, because a failing Submission enricher would otherwise break the whole submit/resubmit trigger.
    @Test
    void enrich_kboFailingMod97_derivesNothingAndDoesNotThrow() {
        var request = requestWith(new IdentifierUri(KBO, "0439291124"));

        assertThatNoException().isThrownBy(() -> enricher.enrich(EnrichmentView.of(request)));
        assertThat(enricher.enrich(EnrichmentView.of(request)).facts()).isEmpty();
    }

    /// 0314595873 shape-validates (`0` + 9 digits) but its check digits fail mod-97 (expected 43) — exactly the class
    /// of value the old Poort8 KboService would have let through.
    @Test
    void enrich_shapeValidButWrongCheckDigits_derivesNothing() {
        assertThat(enricher.enrich(EnrichmentView.of(requestWith(new IdentifierUri(KBO, "0314595873")))).facts())
                .isEmpty();
    }

    @Test
    void enrich_kboNotTenDigits_derivesNothing() {
        assertThat(enricher.enrich(EnrichmentView.of(requestWith(new IdentifierUri(KBO, "68750110")))).facts())
                .isEmpty();
    }

    @Test
    void enrich_noKboIdentifier_derivesNothing() {
        var result = enricher.enrich(
                EnrichmentView.of(requestWith(new IdentifierUri(new SchemeUri("urn:iso6523:0106"), "68750110"))));

        assertThat(result.facts()).isEmpty();
    }

    /// COMP-267: every mod-97-valid KBO source mints its own VAT (no findFirst) — N valid sources yield N derivations,
    /// in request order — since a downstream guard, not the enricher, owns any one-value-per-company narrowing.
    @Test
    void enrich_multipleValidKbo_derivesVatPerSourceInRequestOrder() {
        var result = enricher
                .enrich(EnrichmentView
                        .of(requestWith(new IdentifierUri(KBO, "0439291125"), new IdentifierUri(KBO, "0417497106"))));

        assertThat(result.facts()).extracting(DerivedIdentifier::identifier)
                .containsExactly(new IdentifierUri(VAT, "BE0439291125"), new IdentifierUri(VAT, "BE0417497106"));
    }

    /// COMP-267: the mod-97 filter still applies per source — a valid and an invalid KBO together yield exactly the one
    /// VAT for the valid number, and no throw.
    @Test
    void enrich_validAndInvalidKbo_derivesOnlyForTheValidOne() {
        var result = enricher
                .enrich(EnrichmentView
                        .of(requestWith(new IdentifierUri(KBO, "0439291124"), new IdentifierUri(KBO, "0439291125"))));

        assertThat(result.facts()).extracting(DerivedIdentifier::identifier)
                .containsExactly(new IdentifierUri(VAT, "BE0439291125"));
    }

    /// COMP-308 write-back: the step persists each derived VAT identifier through its own new-fact writer.
    @Test
    void write_persistsDerivedVatThroughTheNewFactWriter() {
        var request = requestWith(new IdentifierUri(KBO, "0439291125"));
        var result = enricher.enrich(EnrichmentView.of(request));

        enricher.write(result.facts(), request);

        assertThat(requestWriter.written).extracting(RecordingRequestWriter.Written::identifier)
                .containsExactly(new IdentifierUri(VAT, "BE0439291125"));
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
