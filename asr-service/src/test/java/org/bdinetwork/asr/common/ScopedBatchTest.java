package org.bdinetwork.asr.common;

import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/// Pins the three answers of [ScopedBatch#read] and that a binding ends with its call, nested or not.
class ScopedBatchTest {

    private final ScopedBatch<String, String> batch = new ScopedBatch<>();

    private String read(String key) {
        return batch.read(key, value -> "batch:" + value, "covered", () -> "store");
    }

    @Test
    @DisplayName("read of held key inside prefetch -> batch value")
    void read_heldKeyInsidePrefetch_answersFromBatch() {
        var answer = batch.prefetch(List.of("a"), () -> Map.of("a", "1"), () -> read("a"));

        assertThat(answer).isEqualTo("batch:1");
    }

    @Test
    @DisplayName("read of covered key without value -> covered answer")
    void read_coveredKeyWithoutValue_answersCovered() {
        var answer = batch.prefetch(List.of("a", "b"), () -> Map.of("a", "1"), () -> read("b"));

        assertThat(answer).isEqualTo("covered");
    }

    @Test
    @DisplayName("read of uncovered key inside prefetch -> store")
    void read_uncoveredKeyInsidePrefetch_fallsBackToStore() {
        var answer = batch.prefetch(List.of("a"), () -> Map.of("a", "1"), () -> read("z"));

        assertThat(answer).isEqualTo("store");
    }

    @Test
    @DisplayName("read with nothing bound -> store")
    void read_unbound_fallsBackToStore() {
        assertThat(read("a")).isEqualTo("store");
    }

    @Test
    @DisplayName("read after prefetch returned -> store")
    void read_afterPrefetchReturned_fallsBackToStore() {
        batch.prefetch(List.of("a"), () -> Map.of("a", "1"), () -> read("a"));

        assertThat(read("a")).isEqualTo("store");
    }

    @Test
    @DisplayName("read after prefetch body threw -> store")
    void read_afterBodyThrew_fallsBackToStore() {
        assertThatThrownBy(() -> batch.prefetch(List.of("a"), () -> Map.of("a", "1"), () -> {
            throw new IllegalStateException("body failed");
        })).isInstanceOf(IllegalStateException.class).hasMessage("body failed");

        assertThat(read("a")).isEqualTo("store");
    }

    @Test
    @DisplayName("prefetch of no keys -> loader not called")
    void prefetch_noKeys_skipsLoad() {
        var loads = new AtomicInteger();

        var answer = batch.prefetch(List.of(), () -> {
            loads.incrementAndGet();
            return Map.of();
        }, () -> read("a"));

        assertThat(answer).isEqualTo("store");
        assertThat(loads).hasValue(0);
    }

    @Test
    @DisplayName("nested prefetch on other batch -> both answer inside")
    void prefetch_nestedOtherBatch_bothAnswerInside() {
        var other = new ScopedBatch<String, String>();

        var answers = batch.prefetch(List.of("a"), () -> Map.of("a", "1"),
                () -> other.prefetch(List.of("b"), () -> Map.of("b", "2"),
                        () -> List.of(read("a"),
                                other.read("b", value -> "other:" + value, "covered", () -> "store"))));

        assertThat(answers).containsExactly("batch:1", "other:2");
    }

    @Test
    @DisplayName("nested prefetch on same batch -> inner shadows, outer back after")
    void prefetch_nestedSameBatch_innerShadowsThenOuterRestored() {
        var answers = batch.prefetch(List.of("a"), () -> Map.of("a", "outer"), () -> {
            var inner = batch.prefetch(List.of("b"), () -> Map.of("b", "inner"), () -> List.of(read("a"), read("b")));
            return List.of(inner.get(0), inner.get(1), read("a"), read("b"));
        });

        assertThat(answers).containsExactly("store", "batch:inner", "batch:outer", "store");
    }
}
