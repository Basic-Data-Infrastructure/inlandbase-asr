package nl.ctn.asr.onboarding;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.ws.rs.ServiceUnavailableException;

import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.bdinetwork.asr.backgroundtask.BackgroundTasks;
import org.bdinetwork.asr.backgroundtask.TaskKind;
import org.bdinetwork.asr.backgroundtask.TaskOutcome;
import org.bdinetwork.asr.error.ProblemException;
import org.bdinetwork.asr.error.ViolationError;
import org.bdinetwork.asr.onboarding.ApplicantAccountProvisioner;
import org.bdinetwork.asr.onboarding.IntakeRow;
import org.bdinetwork.asr.onboarding.OnboardingIntake;
import org.bdinetwork.asr.onboarding.dto.CreateOnboardingReq;
import org.bdinetwork.asr.onboarding.dto.OnboardingReqResp;
import org.bdinetwork.asr.onboarding.exceptions.AccountProvisioningFailedException;
import org.bdinetwork.asr.onboarding.exceptions.ActiveParticipantExistsException;
import org.bdinetwork.asr.onboarding.exceptions.BulkImportHeaderMismatchException;
import org.bdinetwork.asr.onboarding.exceptions.BulkImportInvalidWorkbookException;
import org.bdinetwork.asr.onboarding.exceptions.BulkImportMissingHeaderException;
import org.bdinetwork.asr.onboarding.exceptions.BulkImportMultipleSheetsException;
import org.bdinetwork.asr.onboarding.exceptions.BulkImportRowTooWideException;
import org.bdinetwork.asr.onboarding.exceptions.BulkImportTooManyRowsException;
import org.bdinetwork.asr.onboarding.exceptions.BulkImportUploadTooLargeException;
import org.bdinetwork.asr.onboarding.exceptions.BulkImportValidationException;
import org.bdinetwork.asr.onboarding.exceptions.DuplicateOnboardingRequestException;
import org.jboss.logging.Logger;
import org.jspecify.annotations.Nullable;

import io.quarkus.narayana.jta.QuarkusTransaction;
import nl.ctn.asr.onboarding.dto.BulkImportIdentityServiceUnavailableResp;
import nl.ctn.asr.onboarding.dto.BulkImportRowsRejectedResp;
import nl.ctn.asr.onboarding.dto.BulkImportSucceededResp;
import nl.ctn.asr.onboarding.dto.ImportAcceptedResp;
import nl.ctn.asr.onboarding.dto.ImportRowErrorResp;
import nl.ctn.asr.onboarding.dto.ImportRowWarningResp;
import nl.ctn.asr.onboarding.dto.RequestWarningResp;
import nl.ctn.asr.onboarding.dto.RowWarningResp;
import nl.ctn.asr.onboarding.dto.SingleRequestResultResp;

/// A service that runs a spreadsheet bulk import as a check on the request and a commit as a
/// [TaskKind#BULK_IMPORT] Background Task (TDR-CORE-0085). The check parses the `.xlsx`, maps each row for intake,
/// probes Keycloak and gates every row through [OnboardingIntake#validateRows]. The commit creates every row in one
/// transaction, or persists nothing.
///
/// @apiNote The commit hands the whole batch to [OnboardingIntake#importAll] in a transaction of its own, under
///          [BulkImportLimits#transactionTimeout].
///
///          This class owns the POI parsing and the row-to-DTO mapping; validation, the account saga and the intake
///          transaction live behind the seam. A row the mapper cannot handle is collected as a row error, merged by row
///          with every row's gate errors, and raised as one [BulkImportValidationException], because mapping is part of
///          the intake-grade gate. A whole-file failure raises
///          [org.bdinetwork.asr.error.ValidationProblemException] subclasses, which the central
///          [org.bdinetwork.asr.error.GlobalExceptionMapper] renders as an RFC 9457 problem detail. Every check failure
///          is raised before a task exists, so it leaves no task row.
/// @implNote [OnboardingIntake#importAll] gates again inside its transaction. A row that passed the check and fails
///           there — an organisation that became an active participant meanwhile — fails the task with a
///           [BulkImportRowsRejectedResp] outcome carrying its row errors.
@ApplicationScoped
public class BulkImportService {

