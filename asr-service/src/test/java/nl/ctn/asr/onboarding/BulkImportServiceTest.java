package nl.ctn.asr.onboarding;

import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import jakarta.inject.Inject;
import jakarta.ws.rs.ServiceUnavailableException;

import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.error.ViolationError;
import org.bdinetwork.asr.onboarding.FakeApplicantAccountProvisioner;
import org.bdinetwork.asr.onboarding.OnboardingFixtures;
import org.bdinetwork.asr.onboarding.dto.CreateOnboardingReq;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.exceptions.BulkImportValidationException;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatExceptionOfType;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.entry;
import static org.assertj.core.groups.Tuple.tuple;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;

/// Service-seam tests of the thin bulk-import orchestrator against the real database (ADR-00025): it maps rows and
/// delegates to the all-or-nothing `importAll` seam. Proves an unmappable row rejects the whole batch, the intake-grade
/// gate rejects a Bean-Validation-invalid row with nothing persisted, the open-request soft guard is relayed as a
/// warning on a created row (COMP-15), and `createdBy` is stamped with the importing admin's sub. The POI parsing seam
/// is exercised separately in [BulkImportResourceTest].
@QuarkusTest
@Tag("requires-database")
class BulkImportServiceTest {

    private static final SchemeUri SCHEME_0106 = new SchemeUri("urn:iso6523:0106");

    private static final SchemeUri SCHEME_EUID = new SchemeUri("urn:bdi:legal-id:euid");

    /// The BRIS court code the mapper mints for Registergericht München.
    private static final String MUENCHEN_COURT_CODE = "D2601V";

    @Inject
    BulkImportService service;

    @Inject
    OnboardingRequestRepository repository;

    @Inject
    FakeApplicantAccountProvisioner provisioner;

    private static ImportRow row(int number, String kvk, String email) {
        return new ImportRow(number, Map.of("naam", "Acme " + kvk + " B.V.", "kvk", kvk, "contact e-mail", email,
                "contact volledige naam", "Alice Applicant"));
    }

    /// A row the mapper cannot resolve to an identifier, but otherwise clean, so its only error is the mapping one.
    private static ImportRow noIdentifierRow(int number) {
        return new ImportRow(number,
                Map.of("naam", "No Id B.V.", "contact e-mail", "x@y.example", "contact volledige naam", "Nora Noid"));
    }

    private static ImportRow hrbRow(int number, String hrb) {
        return new ImportRow(number,
                Map.of("naam", "Acme " + hrb + " GmbH", "registerart", "HRB", "registernummer", hrb, "registergericht",
                        "München",
                        "contact e-mail", "hrb-" + hrb + "@acme.example", "contact volledige naam", "Alice Applicant"));
    }

    private static ImportRow kboRow(int number, String kbo) {
        return new ImportRow(number, Map.of("naam", "Acme " + kbo + " BV", "kbo", kbo, "contact e-mail",
                "kbo-" + kbo + "@acme.example", "contact volledige naam", "Alice Applicant"));
    }

    private long countForEuid(String hrb) {
        return repository.count(
                "from OnboardingRequest r join r.legalEntityIdentifierJoins j join j.legalEntityIdentifier i where i.identifierUri = ?1",
                new IdentifierUri(SCHEME_EUID, "DE" + MUENCHEN_COURT_CODE + ".HRB" + hrb));
    }

    private long countFor(String kvk) {
        return repository.count(
                "from OnboardingRequest r join r.legalEntityIdentifierJoins j join j.legalEntityIdentifier i where i.identifierUri = ?1",
                new IdentifierUri(SCHEME_0106, kvk));
    }

    @Test
    void importParsedRows_allValidRows_returnsCreatedNoWarnings() {
        var result = service.importParsedRows(
                List.of(row(2, "12345687", "one@acme.example"), row(3, "22345698", "two@acme.example")),
                UUID.randomUUID());

        assertThat(result.created()).hasSize(2);
        assertThat(result.warnings()).isEmpty();
        assertThat(countFor("12345687")).isEqualTo(1);
        assertThat(countFor("22345698")).isEqualTo(1);
    }

    @Test
    void importParsedRows_beanInvalidRow_rejectsWholeBatchPersistingNothing() {
        var good = row(2, "32345682", "good@acme.example");
        var badEmail = row(3, "42345685", "not-an-email");

        assertThatExceptionOfType(BulkImportValidationException.class)
                .isThrownBy(() -> service.importParsedRows(List.of(good, badEmail), UUID.randomUUID()));

        // All-or-nothing: not even the valid sibling row is persisted.
        assertThat(countFor("32345682")).isZero();
        assertThat(countFor("42345685")).isZero();
    }

