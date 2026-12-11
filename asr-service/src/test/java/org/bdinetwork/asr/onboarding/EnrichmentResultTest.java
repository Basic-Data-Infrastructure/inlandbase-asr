package org.bdinetwork.asr.onboarding;

import java.util.ArrayList;
import java.util.List;

import org.bdinetwork.asr.common.EnrichmentFact;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// The enrichment-result value type (ADR-00030, reshaped by COMP-308): a kind-agnostic, ordered container of facts plus
/// the timed-out flag — **nothing else**. Since COMP-308 pushed write-back down onto [EnrichmentStep#write], the old
/// `assembledFrom` composition helpers are gone (an assembled enricher is pure composition and the core loop drives the
/// steps), so this pins only the remaining API: `empty`, `timedOut`, `isEmpty`, fact-order preservation and the
/// defensive copy.
class EnrichmentResultTest {

    private static final EnrichmentFact FACT_A = new EnrichmentFact() {
    };
    private static final EnrichmentFact FACT_B = new EnrichmentFact() {
    };

    @Test
    void empty_hasNoFactsAndDidNotTimeOut() {
        var result = EnrichmentResult.empty();

        assertThat(result.facts()).isEmpty();
        assertThat(result.isEmpty()).isTrue();
        assertThat(result.wasTimedOut()).isFalse();
    }

    @Test
    void timedOut_hasNoFactsButFlagsTheTimeout() {
        var result = EnrichmentResult.timedOut();

        assertThat(result.facts()).isEmpty();
        assertThat(result.isEmpty()).isTrue();
        assertThat(result.wasTimedOut()).isTrue();
    }

    @Test
    void facts_preserveProcessingOrder() {
        var result = new EnrichmentResult<>(List.of(FACT_A, FACT_B));

        assertThat(result.facts()).containsExactly(FACT_A, FACT_B);
        assertThat(result.isEmpty()).isFalse();
        assertThat(result.wasTimedOut()).isFalse();
    }

    @Test
    void facts_areDefensivelyCopied() {
        var mutable = new ArrayList<EnrichmentFact>();
        mutable.add(FACT_A);
        var result = new EnrichmentResult<>(mutable);

        mutable.add(FACT_B);

        assertThat(result.facts()).containsExactly(FACT_A);
    }
}