    private static final Logger log = Logger.getLogger(BulkImportService.class);

    /// Translation key of the gate's empty-identifier-list violation, which restates an unmappable row's own error.
    private static final String IDENTIFIERS_NOT_EMPTY_KEY = "onboarding.validation.identifiers.notEmpty";

    /// Translation key of the gate's "a participant already holds this identifier" violation.
    private static final String ACTIVE_PARTICIPANT_KEY = "onboarding.request.activeParticipantExists";

    /// The parameter naming the identifier in [#ACTIVE_PARTICIPANT_KEY]'s and the duplicate warning's message.
    private static final String IDENTIFIER_PARAM = "identifier";

    /// The exact header row an upload must carry: [ImportTemplate#COLUMNS] normalised (trimmed, lower-cased), in the
    /// template's own order. Package-visible so a test can assert the generated template still matches what the parser
    /// demands; drift between the two fails the build rather than the next admin's upload.
    static final List<String> EXPECTED_HEADERS = normalisedHeaders(ImportTemplate.COLUMNS);

    /// The header row of the template issued up to 2026-08, normalised: the only other shape an upload may carry.
    static final List<String> LEGACY_HRB_HEADERS = normalisedHeaders(ImportTemplate.LEGACY_HRB_COLUMNS);

    private static final String LEGACY_HRB_HEADER = normalisedHeader(ImportTemplate.LEGACY_HRB);
    private static final String REGISTERART_HEADER = normalisedHeader(ImportTemplate.REGISTERART);
    private static final String REGISTERNUMMER_HEADER = normalisedHeader(ImportTemplate.REGISTERNUMMER);

    /// The `row[N].` prefix the intake gate puts on every field it reports; group 1 captures N.
    private static final Pattern ROW_PREFIX = Pattern.compile("^row\\[(\\d+)]\\.");

    /// A seam error's `row[N].<field>` address, split into the row number, the field path and its leading API field.
    private static final Pattern ROW_FIELD = Pattern.compile("^row\\[(\\d+)]\\.((\\w+).*)$");

    /// The params in which the gate names an identifier's number. The gate reads them off the minted identifier, which
    /// has its separators stripped, so the report swaps in the cell as typed and the admin can find it in the sheet.
    private static final Set<String> ENTERED_NUMBER_PARAMS = Set.of("enterpriseNumber", "kvkNumber", "registerNumber");

    /// The sheet row the single form's one-row batch is filed under; the form's errors and warning carry no row, so any
    /// will do.
    private static final int SINGLE_FORM_ROW = 2;

    private final ImportRowMapper rowMapper;
    private final OnboardingIntake onboardingRequests;
    private final ApplicantAccountProvisioner accountProvisioner;
    private final BackgroundTasks backgroundTasks;
    private final BulkImportLimits limits;

    BulkImportService(
            ImportRowMapper rowMapper,
            OnboardingIntake onboardingRequests,
            ApplicantAccountProvisioner accountProvisioner,
            BackgroundTasks backgroundTasks,
            BulkImportLimits limits) {
        this.rowMapper = rowMapper;
        this.onboardingRequests = onboardingRequests;
        this.accountProvisioner = accountProvisioner;
        this.backgroundTasks = backgroundTasks;
        this.limits = limits;
    }

