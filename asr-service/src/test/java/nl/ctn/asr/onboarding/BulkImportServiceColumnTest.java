package nl.ctn.asr.onboarding;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.bdinetwork.asr.error.ViolationError;
import org.bdinetwork.asr.onboarding.FakeApplicantAccountProvisioner;
import org.bdinetwork.asr.onboarding.IntakeRow;
import org.bdinetwork.asr.onboarding.OnboardingIntake;
import org.bdinetwork.asr.onboarding.dto.CreateOnboardingReq;
import org.bdinetwork.asr.onboarding.dto.OnboardingReqResp;
import org.bdinetwork.asr.onboarding.exceptions.BulkImportValidationException;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatExceptionOfType;

/// The template column [BulkImportService] names on an identifiers error the seam reports, pinned without a database.
/// The seam is a stub that rejects the batch with a preset `row[N].identifiers` error, so only the translation onto the
/// sheet is under test. The batch row whose sheet row is `N` supplies the column.
class BulkImportServiceColumnTest {

    private static final UUID ADMIN = UUID.randomUUID();

    @Test
    void importParsedRows_kvkRowRejectedOverItsIdentifiers_namesKvkColumn() {
        var error = new ViolationError("row[2].identifiers", "A participant already exists",
                "onboarding.request.activeParticipantExists");

        var reported = rejectedWith(error, kvkRow(2));

        assertThat(reported).singleElement().satisfies(e -> {
            assertThat(e.field()).isEqualTo("row[2].identifiers");
            assertThat(e.column()).isEqualTo("KVK");
        });
    }

    @Test
    void importParsedRows_kboRowRejectedOverItsIdentifiers_namesKboColumn() {
        var error = new ViolationError("row[2].identifiers", "Invalid enterprise number checksum",
                "onboarding.validation.enterpriseNumber.checksum");

        var reported = rejectedWith(error, kboRow(2));

        assertThat(reported).singleElement().satisfies(e -> {
            assertThat(e.field()).isEqualTo("row[2].identifiers");
            assertThat(e.column()).isEqualTo("KBO");
        });
    }

    @Test
    void importParsedRows_blankSheetRowBeforeKboRow_namesKboColumnOfTheReportedRow() {
        var error = new ViolationError("row[4].identifiers", "Invalid enterprise number checksum",
                "onboarding.validation.enterpriseNumber.checksum");

        var reported = rejectedWith(error, kvkRow(2), kboRow(4));

        assertThat(reported).singleElement().satisfies(e -> {
            assertThat(e.field()).isEqualTo("row[4].identifiers");
            assertThat(e.column()).isEqualTo("KBO");
        });
    }

    @Test
    void importParsedRows_blankSheetRowBeforeKvkRow_namesKvkColumnOfTheReportedRow() {
        var error = new ViolationError("row[4].identifiers", "A participant already exists",
                "onboarding.request.activeParticipantExists");

        var reported = rejectedWith(error, kboRow(2), kvkRow(4));

        assertThat(reported).singleElement().satisfies(e -> {
            assertThat(e.field()).isEqualTo("row[4].identifiers");
            assertThat(e.column()).isEqualTo("KVK");
        });
    }

    @Test
    void importParsedRows_activeParticipantOnKvkRow_reportsTheKvkCellAsEntered() {
        var error = activeParticipantExists(2, "urn:iso6523:0106:49158372");

        var reported = rejectedWith(error, new ImportRow(2, Map.of("naam", "Een B.V.", "kvk", "49158372",
                "contact e-mail", "a@acme.example", "contact volledige naam", "Alice Applicant")));

        assertThat(reported).singleElement().satisfies(e -> {
            assertThat(e.params()).containsOnly(Map.entry("identifier", "49158372"));
            assertThat(e.column()).isEqualTo("KVK");
            assertThat(e.message()).doesNotContain("urn:").contains("49158372");
        });
    }

    @Test
    void importParsedRows_activeParticipantOnKboRow_reportsTheKboCellAsEntered() {
        var error = activeParticipantExists(2, "urn:iso6523:0208:0200065765");

        var reported = rejectedWith(error, new ImportRow(2, Map.of("naam", "Twee B.V.", "kbo", "0200.065.765",
                "contact e-mail", "b@acme.example", "contact volledige naam", "Alice Applicant")));

        assertThat(reported).singleElement().satisfies(e -> {
            assertThat(e.params()).containsOnly(Map.entry("identifier", "0200.065.765"));
            assertThat(e.column()).isEqualTo("KBO");
        });
    }

    @Test
    void importParsedRows_activeParticipantOnHrbRow_reportsCourtTypeAndNumberNotTheEuid() {
        var error = activeParticipantExists(2, "urn:bdi:legal-id:euid:DED2601V.HRB98765");

        var reported = rejectedWith(error,
                new ImportRow(2, Map.of("naam", "Dritte GmbH", "registerart", "HRB", "registernummer", "98765",
                        "registergericht", "Amtsgericht München", "contact e-mail", "c@acme.example",
                        "contact volledige naam", "Alice Applicant")));

        assertThat(reported).singleElement().satisfies(e -> {
            assertThat(e.params()).containsOnly(Map.entry("identifier", "Amtsgericht München HRB 98765"));
            assertThat(e.column()).isEqualTo("Registernummer");
        });
    }