    @Test
    void importParsedRows_rowWithNoIdentifier_rejectsWholeBatchPersistingNothing() {
        var good = row(2, "68750110", "good@acme.example");

        assertThatExceptionOfType(BulkImportValidationException.class)
                .isThrownBy(() -> service.importParsedRows(List.of(good, noIdentifierRow(3)), UUID.randomUUID()))
                .satisfies(ex -> assertThat(ex.errors()).extracting(error -> error.field())
                        .containsExactly("row[3].identifier"));

        assertThat(countFor("68750110")).isZero();
    }

    /// The row mapper builds a request with a blank legal name without complaint; the intake-grade gate behind the seam
    /// is what reports it, scoped to its row.
    @Test
    void importParsedRows_blankLegalName_reportsRowScopedViolationOnLegalName() {
        var blankName = new ImportRow(2, Map.of("naam", "  ", "kvk", "52345681", "contact e-mail", "blank@acme.example",
                "contact volledige naam", "Alice Applicant"));

        assertThatExceptionOfType(BulkImportValidationException.class)
                .isThrownBy(() -> service.importParsedRows(List.of(blankName), UUID.randomUUID()))
                .satisfies(ex -> assertThat(ex.errors())
                        .anySatisfy(error -> assertThat(error.field()).isEqualTo("row[2].legalName")));

        assertThat(countFor("52345681")).isZero();
    }

    /// A blank sheet row is not in the batch, so sheet row 4 is the batch's second request; the admin must read row 4.
    @Test
    void importParsedRows_violationAfterBlankSheetRow_reportsTheSheetRow() {
        var blankName = new ImportRow(4, Map.of("naam", "  ", "kvk", "52345681", "contact e-mail", "blank@acme.example",
                "contact volledige naam", "Alice Applicant"));

        assertThatExceptionOfType(BulkImportValidationException.class)
                .isThrownBy(() -> service.importParsedRows(List.of(row(2, "53345685", "ok@acme.example"), blankName),
                        UUID.randomUUID()))
                .satisfies(ex -> assertThat(ex.errors()).singleElement().satisfies(error -> {
                    assertThat(error.field()).isEqualTo("row[4].legalName");
                    assertThat(error.column()).isEqualTo("Naam");
                }));
    }

    @Test
    void importParsedRows_blankContactEmail_namesTemplateColumnAndKeepsApiField() {
        var blankEmail = new ImportRow(2, Map.of("naam", "Acme B.V.", "kvk", "53345685", "contact e-mail", "",
                "contact volledige naam", "Alice Applicant"));

        assertThatExceptionOfType(BulkImportValidationException.class)
                .isThrownBy(() -> service.importParsedRows(List.of(blankEmail), UUID.randomUUID()))
                .satisfies(ex -> assertThat(ex.errors()).anySatisfy(error -> {
                    assertThat(error.field()).isEqualTo("row[2].applicantEmail");
                    assertThat(error.column()).isEqualTo("Contact e-mail");
                }));
    }

    @Test
    void importParsedRows_malformedContactEmail_everyViolationNamesTheColumn() {
        var malformed = new ImportRow(2,
                Map.of("naam", "Acme B.V.", "kvk", "54345688", "contact e-mail", "not-an-email",
                        "contact volledige naam", "Alice Applicant"));

        assertThatExceptionOfType(BulkImportValidationException.class)
                .isThrownBy(() -> service.importParsedRows(List.of(malformed), UUID.randomUUID()))
                .satisfies(ex -> assertThat(ex.errors()).hasSize(1)
                        .allSatisfy(error -> assertThat(error.column()).isEqualTo("Contact e-mail")));
    }

    @Test
    void importParsedRows_blankNameAndBlankContactName_nameTheirOwnColumns() {
        var blanks = new ImportRow(2, Map.of("naam", " ", "kvk", "55345682", "contact e-mail", "ok@acme.example"));

        assertThatExceptionOfType(BulkImportValidationException.class)
                .isThrownBy(() -> service.importParsedRows(List.of(blanks), UUID.randomUUID()))
                .satisfies(ex -> assertThat(ex.errors())
                        .anySatisfy(error -> {
                            assertThat(error.field()).isEqualTo("row[2].legalName");
                            assertThat(error.column()).isEqualTo("Naam");
                        })
                        .anySatisfy(error -> {
                            assertThat(error.field()).isEqualTo("row[2].applicantName");
                            assertThat(error.column()).isEqualTo("Contact volledige naam");
                        }));
    }