    /// Checks the uploaded `.xlsx` and starts the commit of every data row of its first sheet as a Background Task.
    ///
    /// @param xlsx     the uploaded workbook stream
    /// @param filename the original filename, for the `.xlsx` file gate and the task's label
    /// @param adminSub the importing admin's Keycloak sub, stamped as createdBy and owning the task
    /// @return the started task's id and the number of rows it commits
    /// @throws BulkImportUploadTooLargeException                   when the upload exceeds
    ///                                                             [BulkImportLimits#maxUploadBytes], before any
    ///                                                             parsing, with nothing persisted
    /// @throws BulkImportTooManyRowsException                      when the parsed row count exceeds
    ///                                                             [BulkImportLimits#maxRows], before any row is mapped
    ///                                                             or imported, with nothing persisted
    /// @throws org.bdinetwork.asr.error.ValidationProblemException for any other whole-file failure, with nothing
    ///                                                             persisted
    /// @throws BulkImportValidationException                       when any row fails the intake-grade gate, with
    ///                                                             nothing persisted
    /// @throws jakarta.ws.rs.WebApplicationException               503 when Keycloak is unreachable
    public ImportAcceptedResp importWorkbook(InputStream xlsx, @Nullable String filename, UUID adminSub) {
        var checked = check(xlsx, filename);
        var taskId = backgroundTasks.start(TaskKind.BULK_IMPORT, Objects.requireNonNullElse(filename, ""),
                checked.total(), adminSub, () -> commitAsTask(checked, adminSub));
        return new ImportAcceptedResp(taskId, checked.total());
    }

    /// A workbook that passed every synchronous check, ready to commit.
    ///
    /// @param rows       the parsed data rows, in sheet order
    /// @param intakeRows the rows mapped for intake, aligned with `rows`
    record CheckedImport(List<ImportRow> rows, List<IntakeRow> intakeRows) {

        int total() {
            return rows.size();
        }
    }

    /// A commit that persisted every row. A warning overlays `created` rather than partitioning it, so a row that
    /// tripped the soft duplicate guard appears in both lists.
    ///
    /// @param created  the ids of the created requests, in sheet order
    /// @param warnings the duplicate-open-request warnings, empty when the file was clean
    record CommittedImport(List<UUID> created, List<RowWarningResp> warnings) {
    }

    /// Runs every synchronous check on the uploaded workbook: the byte cap, parsing, the row cap and [#checkRows].
    ///
    /// @throws BulkImportUploadTooLargeException when the upload exceeds [BulkImportLimits#maxUploadBytes]
    /// @throws BulkImportTooManyRowsException    when the parsed row count exceeds [BulkImportLimits#maxRows]
    CheckedImport check(InputStream xlsx, @Nullable String filename) {
        var rows = parse(new ByteArrayInputStream(readWithinLimit(xlsx)), filename);
        if (rows.size() > limits.maxRows()) {
            throw new BulkImportTooManyRowsException(rows.size(), limits.maxRows(),
                    "The upload has " + rows.size() + " data row(s), exceeding the maximum of " + limits.maxRows());
        }
        return checkRows(rows);
    }

    /// Reads the whole upload into memory, rejecting it before any byte is handed to the workbook parser once it
    /// exceeds [BulkImportLimits#maxUploadBytes].
    private byte[] readWithinLimit(InputStream xlsx) {
        long capBytes = limits.maxUploadBytes();
        try {
            // read one byte past the cap: a body sized exactly at the cap must pass, one byte over must not
            byte[] readUpToCapPlusOne = xlsx.readNBytes(Math.toIntExact(capBytes) + 1);
            if (readUpToCapPlusOne.length > capBytes) {
                throw new BulkImportUploadTooLargeException(capBytes,
                        "The upload exceeds the maximum size of " + capBytes + " bytes");
            }
            return readUpToCapPlusOne;
        } catch (IOException e) {
            throw new BulkImportInvalidWorkbookException("Could not read the uploaded file", e);
        }
    }

    /// Checks already-parsed rows and commits them on the calling thread: [#checkRows], then [#commit].
    CommittedImport importParsedRows(List<ImportRow> rows, UUID adminSub) {
        return commit(checkRows(rows), adminSub);
    }

