package org.bdinetwork.asr;

import java.util.List;
import java.util.Map;
import java.util.Set;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Guards the explicit `@Schema(name = ...)` pins: two types pinned to one name publish only one of them, and the
/// published-spec guard in [OpenApiContractSnapshotTest] cannot see that, because nothing gets numbered.
class SchemaNamePinTest {

    @Test
    @DisplayName("no two production types are pinned to the same schema name")
    void productionCode_pinsEachSchemaNameOnce() {
        assertThat(DeclaredSchemaNames.ofProductionCode().sharedPins())
                .as("These types are pinned to the same `@Schema(name = ...)`. The generator keeps one of them and "
                        + "silently drops the other from the contract. Give each one its own name.")
                .isEmpty();
    }

    @Test
    @DisplayName("a name pinned on two types is reported with both types")
    void sharedPin_isReportedWithItsTypes() {
        DeclaredSchemaNames declared = new DeclaredSchemaNames(
                Map.of("a.Status", "ParticipantStatus", "b.Status", "ParticipantStatus", "c.Status", "OtherStatus"),
                Set.of("Status"));

        assertThat(declared.sharedPins()).containsExactly(Map.entry("ParticipantStatus", List.of("a.Status",
                "b.Status")));
    }

    @Test
    @DisplayName("declared names are every simple name plus every pin")
    void names_coverSimpleNamesAndPins() {
        DeclaredSchemaNames declared = new DeclaredSchemaNames(Map.of("a.Status", "ParticipantStatus"),
                Set.of("Status", "OAuth2"));

        assertThat(declared.names()).containsExactly("OAuth2", "ParticipantStatus", "Status");
    }
}