    /// Each mapping failure reaches the admin under its own translation key, beside its English sentence and the column
    /// to fix, so the portal can word all three in its own language.
    @Test
    @DisplayName("each mapping failure carry own reason key")
    void importParsedRows_eachMappingFailure_carriesItsOwnReasonKey() {
        var noId = noIdentifierRow(2);
        var unknownCourt = new ImportRow(3,
                Map.of("naam", "Dritte GmbH", "registerart", "HRB", "registernummer", "98765", "registergericht",
                        "Nirgendwo", "contact e-mail", "x@y.example", "contact volledige naam", "Alice Applicant"));
        var refused = new ImportRow(4, Map.of("naam", "Strepen B.V.", "kvk", "--", "contact e-mail", "x@y.example",
                "contact volledige naam", "Alice Applicant"));

        assertThatExceptionOfType(BulkImportValidationException.class)
                .isThrownBy(() -> service.importParsedRows(List.of(noId, unknownCourt, refused), UUID.randomUUID()))
                .satisfies(ex -> assertThat(ex.errors())
                        .extracting(ViolationError::field, ViolationError::key, ViolationError::message,
                                ViolationError::column)
                        .containsExactly(
                                tuple("row[2].identifier", "import.row.noIdentifier",
                                        "Row has no KvK, KBO or register number identifier", "KVK/KBO/Registernummer"),
                                tuple("row[3].identifier", "import.row.unknownRegistergericht",
                                        "German register row has a blank or unknown Registergericht",
                                        "Registergericht"),
                                tuple("row[4].identifier", "import.row.identifierRefused",
                                        "Row identifier is not a usable register number", "KVK")));
    }

    /// The mapper's allowed register types must survive the hop through the service, so the portal can list them.
    @Test
    void importParsedRows_unknownRegisterart_forwardsTheAllowedRegisterTypes() {
        var hrx = new ImportRow(2,
                Map.of("naam", "Dritte GmbH", "registerart", "HRX", "registernummer", "98765", "registergericht",
                        "München", "contact e-mail", "x@y.example", "contact volledige naam", "Alice Applicant"));

        assertThatExceptionOfType(BulkImportValidationException.class)
                .isThrownBy(() -> service.importParsedRows(List.of(hrx), UUID.randomUUID()))
                .satisfies(ex -> assertThat(ex.errors()).singleElement().satisfies(error -> {
                    assertThat(error.field()).isEqualTo("row[2].identifier");
                    assertThat(error.key()).isEqualTo("import.row.unknownRegisterart");
                    assertThat(error.params()).containsOnly(entry("allowedValues", "HRA, HRB, GnR, PR, VR, GsR"));
                }));
    }

    @Test
    void importParsedRows_rowWithNoIdentifier_namesTheIdentifierColumnGroup() {
        var noId = new ImportRow(2, Map.of("naam", "No Id B.V.", "contact e-mail", "x@y.example",
                "contact volledige naam", "Alice Applicant"));

        assertThatExceptionOfType(BulkImportValidationException.class)
                .isThrownBy(() -> service.importParsedRows(List.of(noId), UUID.randomUUID()))
                .satisfies(ex -> assertThat(ex.errors()).singleElement()
                        .satisfies(error -> assertThat(error.column()).isEqualTo("KVK/KBO/Registernummer")));
    }

    @Test
    void importParsedRows_hrbRowWithUnknownCourt_namesRegistergericht() {
        var hrb = new ImportRow(2,
                Map.of("naam", "Dritte GmbH", "registerart", "HRB", "registernummer", "98765", "registergericht",
                        "Nirgendwo",
                        "contact e-mail", "x@y.example", "contact volledige naam", "Alice Applicant"));

        assertThatExceptionOfType(BulkImportValidationException.class)
                .isThrownBy(() -> service.importParsedRows(List.of(hrb), UUID.randomUUID()))
                .satisfies(ex -> assertThat(ex.errors()).singleElement()
                        .satisfies(error -> assertThat(error.column()).isEqualTo("Registergericht")));
    }

