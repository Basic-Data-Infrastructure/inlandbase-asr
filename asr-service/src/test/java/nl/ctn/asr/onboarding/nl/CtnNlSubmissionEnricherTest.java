package nl.ctn.asr.onboarding.nl;

import org.bdinetwork.marketplace.asr.onboarding.NlEuidEnricher;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// The assembled [org.bdinetwork.asr.onboarding.SubmissionEnricher] is **pure composition** since COMP-308: it owns no
/// writers and never touches persistence — it only exposes its ordered
/// [org.bdinetwork.asr.onboarding.EnrichmentStep]s and its country/name. The write-back assertions moved down to the
/// atom tests (e.g. `NlEuidEnricherTest`), which now cover each step's own `write`. This pins the composition (the
/// single offline NL EUID step, in order), `supports` and `getName`.
class CtnNlSubmissionEnricherTest {

    @Test
    void steps_composeTheNlEuidStepOnly() {
        var euid = euidStep();
        var enricher = new CtnNlSubmissionEnricher(euid);

        assertThat(enricher.steps()).containsExactly(euid);
    }

    @Test
    void supports_netherlandsOnly() {
        var enricher = new CtnNlSubmissionEnricher(euidStep());

        assertThat(enricher.supports("NL")).isTrue();
        assertThat(enricher.supports("BE")).isFalse();
    }

    @Test
    void getName_isTheStableClassName() {
        var enricher = new CtnNlSubmissionEnricher(euidStep());

        assertThat(enricher.getName()).isEqualTo("CtnNlSubmissionEnricher");
    }

    /// The step's writer is irrelevant to these composition assertions — `write` is never invoked — so a null
    /// collaborator is deliberate.
    @SuppressWarnings("NullAway")
    private static NlEuidEnricher euidStep() {
        return new NlEuidEnricher(null);
    }
}