    /// Maps already-parsed rows and gates them through [OnboardingIntake#validateRows], persisting nothing. A sheet
    /// with an unmappable row reports its mapping errors together with every row's intake-gate errors.
    ///
    /// @implNote A sheet without a mapping error probes Keycloak before it is gated, so a down Keycloak answers 503
    ///           rather than a 400 for a row the admin could not have fixed anyway.
    /// @throws BulkImportValidationException         when any row fails mapping or the intake-grade gate
    /// @throws jakarta.ws.rs.WebApplicationException 503 when Keycloak is unreachable
    CheckedImport checkRows(List<ImportRow> rows) {
        var intakeRows = new ArrayList<IntakeRow>(rows.size());
        var mappingErrors = new ArrayList<ViolationError>();
        for (var row : rows) {
            var mapped = rowMapper.map(row.cells());
            intakeRows.add(new IntakeRow(row.number(), mapped.request(), mapped.applicantEmail()));
            var reason = mapped.unmappableReason();
            if (reason != null) {
                mappingErrors.add(new ViolationError(rowField(row.number(), "identifier"), reason.message(),
                        reason.key(), mapped.unmappableColumn(), mapped.unmappableParams()));
            }
        }
        if (!mappingErrors.isEmpty()) {
            throw new BulkImportValidationException(withGateErrors(mappingErrors, intakeRows, rows));
        }
        accountProvisioner.assertLive();
        var gateErrors = onboardingRequests.validateRows(intakeRows);
        if (!gateErrors.isEmpty()) {
            throw new BulkImportValidationException(withColumns(gateErrors, rows));
        }
        return new CheckedImport(List.copyOf(rows), List.copyOf(intakeRows));
    }

    /// Commits a checked import as the Background Task's work, in a transaction of its own under
    /// [BulkImportLimits#transactionTimeout], and turns how it ended into the task's outcome.
    ///
    /// @implNote Only the failures a bulk import names are mapped here: rejected rows, and the identity service's —
    ///           Keycloak down at the commit's liveness probe, or an account it could not provision. Anything else — the
    ///           transaction timeout among them — propagates, and [BackgroundTasks] ends the task with its generic
    ///           failure key.
    TaskOutcome commitAsTask(CheckedImport checked, UUID adminSub) {
        int timeoutSeconds = Math.toIntExact(Math.max(1, limits.transactionTimeout().toSeconds()));
        try {
            var result = QuarkusTransaction.requiringNew().timeout(timeoutSeconds)
                    .call(() -> commit(checked, adminSub));
            return TaskOutcome.succeeded(new BulkImportSucceededResp(result.created(),
                    result.warnings().stream().map(ImportRowWarningResp::of).toList()));
        } catch (BulkImportValidationException rejected) {
            return TaskOutcome.failed(
                    new BulkImportRowsRejectedResp(rejected.errors().stream().map(ImportRowErrorResp::of).toList()));
        } catch (ServiceUnavailableException | AccountProvisioningFailedException identityServiceFailed) {
            log.warnf(identityServiceFailed, "Bulk import commit failed on the identity service");
            return TaskOutcome.failed(new BulkImportIdentityServiceUnavailableResp());
        }
    }

    /// Creates every checked row through [OnboardingIntake#importAll], which gates them again in its transaction.
    ///
    /// @return the created request ids and any duplicate-open warnings
    /// @throws BulkImportValidationException when a row fails the in-transaction gate, its errors naming their column
    CommittedImport commit(CheckedImport checked, UUID adminSub) {
        var rows = checked.rows();
        var intakeRows = checked.intakeRows();
        List<OnboardingReqResp> created;
        try {
            created = onboardingRequests.importAll(intakeRows, adminSub);
        } catch (BulkImportValidationException rejected) {
            throw new BulkImportValidationException(withColumns(rejected.errors(), rows));
        }
        var warnings = new ArrayList<RowWarningResp>();
        for (int index = 0; index < created.size(); index++) {
            var cells = rows.get(index).cells();
            var intakeRow = intakeRows.get(index);
            rowWarning(intakeRow.sheetRow(), created.get(index),
                    ImportRowMapper.identifierAsEntered(cells).orElseThrow(),
                    ImportRowMapper.identifierColumn(cells).orElse(null)).ifPresent(warnings::add);
        }
        return new CommittedImport(created.stream().map(OnboardingReqResp::id).toList(), warnings);
    }

