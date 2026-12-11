package org.bdinetwork.asr.docs;

import java.util.List;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/// Pins how an accepted-reference line is read, which is what decides whether an entry can name the finding it was
/// written for.
class AcceptedReferencesTest {

    @Test
    @DisplayName("an entry naming an anchored reference matches the anchored finding")
    void anchoredEntry_matchesTheAnchoredFinding() {
        AcceptedReferences accepted = AcceptedReferences
                .from(List.of(
                        "AGENTS.md -> docs/agents/gone.md#reading-a-red  # Class B: the section was never written"));

        assertThat(accepted.accepts("AGENTS.md -> docs/agents/gone.md#reading-a-red")).as("""
                Splitting the line on its first `#` took the anchor for the reason marker, so the key lost its \
                anchor and the entry silently covered a different finding — or none.""").isTrue();
        assertThat(accepted.reasonFor("AGENTS.md -> docs/agents/gone.md#reading-a-red"))
                .isEqualTo("Class B: the section was never written");
    }

    @Test
    @DisplayName("an unanchored entry does not cover the anchored reference of the same document")
    void unanchoredEntry_doesNotCoverAnAnchoredFinding() {
        AcceptedReferences accepted = AcceptedReferences
                .from(List.of("AGENTS.md -> docs/agents/gone.md  # Class B: never written"));

        assertThat(accepted.accepts("AGENTS.md -> docs/agents/gone.md#reading-a-red"))
                .as("the two are different references, and an exclusion covers only what it names").isFalse();
    }

    @Test
    @DisplayName("blank lines and whole-line comments carry nothing")
    void blankLinesAndComments_areSkipped() {
        AcceptedReferences accepted = AcceptedReferences
                .from(List.of("# the header comment", "", "   ", "AGENTS.md -> docs/agents/gone.md  # Class B"));

        assertThat(accepted.keys()).containsExactly("AGENTS.md -> docs/agents/gone.md");
    }

    @Test
    @DisplayName("an entry with no reason is refused, naming the line")
    void entryWithoutAReason_isRefused() {
        assertThatThrownBy(() -> AcceptedReferences.from(List.of("AGENTS.md -> docs/agents/gone.md")))
                .as("an unexplained exclusion cannot be told from the rot this check exists to catch")
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("docs/agents/gone.md");
    }
}
