package org.bdinetwork.asr.onboarding;

import java.util.List;

import jakarta.inject.Singleton;

import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.marketplace.asr.onboarding.NlEuidEnricher;

/// Test-only [SubmissionEnricher] for the sentinel Intake Country `QW` (COMP-192, reshaped by ADR-00030, step-owned by
/// COMP-308), used by [MultiEnricherRunIT] alongside [FlakyQwReviewEnricher] to prove trigger-family routing and
/// cross-family isolation: its single composed step deterministically derives one EUID from the request's source
/// identifier, so its first run lands Evidence and every re-run derives the SAME value — an idempotent gatekeeper no-op
/// (TDR-CORE-0008 B3 same-value branch). The step writes the derivation back through the core-owned
/// [OnboardingRequestWriter] (COMP-308). `QW` is claimed by no other test and no real evaluator, so it stays invisible
/// elsewhere despite global CDI discovery.
@Singleton
public class SteadyQwSubmissionEnricher implements SubmissionEnricher {

    static final String SENTINEL_COUNTRY = "QW";
    static final SchemeUri EUID_SCHEME = new SchemeUri("urn:bdi:legal-id:euid");
    static final SchemeUri SOURCE_SCHEME = new SchemeUri("urn:iso6523:0106");

    private final List<EnrichmentStep<?>> steps;

    SteadyQwSubmissionEnricher(OnboardingRequestWriter requestWriter) {
        this.steps = List.of(new SteadyStep(requestWriter));
    }

    /// The EUID this enricher derives for a request whose source identifier carries `sourceNumber` — deterministic per
    /// request, unique across seeded requests.
    static IdentifierUri steadyEuidFor(String sourceNumber) {
        return new IdentifierUri(EUID_SCHEME, "QW." + sourceNumber);
    }

    @Override
    public String getName() {
        return "SteadyQwSubmissionEnricher";
    }

    @Override
    public boolean supports(String intakeCountry) {
        return SENTINEL_COUNTRY.equals(intakeCountry);
    }

    @Override
    public List<EnrichmentStep<?>> steps() {
        return steps;
    }

    /// The steady step: derives the deterministic EUID from the SOURCE-scheme identifier and writes it back.
    private static final class SteadyStep implements EnrichmentStep<DerivedIdentifier> {

        private final OnboardingRequestWriter requestWriter;

        private SteadyStep(OnboardingRequestWriter requestWriter) {
            this.requestWriter = requestWriter;
        }

        @Override
        public String getName() {
            return "SteadyQwStep";
        }

        @Override
        public EnrichmentResult<DerivedIdentifier> enrich(EnrichmentView request) {
            // Select the SOURCE-scheme identifier explicitly (the NlKvkEnricher idiom) — never `getFirst()`: after the
            // first run the collection also holds the derived EUID and Hibernate bag order is nondeterministic, so a
            // re-run picking the EUID row would derive a *different* value and the gatekeeper would legally overwrite
            // the earlier unverified derivation, breaking the idempotency this stub exists to prove.
            var source = request.identifiersUnder(SOURCE_SCHEME).getFirst();
            return new EnrichmentResult<>(List
                    .of(new DerivedIdentifier(steadyEuidFor(source.value()), source,
                            NlEuidEnricher.EVIDENCE_TYPE)));
        }

        @Override
        public void write(List<DerivedIdentifier> survivors, OnboardingRequest request) {
            for (var derived : survivors) {
                requestWriter.writeIdentifier(request, derived.identifier(), derived.source(), derived.evidenceType(),
                        derived.note());
            }
        }
    }
}