    /// After a blank sheet row the batch position differs from the sheet row number, and the error must name the sheet
    /// row the admin sees and the identifier column of that row.
    @Test
    void importParsedRows_identifierErrorAfterBlankSheetRow_reportsTheSheetRowAndItsColumn() {
        var kbo = new ImportRow(2, Map.of("naam", "Een B.V.", "kbo", "0200065765", "contact e-mail", "a@acme.example",
                "contact volledige naam", "Alice Applicant"));
        var kvk = new ImportRow(4, Map.of("naam", "Twee B.V.", "kvk", "57345680", "contact e-mail", "b@acme.example",
                "contact volledige naam", "Alice Applicant"));
        var badKbo = new ImportRow(5, Map.of("naam", "Drie B.V.", "kbo", "0200065766", "contact e-mail",
                "c@acme.example", "contact volledige naam", "Alice Applicant"));

        assertThatExceptionOfType(BulkImportValidationException.class)
                .isThrownBy(() -> service.importParsedRows(List.of(kbo, kvk, badKbo), UUID.randomUUID()))
                .satisfies(ex -> assertThat(ex.errors())
                        .filteredOn(error -> error.field().endsWith(".identifiers")).isNotEmpty()
                        .allSatisfy(error -> {
                            assertThat(error.field()).isEqualTo("row[5].identifiers");
                            assertThat(error.column()).isEqualTo("KBO");
                        }));
    }

    @Test
    void importSingle_validationFailure_keepsBareApiFieldNamesWithoutColumn() {
        var request = CreateOnboardingReq
                .builder(" ", List.of(new IdentifierUri(SCHEME_0106, "56345685")), "Alice Applicant").build();

        assertThatExceptionOfType(SingleRequestValidationException.class)
                .isThrownBy(() -> service.importSingle(request, EnteredIdentifier.number(SCHEME_0106, "56345685"),
                        "ok@acme.example",
                        UUID.randomUUID()))
                .satisfies(ex -> assertThat(ex.getErrors()).anySatisfy(error -> {
                    assertThat(error.field()).isEqualTo("legalName");
                    assertThat(error.column()).isNull();
                }));
    }

    @Test
    void importParsedRows_identifierAlreadyOpen_isCreatedWithWarning() {
        service.importParsedRows(List.of(row(2, "71000089", "first@acme.example")), UUID.randomUUID());

        var result = service.importParsedRows(List.of(row(2, "71000089", "again@acme.example")), UUID.randomUUID());

        // COMP-15: a duplicate open identifier is allowed-with-warning, not rejected.
        assertThat(result.created()).hasSize(1);
        assertThat(result.warnings()).hasSize(1);
        assertThat(result.warnings().getFirst().row()).isEqualTo(2);
        assertThat(result.warnings().getFirst()).satisfies(warning -> {
            assertThat(warning.message()).isEqualTo(
                    "An onboarding request for KvK 71000089 is already in progress");
            assertThat(warning.key()).isEqualTo("onboarding.request.duplicateInProgress");
            assertThat(warning.column()).isEqualTo("KVK");
            assertThat(warning.params()).containsOnly(entry("identifier", "71000089"));
        });
        assertThat(countFor("71000089")).isEqualTo(2);
    }

    @Test
    void importParsedRows_sameIdentifierTwiceInOneFile_bothCreatedSecondWarns() {
        var result = service.importParsedRows(
                List.of(row(2, "72000015", "one@acme.example"), row(3, "72000015", "two@acme.example")),
                UUID.randomUUID());

        // The first row creates the open request; the second is still created but warns.
        assertThat(result.created()).hasSize(2);
        assertThat(result.warnings()).hasSize(1);
        assertThat(result.warnings().getFirst().row()).isEqualTo(3);
        assertThat(result.warnings().getFirst().message())
                .isEqualTo("An onboarding request for KvK 72000015 is already in progress");
        assertThat(countFor("72000015")).isEqualTo(2);
    }

    @Test
    void importParsedRows_kboIdentifierAlreadyOpen_warningNamesTypedNumber() {
        service.importParsedRows(List.of(kboRow(2, "0746182990")), UUID.randomUUID());

        var result = service.importParsedRows(List.of(kboRow(2, "0746182990")), UUID.randomUUID());

        assertThat(result.warnings()).singleElement().satisfies(warning -> {
            assertThat(warning.row()).isEqualTo(2);
            assertThat(warning.message())
                    .isEqualTo("An onboarding request for KBO 0746182990 is already in progress");
        });
    }

