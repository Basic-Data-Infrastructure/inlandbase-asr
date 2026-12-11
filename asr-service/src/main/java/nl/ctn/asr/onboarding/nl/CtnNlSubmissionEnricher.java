package nl.ctn.asr.onboarding.nl;

import java.util.List;

import jakarta.inject.Singleton;

import org.bdinetwork.asr.onboarding.EnrichmentStep;
import org.bdinetwork.asr.onboarding.SubmissionEnricher;
import org.bdinetwork.marketplace.asr.onboarding.NlEuidEnricher;

/// CTN's assembled [SubmissionEnricher] for the Netherlands, composing the ordered [EnrichmentStep]s that fire on
/// submit for a Dutch request. The list holds the offline [NlEuidEnricher], which mints the EUID from the stored KvK
/// number.
///
/// @apiNote This enricher is pure composition: each step derives and writes its own facts, so the enricher owns no
///          writers and reaches no persistence. A further deterministic submit-time derivation is one more list entry.
@Singleton
public class CtnNlSubmissionEnricher implements SubmissionEnricher {

    private static final String NL = "NL";

    private final List<EnrichmentStep<?>> steps;

    CtnNlSubmissionEnricher(NlEuidEnricher euid) {
        this.steps = List.of(euid);
    }

    @Override
    public String getName() {
        return "CtnNlSubmissionEnricher";
    }

    @Override
    public boolean supports(String intakeCountry) {
        return NL.equals(intakeCountry);
    }

    @Override
    public List<EnrichmentStep<?>> steps() {
        return steps;
    }
}
