package nl.ctn.asr.onboarding.nl;

import java.util.ArrayList;
import java.util.List;

import jakarta.enterprise.inject.Instance;
import jakarta.inject.Singleton;

import org.bdinetwork.asr.onboarding.EnrichmentStep;
import org.bdinetwork.asr.onboarding.ReviewEnricher;
import org.bdinetwork.marketplace.asr.onboarding.gleif.GleifEnricher;
import org.bdinetwork.marketplace.asr.onboarding.kvk.NlKvkEnricher;
import org.bdinetwork.marketplace.asr.vies.ViesEnricher;

/// CTN's [ReviewEnricher] for the Netherlands: the ordered [EnrichmentStep]s that run when review starts on a Dutch
/// request — the paid KvK register poll, the shared GLEIF LEI lookup, then the shared VIES VAT-validity check. Each step
/// derives and writes its own facts, so this class holds no writers and reaches no persistence.
///
/// @apiNote The GLEIF and VIES step beans are the same instances the Belgian
///          [nl.ctn.asr.onboarding.be.CtnBeReviewEnricher] composes.
/// @implNote The credential- and flag-gated steps arrive through [Instance] and join the list only when they resolve. A
///           deployment without `kvk.api.key` leaves [NlKvkEnricher] inactive, and [GleifEnricher] carries its own gate.
///           The evaluation then reports each pending check reading an absent step's output as not configured.
///           [ViesEnricher] needs no credential, so it is always composed.
@Singleton
public class CtnNlReviewEnricher implements ReviewEnricher {

    private static final String NL = "NL";

    private final List<EnrichmentStep<?>> steps;

    public CtnNlReviewEnricher(Instance<NlKvkEnricher> kvk, Instance<GleifEnricher> gleif, ViesEnricher vies) {
        var composed = new ArrayList<EnrichmentStep<?>>();
        kvk.stream().forEach(composed::add);
        gleif.stream().forEach(composed::add);
        composed.add(vies);
        this.steps = List.copyOf(composed);
    }

    @Override
    public String getName() {
        return "CtnNlReviewEnricher";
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
