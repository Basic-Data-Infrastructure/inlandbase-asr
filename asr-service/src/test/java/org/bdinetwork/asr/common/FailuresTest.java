package org.bdinetwork.asr.common;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// The one contract of [Failures#reasonOf]: never hand the caller a null reason — message when present, class name when
/// not — so no record, problem detail or log ever shows the literal text "null".
class FailuresTest {

    @Test
    void reasonOf_exceptionWithMessage_returnsTheMessage() {
        assertThat(Failures.reasonOf(new IllegalStateException("register unavailable")))
                .isEqualTo("register unavailable");
    }

    @Test
    void reasonOf_exceptionWithoutMessage_fallsBackToClassName() {
        assertThat(Failures.reasonOf(new NullPointerException())).isEqualTo("NullPointerException");
    }
}
