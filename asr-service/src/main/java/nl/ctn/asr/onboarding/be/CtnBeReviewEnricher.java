package nl.ctn.asr.onboarding.be;

import java.util.ArrayList;
import java.util.List;

import jakarta.enterprise.inject.Instance;
import jakarta.inject.Singleton;

import org.bdinetwork.asr.onboarding.EnrichmentStep;
import org.bdinetwork.asr.onboarding.ReviewEnricher;
import org.bdinetwork.marketplace.asr.onboarding.gleif.GleifEnricher;
import org.bdinetwork.marketplace.asr.onboarding.kbo.BeKboEnricher;
import org.bdinetwork.marketplace.asr.vies.ViesEnricher;

/// CTN's [ReviewEnricher] for Belgium: the ordered [EnrichmentStep]s that run when review starts on a Belgian request —
/// the paid CBE register poll, the shared GLEIF LEI lookup, then the shared VIES VAT-validity check. Each step derives
/// and writes its own facts, so this class holds no writers and reaches no persistence.
///
/// @apiNote The GLEIF and VIES step beans are the same instances the Dutch
///          [nl.ctn.asr.onboarding.nl.CtnNlReviewEnricher] composes.
/// @implNote The credential- and flag-gated steps arrive through [Instance] and join the list only when they resolve. A
///           deployment without `cbe.kbodata.token` leaves [BeKboEnricher] inactive, and [GleifEnricher] carries its own
///           gate. The evaluation then reports each pending check reading an absent step's output as not configured.
///           [ViesEnricher] needs no credential, so it is always composed.
@Singleton
public class CtnBeReviewEnricher implements ReviewEnricher {

    private static final String BE = "BE";

    private final List<EnrichmentStep<?>> steps;

    CtnBeReviewEnricher(Instance<BeKboEnricher> kbo, Instance<GleifEnricher> gleif, ViesEnricher vies) {
        var composed = new ArrayList<EnrichmentStep<?>>();
        kbo.stream().forEach(composed::add);
        gleif.stream().forEach(composed::add);
        composed.add(vies);
        this.steps = List.copyOf(composed);
    }

    @Override
    public String getName() {
        return "CtnBeReviewEnricher";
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
