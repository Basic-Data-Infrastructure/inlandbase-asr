package nl.ctn.asr.onboarding;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.bdinetwork.asr.error.ViolationError;
import org.bdinetwork.asr.onboarding.FakeApplicantAccountProvisioner;
import org.bdinetwork.asr.onboarding.IntakeRow;
import org.bdinetwork.asr.onboarding.OnboardingIntake;
import org.bdinetwork.asr.onboarding.dto.CreateOnboardingReq;
import org.bdinetwork.asr.onboarding.dto.OnboardingReqResp;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatExceptionOfType;
import static org.assertj.core.api.Assertions.assertThatNullPointerException;

import nl.ctn.asr.onboarding.dto.ImportRowWarningResp;
import nl.ctn.asr.onboarding.dto.RowWarningResp;

/// How [BulkImportService] restates the warning the seam raised on a created row, pinned without a database. The seam
/// is a stub that creates every row with a preset warning, so only the restatement is under test.
class BulkImportServiceWarningTest {

    private static final String DUPLICATE_KEY = "onboarding.request.duplicateInProgress";

    @Test
    void importParsedRows_duplicateWarning_namesOnlyTheIdentifierAsTyped() {
        var warnings = importedWith("An onboarding request for KBO 0200065765 is already in progress",
                DUPLICATE_KEY, kboRow(" 0200.065.765 "));

        assertThat(warnings).singleElement().satisfies(warning -> {
            assertThat(warning.message())
                    .isEqualTo("An onboarding request for KBO 0200.065.765 is already in progress");
            assertThat(warning.key()).isEqualTo(DUPLICATE_KEY);
            assertThat(warning.column()).isEqualTo("KBO");
            assertThat(warning.params()).containsOnly(Map.entry("identifier", "0200.065.765"));
        });
    }

    /// Only the duplicate warning is restated: a warning under any other key keeps the seam's own sentence and key.
    @Test
    void importParsedRows_otherWarning_passesThroughAsTheSeamWordedIt() {
        var warnings = importedWith("Some other soft rule fired", "onboarding.request.somethingElse",
                kboRow("0200065765"));

        assertThat(warnings).singleElement().satisfies(warning -> {
            assertThat(warning.message()).isEqualTo("Some other soft rule fired");
            assertThat(warning.key()).isEqualTo("onboarding.request.somethingElse");
            assertThat(warning.column()).isNull();
            assertThat(warning.params()).isEmpty();
        });
    }

    /// A warning the portal could not word never reaches it: a seam warning without its key fails the import loudly.
    @Test
    void importParsedRows_warningWithoutKey_isRefused() {
        assertThatExceptionOfType(IllegalStateException.class)
                .isThrownBy(() -> importedWith("Some soft rule fired", null, kboRow("0200065765")))
                .withMessageContaining("translation key");
    }

    @Test
    void importRowWarning_withoutKey_isRefused() {
        assertThatNullPointerException()
                .isThrownBy(() -> new ImportRowWarningResp(2, nullKey(), null, Map.of()))
                .withMessageContaining("key");
    }

    @Test
    void rowWarning_withoutKey_isRefused() {
        assertThatNullPointerException()
                .isThrownBy(() -> new RowWarningResp(2, "Some soft rule fired", nullKey(), null, Map.of()))
                .withMessageContaining("key");
    }

    /// A null smuggled past NullAway, as a deserialised or reflective caller would pass it.
    @SuppressWarnings("NullAway")
    private static String nullKey() {
        return null;
    }

    /// The limits and the Background Tasks are never consulted on this path, so they stay null.
    @SuppressWarnings("NullAway")
    private static List<RowWarningResp> importedWith(
            String warning,
            @Nullable String warningKey,
            ImportRow row) {
        var service = new BulkImportService(new ImportRowMapper(), new WarningIntake(warning, warningKey),
                new FakeApplicantAccountProvisioner(), null, null);
        return service.importParsedRows(List.of(row), UUID.randomUUID()).warnings();
    }

    private static ImportRow kboRow(String kbo) {
        return new ImportRow(2, Map.of("naam", "Twee B.V.", "kbo", kbo, "contact e-mail", "b@acme.example",
                "contact volledige naam", "Alice Applicant"));
    }

    /// An intake that creates every row with one preset warning.
    private record WarningIntake(String warning, @Nullable String warningKey) implements OnboardingIntake {

        @Override
        public OnboardingReqResp save(CreateOnboardingReq request, String applicantEmail) {
            throw new UnsupportedOperationException("not reached by a bulk import");
        }

        @Override
        public List<OnboardingReqResp> importAll(List<IntakeRow> rows, UUID createdBy) {
            return rows.stream().map(row -> created()).toList();
        }

        @Override
        public List<ViolationError> validateRows(List<IntakeRow> rows) {
            return List.of();
        }

        private OnboardingReqResp created() {
            return new OnboardingReqResp(UUID.randomUUID(), OnboardingRequest.Status.Created, Instant.now(), null,
                    null, null, null, List.of(), null, null, null, null, null, null, null, null, null, null, null,
                    null, warning, warningKey, null, null, null, null, null, null, null, null);
        }
    }
}
