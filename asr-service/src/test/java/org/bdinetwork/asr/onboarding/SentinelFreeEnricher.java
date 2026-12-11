package org.bdinetwork.asr.onboarding;

import java.util.List;

import jakarta.inject.Singleton;

import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.marketplace.asr.onboarding.NlEuidEnricher;

/// Test-only [SubmissionEnricher] used by [OnboardingEnrichmentTriggerTest] to observe that the submit&rarr;draft
/// Enrichment Run actually fires on the submit and resubmit triggers (ADR-00026, reshaped by ADR-00030, step-owned by
/// COMP-308). It supports only the **sentinel** Intake Country `QX` — a code no other test uses and no real NL/BE/DE
/// evaluator claims — so it is invisible to every other DB-backed test even though CDI discovers it globally. Its single
/// composed step mints a fixed EUID under a new scheme, so the verified-identifier gatekeeper always admits it, and the
/// step writes it back through the core-owned [OnboardingRequestWriter] (COMP-308: the step both derives and persists).
@Singleton
public class SentinelFreeEnricher implements SubmissionEnricher {

    static final String SENTINEL_COUNTRY = "QX";
    static final IdentifierUri SENTINEL_EUID = new IdentifierUri(new SchemeUri("urn:bdi:legal-id:euid"), "QX.SENTINEL");
    static final IdentifierUri SENTINEL_SOURCE = new IdentifierUri(new SchemeUri("urn:iso6523:0106"), "QX.SOURCE");

    private final List<EnrichmentStep<?>> steps;

    SentinelFreeEnricher(OnboardingRequestWriter requestWriter) {
        this.steps = List.of(new SentinelStep(requestWriter));
    }

    @Override
    public String getName() {
        return "SentinelFreeEnricher";
    }

    @Override
    public boolean supports(String intakeCountry) {
        return SENTINEL_COUNTRY.equals(intakeCountry);
    }

    @Override
    public List<EnrichmentStep<?>> steps() {
        return steps;
    }

    /// The sentinel step: derives the fixed EUID and writes it back through the core-owned new-fact writer.
    private static final class SentinelStep implements EnrichmentStep<DerivedIdentifier> {

        private final OnboardingRequestWriter requestWriter;

        private SentinelStep(OnboardingRequestWriter requestWriter) {
            this.requestWriter = requestWriter;
        }

        @Override
        public String getName() {
            return "SentinelFreeStep";
        }

        @Override
        public EnrichmentResult<DerivedIdentifier> enrich(EnrichmentView request) {
            return new EnrichmentResult<>(
                    List.of(new DerivedIdentifier(SENTINEL_EUID, SENTINEL_SOURCE,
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