    /// Merges the mapping errors with every row's intake-gate errors, each naming its template column, ordered by row,
    /// then field, then message.
    ///
    /// @implNote An unmapped row reaches the gate with an empty identifier list, so the gate's identifiers-not-empty
    ///           error for it restates the mapping error and is dropped.
    private List<ViolationError> withGateErrors(
            List<ViolationError> mappingErrors,
            List<IntakeRow> intakeRows,
            List<ImportRow> rows) {
        var restated = mappingErrors.stream().map(error -> rowField(rowOf(error), "identifiers"))
                .collect(Collectors.toSet());
        var gateErrors = onboardingRequests.validateRows(intakeRows).stream()
                .filter(error -> !(IDENTIFIERS_NOT_EMPTY_KEY.equals(error.key()) && restated.contains(error.field())))
                .toList();
        var errors = new ArrayList<>(mappingErrors);
        errors.addAll(withColumns(gateErrors, rows));
        errors.sort(Comparator.comparingInt(BulkImportService::rowOf).thenComparing(ViolationError::field)
                .thenComparing(ViolationError::message));
        return errors;
    }

    private static String rowField(int sheetRow, String field) {
        return "row[" + sheetRow + "]." + field;
    }

    /// Creates one onboarding request on an applicant's behalf through [OnboardingIntake#importAll] with a one-row
    /// batch, so the account is provisioned as an admin invitation and the invitation mail goes out, exactly as for a
    /// bulk row.
    ///
    /// @param request           the already country-mapped intake request, its intake country stamped
    /// @param enteredIdentifier the identifier as the admin typed it into the form (the KvK or enterprise number, the
    ///                          German court, register type and number), which a participant-exists error and a
    ///                          duplicate warning name
    /// @param applicantEmail    the applicant's email
    /// @param adminSub          the creating admin's Keycloak sub, stamped as createdBy
    /// @return the created request's id and its duplicate-open-request warning, if any
    /// @throws SingleRequestValidationException when the request fails the intake-grade gate, its errors addressed by
    ///                                          bare field name
    SingleRequestResultResp importSingle(
            CreateOnboardingReq request,
            EnteredIdentifier enteredIdentifier,
            String applicantEmail,
            UUID adminSub) {
        try {
            var created = onboardingRequests
                    .importAll(List.of(new IntakeRow(SINGLE_FORM_ROW, request, applicantEmail)), adminSub)
                    .getFirst();
            var warning = rowWarning(SINGLE_FORM_ROW, created, enteredIdentifier, null)
                    .map(RequestWarningResp::of).orElse(null);
            return new SingleRequestResultResp(created.id(), warning);
        } catch (BulkImportValidationException rowErrors) {
            throw new SingleRequestValidationException(rowErrors.errors().stream()
                    .map(BulkImportService::withoutRowPrefix)
                    .map(error -> ACTIVE_PARTICIPANT_KEY.equals(error.key()) ? asEntered(error, enteredIdentifier)
                            : error)
                    .toList());
        }
    }

    private static int rowOf(ViolationError error) {
        var matcher = ROW_PREFIX.matcher(error.field());
        return matcher.find() ? Integer.parseInt(matcher.group(1)) : Integer.MAX_VALUE;
    }

    /// Names the template column of the cell each seam error asks the admin to fix, and restates a participant-exists
    /// error in the sheet's own terms. The seam already addresses each error to its sheet row, and the API field path
    /// is kept.
    private static List<ViolationError> withColumns(List<ViolationError> errors, List<ImportRow> rows) {
        var rowsBySheetRow = rows.stream().collect(Collectors.toMap(ImportRow::number, row -> row));
        return errors.stream().map(error -> withColumn(error, rowsBySheetRow)).toList();
    }