    /// The KBO normaliser strips the dots an admin may type, so the minted identifier differs from the cell: the
    /// warning keeps the dotted form the admin entered.
    @Test
    void importParsedRows_kboTypedWithDots_warningKeepsDottedForm() {
        service.importParsedRows(List.of(kboRow(2, "0746183089")), UUID.randomUUID());

        var result = service.importParsedRows(List.of(kboRow(2, "0746.183.089")), UUID.randomUUID());

        assertThat(result.warnings()).singleElement().satisfies(warning -> {
            assertThat(warning.row()).isEqualTo(2);
            assertThat(warning.message()).isEqualTo(
                    "An onboarding request for KBO 0746.183.089 is already in progress");
            assertThat(warning.params()).containsEntry("identifier", "0746.183.089");
        });
    }

    /// The duplicate warning names a German row by its Registergericht and HRB number, as the admin typed them, never
    /// by the EUID minted from them.
    @Test
    void importParsedRows_hrbIdentifierAlreadyOpen_warningNamesCourtAndHrb() {
        var hrb = OnboardingFixtures.uniqueKvkNumber();
        service.importParsedRows(List.of(hrbRow(2, hrb)), UUID.randomUUID());

        var result = service.importParsedRows(List.of(hrbRow(2, hrb)), UUID.randomUUID());

        assertThat(result.created()).hasSize(1);
        assertThat(result.warnings()).singleElement().satisfies(warning -> {
            assertThat(warning.row()).isEqualTo(2);
            assertThat(warning.message())
                    .isEqualTo("An onboarding request for München HRB " + hrb + " is already in progress")
                    .doesNotContain("EUID").doesNotContain(MUENCHEN_COURT_CODE);
            assertThat(warning.column()).isEqualTo("Registernummer");
            assertThat(warning.params()).containsEntry("identifier", "München HRB " + hrb);
        });
    }

    @Test
    void importParsedRows_sameHrbTwiceInOneFile_secondRowWarnsAsEntered() {
        var hrb = OnboardingFixtures.uniqueKvkNumber();

        var result = service.importParsedRows(List.of(hrbRow(2, hrb), hrbRow(3, hrb)), UUID.randomUUID());

        assertThat(result.created()).hasSize(2);
        assertThat(result.warnings()).singleElement().satisfies(warning -> {
            assertThat(warning.row()).isEqualTo(3);
            assertThat(warning.message()).isEqualTo(
                    "An onboarding request for München HRB " + hrb + " is already in progress");
        });
    }

    @Test
    void importParsedRows_createdRow_stampsAdminSubAsCreatedBy() {
        var adminSub = UUID.randomUUID();

        var result = service.importParsedRows(List.of(row(2, "73000027", "stamp@acme.example")), adminSub);

        var requestId = result.created().getFirst();
        QuarkusTransaction.requiringNew().run(() -> {
            OnboardingRequest persisted = repository.findById(requestId);
            assertThat(persisted.createdBy).isEqualTo(adminSub);
        });
    }

    /// A mapping error on one row must not hide a gate error on another, and the merged report reads in
    /// sheet-row order.
    @Test
    void importParsedRows_gateErrorBeforeMappingErrorInSheet_reportedTogetherSortedByRow() {
        var kvk = OnboardingFixtures.uniqueKvkNumber();
        var badEmail = row(2, kvk, "not-an-email");

        assertThatExceptionOfType(BulkImportValidationException.class)
                .isThrownBy(() -> service.importParsedRows(List.of(badEmail, noIdentifierRow(3)), UUID.randomUUID()))
                .satisfies(ex -> assertThat(ex.errors()).extracting(error -> error.field())
                        .containsOnly("row[2].applicantEmail", "row[3].identifier")
                        .containsSubsequence("row[2].applicantEmail", "row[3].identifier"));

        assertThat(countFor(kvk)).isZero();
    }

