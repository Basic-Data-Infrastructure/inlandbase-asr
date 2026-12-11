package nl.ctn.asr.onboarding.be;

import java.util.List;

import jakarta.inject.Singleton;

import org.bdinetwork.asr.onboarding.EnrichmentStep;
import org.bdinetwork.asr.onboarding.SubmissionEnricher;
import org.bdinetwork.marketplace.asr.onboarding.BeEuidEnricher;
import org.bdinetwork.marketplace.asr.onboarding.BeVatEnricher;

/// CTN's assembled [SubmissionEnricher] for Belgium, composing the ordered [EnrichmentStep]s that fire on submit for a
/// Belgian request. Both derive offline from the stored KBO number: the EUID ([BeEuidEnricher]) and the mod-97 validated
/// VAT number ([BeVatEnricher]).
///
/// @apiNote The VAT number is minted at submit so the review-start VIES step has a number to validate. This enricher is
///          pure composition: each step derives and writes its own facts, so it owns no writers and reaches
///          no persistence.
@Singleton
public class CtnBeSubmissionEnricher implements SubmissionEnricher {

    private static final String BE = "BE";

    private final List<EnrichmentStep<?>> steps;

    CtnBeSubmissionEnricher(BeEuidEnricher euid, BeVatEnricher vat) {
        this.steps = List.of(euid, vat);
    }

    @Override
    public String getName() {
        return "CtnBeSubmissionEnricher";
    }

    @Override
    public boolean supports(String intakeCountry) {
        return BE.equals(intakeCountry);
    }

    @Override
    public List<EnrichmentStep<?>> steps() {
        return steps;
    }
}
