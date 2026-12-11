package org.bdinetwork.marketplace.asr.checks;

import java.util.Set;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.domain.JavaMethodCall;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/// Guards that no check in this package finds its evidence by searching the request's identifiers for the newest row of
/// an evidence type. A check reads the attestations on the identifier it judges instead, so what it read is what it
/// declares.
///
/// @apiNote The rule names the forbidden lookups by owner and a `latest` prefix rather than by method reference, so it
///          keeps guarding after a lookup loses its last caller and is deleted.
class NoTypeSearchInChecksTest {

    private static final String CHECKS_PACKAGE = "org.bdinetwork.marketplace.asr.checks";
    private static final Set<String> EVIDENCE_STORES = Set.of("org.bdinetwork.asr.attribute.RegisterExtracts",
            "org.bdinetwork.marketplace.asr.vies.VatValidations", "org.bdinetwork.asr.attribute.EvidenceService");

    @Test
    @DisplayName("no production check calls a latest-of-type lookup on an evidence store")
    void productionChecks_callNoTypeSearch() {
        var checks = new ClassFileImporter().withImportOption(ImportOption.Predefined.DO_NOT_INCLUDE_TESTS)
                .importPackages(CHECKS_PACKAGE);

        assertNoTypeSearch(checks);
    }

    @Test
    @DisplayName("the guard names a check that searches by evidence type")
    void negativeFixture_isNamed() {
        var fixture = new ClassFileImporter().importClasses(TypeSearchingCheck.class);

        assertThatThrownBy(() -> assertNoTypeSearch(fixture)).isInstanceOf(AssertionError.class)
                .hasMessageContaining(TypeSearchingCheck.class.getName())
                .hasMessageContaining("EvidenceService.latestControlEvidence");
    }

    private static void assertNoTypeSearch(JavaClasses classes) {
        var typeSearches = classes.stream().flatMap(javaClass -> javaClass.getMethodCallsFromSelf().stream())
                .filter(NoTypeSearchInChecksTest::isTypeSearch).map(JavaMethodCall::getDescription).sorted()
                .toList();
        assertThat(typeSearches).as("checks calling a latest-of-type lookup on an evidence store").isEmpty();
    }

    private static boolean isTypeSearch(JavaMethodCall call) {
        return EVIDENCE_STORES.contains(call.getTargetOwner().getFullName())
                && call.getName().startsWith("latest");
    }
}