    private static ViolationError withColumn(ViolationError error, Map<Integer, ImportRow> rowsBySheetRow) {
        var matcher = ROW_FIELD.matcher(error.field());
        if (!matcher.matches()) {
            return error;
        }
        var row = rowsBySheetRow.get(Integer.parseInt(matcher.group(1)));
        if (row == null) {
            return error;
        }
        var apiField = matcher.group(3);
        var column = "identifiers".equals(apiField)
                ? ImportRowMapper.identifierColumn(row.cells()).orElse(ImportRowMapper.ANY_IDENTIFIER_COLUMN)
                : ImportTemplate.COLUMN_BY_API_FIELD.get(apiField);
        var params = "identifiers".equals(apiField) ? withEnteredNumber(error.params(), row) : error.params();
        var located = new ViolationError(error.field(), error.message(), error.key(), column, params);
        return ACTIVE_PARTICIPANT_KEY.equals(error.key())
                ? asEntered(located, ImportRowMapper.identifierAsEntered(row.cells()).orElse(null))
                : located;
    }

    /// Replaces each [#ENTERED_NUMBER_PARAMS] value with the row's identifier cell as typed, leaving any other param.
    private static Map<String, String> withEnteredNumber(Map<String, String> params, ImportRow row) {
        var cell = ImportRowMapper.identifierCell(row.cells());
        if (cell.isEmpty()) {
            return params;
        }
        var asTyped = new LinkedHashMap<>(params);
        asTyped.replaceAll((name, value) -> ENTERED_NUMBER_PARAMS.contains(name) ? cell.get() : value);
        return asTyped;
    }

    /// A participant-exists error naming the identifier as the admin typed it — into the row's identifier cell, or the
    /// single form's identifier field — rather than the Identifier URI the seam minted from it, which for a German
    /// register entry is an EUID the admin never saw.
    private static ViolationError asEntered(ViolationError error, @Nullable EnteredIdentifier entered) {
        if (entered == null || !error.params().containsKey(IDENTIFIER_PARAM)) {
            return error;
        }
        var params = new LinkedHashMap<>(error.params());
        params.put(IDENTIFIER_PARAM, entered.value());
        return new ViolationError(error.field(), ActiveParticipantExistsException.messageFor(entered.label()),
                error.key(), error.column(), params);
    }

    /// The warning the seam raised on a created request, if any. A duplicate-open-request warning names only the
    /// identifier as the admin typed it, never an organisation. Any other warning passes through as the seam worded it.
    ///
    /// @param column the template column `entered` was typed into, null on the single form
    /// @throws IllegalStateException when the seam raised a warning without its translation key, which no client could
    ///                               word
    /// @implNote Intake mints exactly one identifier from what the admin typed, so a duplicate names that one.
    private static Optional<RowWarningResp> rowWarning(
            int sheetRow,
            OnboardingReqResp created,
            EnteredIdentifier entered,
            @Nullable String column) {
        var warning = created.warning();
        if (warning == null) {
            return Optional.empty();
        }
        var key = created.warningKey();
        if (key == null) {
            throw new IllegalStateException("The intake seam raised a warning without its translation key: " + warning);
        }
        if (!DuplicateOnboardingRequestException.KEY.equals(key)) {
            return Optional.of(new RowWarningResp(sheetRow, warning, key, null, Map.of()));
        }
        return Optional.of(new RowWarningResp(sheetRow,
                DuplicateOnboardingRequestException.messageFor(entered.label()), key, column,
                Map.of(IDENTIFIER_PARAM, entered.value())));
    }

    private static ViolationError withoutRowPrefix(ViolationError error) {
        return new ViolationError(ROW_PREFIX.matcher(error.field()).replaceFirst(""), error.message(), error.key(),
                error.column(), error.params());
    }