    /// An unmappable row still has its other fields gated in the same pass, so the admin fixes it in one round trip.
    /// Its missing identifier is reported once, as the mapping error, never again as a gate `identifiers` error.
    @Test
    void importParsedRows_noIdentifierAndBadEmailOnOneRow_reportsBothInOnePass() {
        var kvk = OnboardingFixtures.uniqueKvkNumber();
        var good = row(2, kvk, "good@acme.example");
        var noIdBadEmail = new ImportRow(3,
                Map.of("naam", "No Id B.V.", "contact e-mail", "not-an-email", "contact volledige naam", "Nora Noid"));

        assertThatExceptionOfType(BulkImportValidationException.class)
                .isThrownBy(() -> service.importParsedRows(List.of(good, noIdBadEmail), UUID.randomUUID()))
                .satisfies(ex -> assertThat(ex.errors()).extracting(error -> error.field())
                        .containsOnly("row[3].applicantEmail", "row[3].identifier")
                        .containsSubsequence("row[3].applicantEmail", "row[3].identifier"));

        assertThat(countFor(kvk)).isZero();
    }

    /// Without a mapping error the batch goes straight to the seam, whose Keycloak probe outranks any row error: a down
    /// Keycloak is a 503, as on the single-request path, not a 400 for a row the admin could not have fixed anyway.
    @Test
    void importParsedRows_noMappingErrorAndKeycloakDown_fails503BeforeAnyRowIsGated() {
        var kvk = OnboardingFixtures.uniqueKvkNumber();
        provisioner.setLive(false);
        try {
            assertThatThrownBy(() -> service.importParsedRows(List.of(row(2, kvk, "not-an-email")), UUID.randomUUID()))
                    .isInstanceOf(ServiceUnavailableException.class);
        } finally {
            provisioner.setLive(true);
        }
        assertThat(countFor(kvk)).isZero();
    }

    /// Hibernate Validator reports a row's violations in hash order; the seam's gate sorts them by field, then message,
    /// so the same sheet always yields the same report. Each field carries one violation here, so only the field
    /// ordering is pinned; the message tie-break is not.
    @Test
    void importParsedRows_severalErrorsOnOneRowAndNoMappingError_reportedByFieldThenMessage() {
        var kvk = OnboardingFixtures.uniqueKvkNumber();
        var everythingWrong = new ImportRow(2, Map.of("naam", " ", "kvk", kvk, "contact e-mail", "not-an-email"));

        assertThatExceptionOfType(BulkImportValidationException.class)
                .isThrownBy(() -> service.importParsedRows(List.of(everythingWrong), UUID.randomUUID()))
                .satisfies(ex -> {
                    assertThat(ex.errors()).extracting(error -> error.field()).containsExactly(
                            "row[2].applicantEmail", "row[2].applicantName", "row[2].legalName");
                    assertThat(ex.errors()).isSortedAccordingTo(
                            Comparator.comparing(ViolationError::field).thenComparing(ViolationError::message));
                });

        assertThat(countFor(kvk)).isZero();
    }

    /// A sheet with blank rows numbers its data rows with gaps; the seam's own gate must report the real sheet row.
    @Test
    void importParsedRows_gapInSheetRowsAndNoMappingError_gateErrorUsesRealSheetRow() {
        var goodKvk = OnboardingFixtures.uniqueKvkNumber();
        var blankKvk = OnboardingFixtures.uniqueKvkNumber();
        var blankName = new ImportRow(5, Map.of("naam", "  ", "kvk", blankKvk, "contact e-mail", "blank@acme.example",
                "contact volledige naam", "Alice Applicant"));

        assertThatExceptionOfType(BulkImportValidationException.class)
                .isThrownBy(() -> service.importParsedRows(List.of(row(2, goodKvk, "good@acme.example"), blankName),
                        UUID.randomUUID()))
                .satisfies(ex -> assertThat(ex.errors()).extracting(error -> error.field())
                        .containsExactly("row[5].legalName"));

        assertThat(countFor(goodKvk)).isZero();
        assertThat(countFor(blankKvk)).isZero();
    }

    /// With a mapping error elsewhere the sheet is gated before the seam, and that gate too addresses each error by its
    /// row's real sheet row.
    @Test
    void importParsedRows_nonContiguousRows_gateErrorUsesRealSheetRow() {
        var noKvk = noIdentifierRow(2);
        var kvk = OnboardingFixtures.uniqueKvkNumber();
        var blankName = new ImportRow(5, Map.of("naam", "  ", "kvk", kvk, "contact e-mail", "blank@acme.example",
                "contact volledige naam", "Alice Applicant"));

        assertThatExceptionOfType(BulkImportValidationException.class)
                .isThrownBy(() -> service.importParsedRows(List.of(noKvk, blankName), UUID.randomUUID()))
                .satisfies(ex -> {
                    var fields = ex.errors().stream().map(error -> error.field()).toList();
                    assertThat(fields).contains("row[2].identifier", "row[5].legalName")
                            .doesNotContain("row[3].legalName");
                });

        assertThat(countFor(kvk)).isZero();
    }

