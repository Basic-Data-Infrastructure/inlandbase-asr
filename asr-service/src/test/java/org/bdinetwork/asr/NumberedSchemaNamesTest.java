package org.bdinetwork.asr;

import java.util.Set;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class NumberedSchemaNamesTest {

    private static final Set<String> NONE_DECLARED = Set.of();

    @Test
    @DisplayName("a name that is another published name plus digits is reported")
    void numberedDuplicate_isReported() {
        assertThat(NumberedSchemaNames.in(Set.of("Foo", "Foo1"), NONE_DECLARED)).containsExactly("Foo1");
    }

    @Test
    @DisplayName("every numbered duplicate of one name is reported")
    void severalNumberedDuplicates_areAllReported() {
        assertThat(NumberedSchemaNames.in(Set.of("Status", "Status1", "Status2"), NONE_DECLARED))
                .containsExactly("Status1", "Status2");
    }

    @Test
    @DisplayName("a name that only ends in digits is not reported")
    void digitsInAnOtherwiseUniqueName_areNotReported() {
        assertThat(NumberedSchemaNames.in(Set.of("Sha256"), NONE_DECLARED)).isEmpty();
    }

    @Test
    @DisplayName("a numbered copy of a base that itself ends in digits is reported")
    void numberedDuplicateOfDigitSuffixedBase_isReported() {
        assertThat(NumberedSchemaNames.in(Set.of("Sha256", "Sha2561"), NONE_DECLARED)).containsExactly("Sha2561");
    }

    @Test
    @DisplayName("a digit-suffixed name that a type declares is its own name, not a number")
    void declaredDigitSuffixedName_isNotReported() {
        assertThat(NumberedSchemaNames.in(Set.of("OAuth", "OAuth2"), Set.of("OAuth", "OAuth2"))).isEmpty();
    }
}