    /// Parses the workbook's single sheet into data rows keyed by normalised header name.
    ///
    /// The shape is checked strictly before any row is read: one sheet, a header row equal to [#EXPECTED_HEADERS] in the
    /// template's own order, and no data cell beyond the template's last column. Header text is still matched trimmed
    /// and case-insensitively — only spelling is forgiven, not structure.
    ///
    /// @implNote This parser used to accept reordered, missing and extra columns on purpose, matching headers by name so
    ///           the mapping could not be corrupted by a rearranged sheet. COMP-119 has since settled that the template
    ///           must be used exactly as issued, so tolerance became a defect (COMP-568/569/570/573). Restoring any of
    ///           it needs that decision reversed first.
    List<ImportRow> parse(InputStream xlsx, @Nullable String filename) {
        if (filename != null && !filename.toLowerCase(Locale.ROOT).endsWith(".xlsx")) {
            throw new BulkImportInvalidWorkbookException("Only .xlsx files are accepted");
        }
        try (Workbook workbook = new XSSFWorkbook(xlsx)) {
            requireSingleSheet(workbook);
            var sheet = workbook.getSheetAt(0);
            if (sheet.getPhysicalNumberOfRows() == 0 || sheet.getFirstRowNum() < 0) {
                throw new BulkImportMissingHeaderException("The spreadsheet has no header row");
            }
            var headerRow = sheet.getRow(sheet.getFirstRowNum());
            if (headerRow == null) {
                throw new BulkImportMissingHeaderException("The spreadsheet has no header row");
            }
            var formatter = new DataFormatter();
            var headerByColumn = readHeaders(headerRow, formatter);
            if (headerByColumn.isEmpty()) {
                throw new BulkImportMissingHeaderException("The spreadsheet has no header row");
            }
            var legacyHrb = requireTemplateHeaders(headerByColumn);
            return readDataRows(sheet, headerByColumn, formatter, legacyHrb);
        } catch (ProblemException deliberate) {
            throw deliberate; // a deliberate rejection (e.g. missing header) keeps its own problem code and detail
        } catch (IOException | RuntimeException notAWorkbook) {
            // POI throws assorted IO/runtime exceptions when the bytes are not a
            // readable OOXML workbook (wrong format, corrupt, truncated). Log and
            // chain the cause so a bug in our own parse code is diagnosable instead
            // of being silently masked as a client 400.
            log.debugf(notAWorkbook, "Rejected upload as unreadable .xlsx workbook: %s", notAWorkbook.getMessage());
            throw new BulkImportInvalidWorkbookException("The uploaded file is not a readable .xlsx workbook",
                    notAWorkbook);
        }
    }

    private static Map<Integer, String> readHeaders(Row headerRow, DataFormatter formatter) {
        var headers = new LinkedHashMap<Integer, String>();
        for (var cell : headerRow) {
            var name = formatter.formatCellValue(cell).trim().toLowerCase(Locale.ROOT);
            if (!name.isEmpty()) {
                headers.put(cell.getColumnIndex(), name);
            }
        }
        return headers;
    }

    /// A second sheet is refused rather than ignored (COMP-568): the parser reads only the first, so silently dropping
    /// the rest would import part of what the admin uploaded while reporting success over the whole file.
    private static void requireSingleSheet(Workbook workbook) {
        var sheets = workbook.getNumberOfSheets();
        if (sheets != 1) {
            throw new BulkImportMultipleSheetsException(sheets,
                    "The workbook must contain exactly one sheet, but carries " + sheets);
        }
    }

    /// The header row must be the template's, exactly: same columns, same order, nothing extra and nothing missing
    /// (COMP-570, COMP-573). Reporting the whole expected row rather than the first offending column is deliberate — the
    /// admin's remedy is to start again from the downloaded template, not to patch one heading.
    ///
    /// @return true when the header row is the 2026-08 template's [#LEGACY_HRB_HEADERS] rather than the current one
    /// @implNote The 2026-08 layout is accepted because admins in the field still hold filled copies of it. It was the
    ///           issued template of its day, not a tolerated deviation, so the exact-shape rule still holds for each of
    ///           the two shapes.
    private static boolean requireTemplateHeaders(Map<Integer, String> headerByColumn) {
        var present = List.copyOf(headerByColumn.values());
        if (present.equals(LEGACY_HRB_HEADERS)) {
            return true;
        }
        if (!present.equals(EXPECTED_HEADERS)) {
            throw new BulkImportHeaderMismatchException(ImportTemplate.COLUMNS,
                    "The header row must match the import template exactly, in order: "
                            + String.join(", ", ImportTemplate.COLUMNS));
        }
        return false;
    }

