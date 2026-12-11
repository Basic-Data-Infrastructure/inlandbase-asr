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

/// Plain POJO unit test of the Submission NL EUID enricher (ADR-00026, step-owned by COMP-308): it derives
/// `NLNHR.<kvk>` under the BDI EUID scheme from the stored ISO 6523 `0106` (KvK) value as an additional identifier,
/// leaving the national identifier intact (pure offline concatenation, research asset §2 — no lookup, no network), and
/// since COMP-308 its own [NlEuidEnricher#write] persists that derivation through the new-fact writer.
class NlEuidEnricherTest {

    private static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");
    private static final SchemeUri EUID = new SchemeUri("urn:bdi:legal-id:euid");

    private final RecordingRequestWriter requestWriter = new RecordingRequestWriter();
    private final NlEuidEnricher enricher = new NlEuidEnricher(requestWriter);

    @Test
    void enrich_derivesEuidWithLiteralDotUnderEuidScheme() {
        var result = enricher.enrich(EnrichmentView.of(requestWith(new IdentifierUri(KVK, "68750110"))));

        assertThat(result.facts()).singleElement().satisfies(derived -> {
            assertThat(derived.identifier()).isEqualTo(new IdentifierUri(EUID, "NLNHR.68750110"));
            assertThat(derived.source()).isEqualTo(new IdentifierUri(KVK, "68750110"));
            assertThat(derived.evidenceType()).isEqualTo(NlEuidEnricher.EVIDENCE_TYPE);
        });
    }

    @Test
    void enrich_noKvkIdentifier_derivesNothing() {
        var result = enricher.enrich(
                EnrichmentView.of(requestWith(new IdentifierUri(new SchemeUri("urn:iso6523:0208"), "0439291125"))));

        assertThat(result.facts()).isEmpty();
    }

    /// COMP-267: every KvK source mints its own EUID (no findFirst) — N matching sources yield N derivations, in
    /// request order — since a downstream guard, not the enricher, owns any one-value-per-company narrowing.
    @Test
    void enrich_multipleKvkIdentifiers_derivesEuidPerSourceInRequestOrder() {
        var result = enricher
                .enrich(EnrichmentView
                        .of(requestWith(new IdentifierUri(KVK, "68750110"), new IdentifierUri(KVK, "90004760"))));

        assertThat(result.facts()).extracting(DerivedIdentifier::identifier)
                .containsExactly(new IdentifierUri(EUID, "NLNHR.68750110"), new IdentifierUri(EUID, "NLNHR.90004760"));
    }

    /// COMP-308 write-back: the step persists each derived EUID through its own new-fact writer, in processing order.
    @Test
    void write_persistsEachDerivedEuidThroughTheNewFactWriter() {
        var request = requestWith(new IdentifierUri(KVK, "68750110"), new IdentifierUri(KVK, "90004760"));
        var result = enricher.enrich(EnrichmentView.of(request));

        enricher.write(result.facts(), request);

        assertThat(requestWriter.written).extracting(RecordingRequestWriter.Written::identifier)
                .containsExactly(new IdentifierUri(EUID, "NLNHR.68750110"), new IdentifierUri(EUID, "NLNHR.90004760"));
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