    /// The limits and the Background Tasks are never consulted on this path, so they stay null.
    @Test
    @SuppressWarnings("NullAway")
    void importParsedRows_activeParticipantBesideAnUnmappableRow_reportsTheKvkCellAsEntered() {
        var error = activeParticipantExists(2, "urn:iso6523:0106:49158372");
        var service = new BulkImportService(new ImportRowMapper(), new GatingIntake(error),
                new FakeApplicantAccountProvisioner(), null, null);
        var rows = List.of(
                new ImportRow(2, Map.of("naam", "Een B.V.", "kvk", "49158372", "contact e-mail", "a@acme.example",
                        "contact volledige naam", "Alice Applicant")),
                new ImportRow(3, Map.of("naam", "Geen B.V.", "contact e-mail", "b@acme.example",
                        "contact volledige naam", "Bob Applicant")));

        var reported = assertThatExceptionOfType(BulkImportValidationException.class)
                .isThrownBy(() -> service.importParsedRows(rows, ADMIN)).actual().errors();

        assertThat(reported).filteredOn(e -> "row[2].identifiers".equals(e.field())).singleElement().satisfies(e -> {
            assertThat(e.params()).containsOnly(Map.entry("identifier", "49158372"));
            assertThat(e.column()).isEqualTo("KVK");
            assertThat(e.message()).doesNotContain("urn:").contains("49158372");
        });
    }

    @Test
    void importParsedRows_otherKeyWithParams_swapsOnlyTheNumberForTheCell() {
        var error = new ViolationError("row[2].identifiers", "The Belgian enterprise number 0200065766 is not valid",
                "onboarding.validation.enterpriseNumber.checksum", null,
                Map.of("enterpriseNumber", "0200065766", "reason", "checksum"));

        var reported = rejectedWith(error, kboRow(2));

        assertThat(reported).singleElement().satisfies(e -> assertThat(e.params())
                .containsOnly(Map.entry("enterpriseNumber", "0200065765"), Map.entry("reason", "checksum")));
    }

    /// The error the intake gate raises for a row naming an identifier a participant holds, addressed by its URN.
    private static ViolationError activeParticipantExists(int sheetRow, String identifierUrn) {
        return new ViolationError("row[" + sheetRow + "].identifiers",
                "A participant with " + identifierUrn + " already exists",
                "onboarding.request.activeParticipantExists", null, Map.of("identifier", identifierUrn));
    }

    @Test
    void importParsedRows_rejectedNumberParam_reportsTheCellAsTyped() {
        var error = new ViolationError("row[2].identifiers", "The Belgian enterprise number 0200065765 is not valid",
                "onboarding.validation.enterpriseNumber.checksum", null, Map.of("enterpriseNumber", "0200065765"));
        var dotted = new ImportRow(2, Map.of("naam", "Twee B.V.", "kbo", " 0200.065.765 ", "contact e-mail",
                "b@acme.example", "contact volledige naam", "Alice Applicant"));

        var reported = rejectedWith(error, dotted);

        assertThat(reported).singleElement()
                .satisfies(e -> assertThat(e.params()).containsOnly(Map.entry("enterpriseNumber", "0200.065.765")));
    }

    /// The limits and the Background Tasks are never consulted on this path, so they stay null.
    @SuppressWarnings("NullAway")
    private static List<ViolationError> rejectedWith(ViolationError error, ImportRow... rows) {
        var service = new BulkImportService(new ImportRowMapper(), new RejectingIntake(error),
                new FakeApplicantAccountProvisioner(), null, null);
        return assertThatExceptionOfType(BulkImportValidationException.class)
                .isThrownBy(() -> service.importParsedRows(List.of(rows), ADMIN)).actual().errors();
    }

    private static ImportRow kvkRow(int sheetRow) {
        return new ImportRow(sheetRow, Map.of("naam", "Een B.V.", "kvk", "53345685", "contact e-mail",
                "a@acme.example", "contact volledige naam", "Alice Applicant"));
    }

    private static ImportRow kboRow(int sheetRow) {
        return new ImportRow(sheetRow, Map.of("naam", "Twee B.V.", "kbo", "0200065765", "contact e-mail",
                "b@acme.example", "contact volledige naam", "Alice Applicant"));
    }

    /// An intake whose row gate reports one preset error, as it does for a sheet that also carries an unmappable row.
    private record GatingIntake(ViolationError error) implements OnboardingIntake {

        @Override
        public OnboardingReqResp save(CreateOnboardingReq request, String applicantEmail) {
            throw new UnsupportedOperationException("not reached by a bulk import");
        }

        @Override
        public List<OnboardingReqResp> importAll(List<IntakeRow> rows, UUID createdBy) {
            throw new UnsupportedOperationException("not reached by a sheet with a mapping error");
        }

        @Override
        public List<ViolationError> validateRows(List<IntakeRow> rows) {
            return List.of(error);
        }
    }

    /// An intake whose rows pass the gate when checked and whose batch import then rejects with one preset error, as
    /// the in-transaction gate does when an organisation became an active participant between check and commit.
    private record RejectingIntake(ViolationError error) implements OnboardingIntake {

        @Override
        public OnboardingReqResp save(CreateOnboardingReq request, String applicantEmail) {
            throw new UnsupportedOperationException("not reached by a bulk import");
        }

        @Override
        public List<OnboardingReqResp> importAll(List<IntakeRow> rows, UUID createdBy) {
            throw new BulkImportValidationException(List.of(error));
        }

        @Override
        public List<ViolationError> validateRows(List<IntakeRow> rows) {
            return List.of();
        }
    }
}