    /// A data row may not carry *data* past the template's last column.
    ///
    /// @implNote COMP-569 asked for the opposite of this — that every row match the template's column count exactly —
    ///           and was closed **Won't Do**, because an `.xlsx` row has no column count to match. What survives is this
    ///           weaker, well-defined rule, which is not what that ticket asked for and should not be read as
    ///           implementing it.
    ///
    ///           A stray annotation is refused rather than ignored: content out there means the workbook is not the
    ///           issued template, and the admin should know that before the import runs.
    ///
    ///           Deliberately a ceiling rather than an equality, and deliberately about content rather than cell count.
    ///           A spreadsheet row has no width: it is a sparse set of cell records, and whether a trailing empty column
    ///           is stored at all depends on invisible history — a cell typed into and later cleared usually leaves a
    ///           record behind, one never touched usually does not. So neither "how many columns does this row have" nor
    ///           an equality against the template is answerable from what the admin sees on screen. Two files that look
    ///           identical can differ. Requiring equality would also reject the ordinary case, since most rows leave the
    ///           optional identifier columns and the trailing `Bron`/`Bron-klantcode` bookkeeping columns blank and so
    ///           end well before column 15. Testing for a non-blank value past the last template column asks the only
    ///           question the admin can actually check: is there something out there?
    private static void requireTemplateWidth(Row row, DataFormatter formatter, int width) {
        var lastCell = row.getLastCellNum(); // exclusive, -1 when the row holds no cell at all
        for (int column = width; column < lastCell; column++) {
            var stray = row.getCell(column);
            if (stray != null && !formatter.formatCellValue(stray).isBlank()) {
                int rowNumber = row.getRowNum() + 1;
                int columnNumber = column + 1;
                throw new BulkImportRowTooWideException(rowNumber, columnNumber,
                        "Row " + rowNumber + " carries a value in column "
                                + columnNumber + ", past the import template's last column ("
                                + ImportTemplate.COLUMNS.getLast() + ", column " + width + ")");
            }
        }
    }

    private static List<ImportRow> readDataRows(
            Sheet sheet,
            Map<Integer, String> headerByColumn,
            DataFormatter formatter,
            boolean legacyHrb) {
        var width = legacyHrb ? LEGACY_HRB_HEADERS.size() : EXPECTED_HEADERS.size();
        var rows = new ArrayList<ImportRow>();
        int firstData = sheet.getFirstRowNum() + 1;
        for (int r = firstData; r <= sheet.getLastRowNum(); r++) {
            var row = sheet.getRow(r);
            if (row == null) {
                continue;
            }
            requireTemplateWidth(row, formatter, width);
            var cells = new LinkedHashMap<String, String>();
            headerByColumn.forEach((column, header) -> {
                Cell cell = row.getCell(column);
                if (cell != null) {
                    cells.put(header, formatter.formatCellValue(cell).trim());
                }
            });
            if (legacyHrb) {
                relayLegacyHrb(cells);
            }
            if (cells.values().stream().anyMatch(value -> !value.isEmpty())) {
                rows.add(new ImportRow(r + 1, cells)); // 1-based sheet row
            }
        }
        return rows;
    }

    /// Rewrites a 2026-08 row into the current layout: a filled HRB cell becomes Registerart `HRB` with the cell as the
    /// Registernummer, which is exactly what that column meant; an empty one is dropped.
    private static void relayLegacyHrb(Map<String, String> cells) {
        var hrb = cells.remove(LEGACY_HRB_HEADER);
        if (hrb != null && !hrb.isBlank()) {
            cells.put(REGISTERART_HEADER, ImportTemplate.LEGACY_HRB);
            cells.put(REGISTERNUMMER_HEADER, hrb);
        }
    }

    private static List<String> normalisedHeaders(List<String> columns) {
        return columns.stream().map(BulkImportService::normalisedHeader).toList();
    }

    private static String normalisedHeader(String column) {
        return column.trim().toLowerCase(Locale.ROOT);
    }
}