    @Test
    void importParsedRows_kboChecksumOnMappedRowAndMappingErrorElsewhere_bothReported() {
        var noKvk = noIdentifierRow(2);
        var badChecksum = new ImportRow(3, Map.of("naam", "Bad Kbo", "landcode", "BE", "kbo", "0439291126",
                "contact e-mail", "k@acme.example", "contact volledige naam", "Alice Applicant"));

        assertThatExceptionOfType(BulkImportValidationException.class)
                .isThrownBy(() -> service.importParsedRows(List.of(noKvk, badChecksum), UUID.randomUUID()))
                .satisfies(ex -> assertThat(ex.errors()).extracting(error -> error.field())
                        .contains("row[2].identifier", "row[3].identifiers"));
    }

    @Test
    void importParsedRows_kvkWithLetters_refusedOnKvkColumnPersistingNothing() {
        assertThatExceptionOfType(BulkImportValidationException.class)
                .isThrownBy(() -> service.importParsedRows(List.of(row(2, "ABCDEFGH", "abc@acme.example")),
                        UUID.randomUUID()))
                .satisfies(ex -> assertThat(ex.errors()).singleElement().satisfies(error -> {
                    assertThat(error.field()).isEqualTo("row[2].identifiers");
                    assertThat(error.column()).isEqualTo("KVK");
                    assertThat(error.key()).isEqualTo("onboarding.validation.kvkNumber.patternValue");
                }));

        assertThat(countFor("ABCDEFGH")).isZero();
    }

    /// The gate reads the KvK number off the minted identifier, separators stripped; the report names the cell as
    /// typed, so the admin can find it in the sheet.
    @Test
    void importParsedRows_kvkWithSeparators_namesTheCellAsTyped() {
        assertThatExceptionOfType(BulkImportValidationException.class)
                .isThrownBy(() -> service.importParsedRows(List.of(row(2, "1234-567", "dash@acme.example")),
                        UUID.randomUUID()))
                .satisfies(ex -> assertThat(ex.errors()).singleElement().satisfies(error -> {
                    assertThat(error.key()).isEqualTo("onboarding.validation.kvkNumber.patternValue");
                    assertThat(error.params()).containsOnly(entry("kvkNumber", "1234-567"));
                }));
    }

    @Test
    void importParsedRows_kvkOfSevenOrNineDigits_refusedPersistingNothing() {
        assertThatExceptionOfType(BulkImportValidationException.class)
                .isThrownBy(() -> service.importParsedRows(
                        List.of(row(2, "1234567", "seven@acme.example"), row(3, "123456789", "nine@acme.example")),
                        UUID.randomUUID()))
                .satisfies(ex -> assertThat(ex.errors())
                        .extracting(ViolationError::field, ViolationError::column, ViolationError::key)
                        .containsExactly(
                                tuple("row[2].identifiers", "KVK",
                                        "onboarding.validation.kvkNumber.patternValue"),
                                tuple("row[3].identifiers", "KVK",
                                        "onboarding.validation.kvkNumber.patternValue")));

        assertThat(countFor("1234567")).isZero();
        assertThat(countFor("123456789")).isZero();
    }

    @Test
    void importParsedRows_hrbWithLetters_refusedOnHrbColumnPersistingNothing() {
        assertThatExceptionOfType(BulkImportValidationException.class)
                .isThrownBy(() -> service.importParsedRows(List.of(hrbRow(2, "12AB")), UUID.randomUUID()))
                .satisfies(ex -> assertThat(ex.errors()).singleElement().satisfies(error -> {
                    assertThat(error.field()).isEqualTo("row[2].identifiers");
                    assertThat(error.column()).isEqualTo("Registernummer");
                    assertThat(error.key()).isEqualTo("onboarding.validation.registerNumber.patternValue");
                }));

        assertThat(countForEuid("12AB")).isZero();
    }

    @Test
    void importParsedRows_allDigitHrb_imports() {
        var hrb = OnboardingFixtures.uniqueKvkNumber();

        var result = service.importParsedRows(List.of(hrbRow(2, hrb)), UUID.randomUUID());

        assertThat(result.created()).hasSize(1);
        assertThat(countForEuid(hrb)).isEqualTo(1);
    }
}
