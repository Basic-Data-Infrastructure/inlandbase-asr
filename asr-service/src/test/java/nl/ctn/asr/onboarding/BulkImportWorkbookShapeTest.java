package nl.ctn.asr.onboarding;

import java.io.ByteArrayInputStream;
import java.util.ArrayList;
import java.util.List;

import org.bdinetwork.asr.onboarding.exceptions.BulkImportHeaderMismatchException;
import org.bdinetwork.asr.onboarding.exceptions.BulkImportInvalidWorkbookException;
import org.bdinetwork.asr.onboarding.exceptions.BulkImportMissingHeaderException;
import org.bdinetwork.asr.onboarding.exceptions.BulkImportMultipleSheetsException;
import org.bdinetwork.asr.onboarding.exceptions.BulkImportRowTooWideException;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatExceptionOfType;

/// The strict workbook-shape gate on bulk import (COMP-587, for COMP-568/570/573; COMP-569 was closed Won't Do, since
/// an `.xlsx` row has no column count to check — only the weaker stray-content rule below survives it). COMP-119 settled
/// that the served template must be used exactly as issued, reversing the parser's earlier tolerance of reordered,
/// missing and extra columns — so these assertions pin the reversal in place. A workbook that fails any of them is
/// refused whole, before a single row is mapped, and nothing is persisted.
///
/// @implNote Workbooks are built in memory rather than committed as fixtures: the shapes under test are defined by their
///           divergence from [ImportTemplate#COLUMNS], so deriving them from that list keeps them correct when the
///           template changes. A binary fixture would silently stop testing what its name claims.
class BulkImportWorkbookShapeTest {

    /// No seam is reached: every case here is refused during parse, so the collaborators stay null.
    @SuppressWarnings("NullAway")
    private final BulkImportService service = new BulkImportService(new ImportRowMapper(), null, null, null, null);

    @Test
    void parse_multiSheetWorkbook_isRefused() {
        var xlsx = BulkImportWorkbooks.ofSheets(List.of(templateSheet("Sheet1"), templateSheet("Sheet2")));

        assertThatExceptionOfType(BulkImportMultipleSheetsException.class)
                .isThrownBy(() -> service.parse(new ByteArrayInputStream(xlsx), "two-sheets.xlsx"))
                .satisfies(e -> assertThat(e.getSheets()).isEqualTo(2))
                .withMessageContaining("exactly one sheet");
    }

    @Test
    void parse_reorderedHeaders_isRefused() {
        var reordered = new ArrayList<>(ImportTemplate.COLUMNS);
        reordered.add(reordered.remove(0)); // "Naam" to the back: same set, different order

        assertThatExceptionOfType(BulkImportHeaderMismatchException.class)
                .isThrownBy(() -> service.parse(new ByteArrayInputStream(BulkImportWorkbooks.of(reordered, List.of())),
                        "reordered.xlsx"))
                .satisfies(e -> assertThat(e.getExpectedHeaders()).isEqualTo(ImportTemplate.COLUMNS))
                .withMessageContaining("in order");
    }

    @Test
    void parse_extraTrailingColumn_isRefused() {
        var withExtra = new ArrayList<>(ImportTemplate.COLUMNS);
        withExtra.add("Eigen notitie");

        assertThatExceptionOfType(BulkImportHeaderMismatchException.class)
                .isThrownBy(() -> service.parse(new ByteArrayInputStream(BulkImportWorkbooks.of(withExtra, List.of())),
                        "extra-column.xlsx"))
                .withMessageContaining("match the import template exactly");
    }

    @Test
    void parse_missingColumn_isRefused() {
        var missingOne = new ArrayList<>(ImportTemplate.COLUMNS);
        missingOne.remove(missingOne.size() - 1);

        assertThatExceptionOfType(BulkImportHeaderMismatchException.class)
                .isThrownBy(() -> service.parse(new ByteArrayInputStream(BulkImportWorkbooks.of(missingOne, List.of())),
                        "missing-column.xlsx"))
                .withMessageContaining("match the import template exactly");
    }

    /// Header casing and padding are still forgiven — only structure is strict. An admin who retypes a heading in a
    /// different case has not changed the template's shape.
    @Test
    void parse_headersDifferingOnlyInCaseAndPadding_isAccepted() {
        var noisy = ImportTemplate.COLUMNS.stream().map(column -> "  " + column.toUpperCase(java.util.Locale.ROOT))
                .toList();

        assertThatCode(
                () -> service.parse(new ByteArrayInputStream(BulkImportWorkbooks.of(noisy, List.of())), "shouty.xlsx"))
                .doesNotThrowAnyException();
    }

    @Test
    void parse_dataRowWiderThanTheTemplate_isRefused() {
        // full template width first, so the extra cell really does sit past the last column
        var overWide = new ArrayList<>(java.util.Collections.nCopies(ImportTemplate.COLUMNS.size(), ""));
        overWide.set(ImportTemplate.COLUMNS.indexOf("Naam"), "Vorm Probe B.V.");
        overWide.set(ImportTemplate.COLUMNS.indexOf("KVK"), "81234567");
        overWide.set(ImportTemplate.COLUMNS.indexOf("Contact e-mail"), "probe@vorm.example");
        overWide.add("stowaway");

        assertThatExceptionOfType(BulkImportRowTooWideException.class)
                .isThrownBy(() -> service.parse(
                        new ByteArrayInputStream(BulkImportWorkbooks.of(ImportTemplate.COLUMNS, List.of(overWide))),
                        "wide-row.xlsx"))
                .satisfies(e -> {
                    assertThat(e.getRow()).isEqualTo(2);
                    assertThat(e.getColumn()).isEqualTo(ImportTemplate.COLUMNS.size() + 1);
                })
                .withMessageContaining("past the import template's last column");
    }

    /// An annotation past the template is refused, not ignored. Admins do keep reminders and remarks off to the side,
    /// and the parser could simply drop them — but content out there means the workbook is not the issued template, and
    /// the admin should know that before the import runs.
    @Test
    void parse_annotationPastTheTemplate_isRefused() {
        var annotated = new ArrayList<>(java.util.Collections.nCopies(ImportTemplate.COLUMNS.size(), ""));
        annotated.set(ImportTemplate.COLUMNS.indexOf("Naam"), "Vorm Probe B.V.");
        annotated.set(ImportTemplate.COLUMNS.indexOf("KVK"), "81234567");
        annotated.set(ImportTemplate.COLUMNS.indexOf("Contact e-mail"), "probe@vorm.example");
        annotated.add("navragen bij Jan"); // the admin's own note, two columns past the template

        assertThatExceptionOfType(BulkImportRowTooWideException.class)
                .isThrownBy(() -> service.parse(
                        new ByteArrayInputStream(BulkImportWorkbooks.of(ImportTemplate.COLUMNS, List.of(annotated))),
                        "annotated.xlsx"))
                .withMessageContaining("past the import template's last column");
    }

    /// Whitespace past the template is not an annotation. A lone space is indistinguishable from an empty cell on
    /// screen, so refusing it would be a rejection the admin cannot see the cause of, let alone fix.
    @Test
    void parse_whitespaceOnlyCellPastTheTemplate_isAccepted() {
        var padded = new ArrayList<>(java.util.Collections.nCopies(ImportTemplate.COLUMNS.size(), ""));
        padded.set(ImportTemplate.COLUMNS.indexOf("Naam"), "Vorm Probe B.V.");
        padded.set(ImportTemplate.COLUMNS.indexOf("KVK"), "81234567");
        padded.set(ImportTemplate.COLUMNS.indexOf("Contact e-mail"), "probe@vorm.example");
        padded.add("   ");

        var rows = service.parse(
                new ByteArrayInputStream(BulkImportWorkbooks.of(ImportTemplate.COLUMNS, List.of(padded))),
                "padded.xlsx");

        assertThat(rows).hasSize(1);
    }

    /// A cell record past the template that holds nothing is not data, and must not be refused. Excel leaves one behind
    /// wherever the admin typed into a column and later cleared it — invisible on screen, so a rejection citing it would
    /// be unanswerable. Only a non-blank value out there is a real stray.
    @Test
    void parse_blankCellRecordPastTheTemplate_isAccepted() {
        var withEmptyStowaway = new ArrayList<>(java.util.Collections.nCopies(ImportTemplate.COLUMNS.size(), ""));
        withEmptyStowaway.set(ImportTemplate.COLUMNS.indexOf("Naam"), "Vorm Probe B.V.");
        withEmptyStowaway.set(ImportTemplate.COLUMNS.indexOf("KVK"), "81234567");
        withEmptyStowaway.set(ImportTemplate.COLUMNS.indexOf("Contact e-mail"), "probe@vorm.example");
        withEmptyStowaway.add(""); // the cleared cell: a record exists, it just holds nothing

        var rows = service.parse(new ByteArrayInputStream(
                BulkImportWorkbooks.of(ImportTemplate.COLUMNS, List.of(withEmptyStowaway))), "cleared-cell.xlsx");

        assertThat(rows).hasSize(1);
    }

    /// The width rule is a ceiling, not an equality. A row that leaves the optional identifier columns blank is
    /// narrower than the template — POI measures width from the last populated cell — and must still import; the
    /// template's own worked examples are exactly that shape.
    @Test
    void parse_dataRowWithTrailingBlanks_isAccepted() {
        var sparse = cellsFor("81234567"); // KBO, HRB, Registergericht and everything after the e-mail left empty

        var rows = service.parse(
                new ByteArrayInputStream(BulkImportWorkbooks.of(ImportTemplate.COLUMNS, List.of(sparse))),
                "sparse.xlsx");

        assertThat(rows).hasSize(1);
    }

    /// One data row's cells, positioned to [ImportTemplate#COLUMNS], carrying only what an NL row needs.
    private static List<String> cellsFor(String kvk) {
        var cells = new ArrayList<String>();
        for (var column : ImportTemplate.COLUMNS) {
            cells.add(switch (column) {
            case "Naam" -> "Vorm Probe B.V.";
            case "KVK" -> kvk;
            case "Contact e-mail" -> "probe@vorm.example";
            case "Contact volledige naam" -> "Pia Probe";
            default -> "";
            });
        }
        // trim the trailing empties, so the row really is narrower than the template on the sheet
        while (!cells.isEmpty() && cells.getLast().isEmpty()) {
            cells.removeLast();
        }
        return cells;
    }

    @Test
    void parse_missingHeaderRow_isRefused() {
        var emptySheet = BulkImportWorkbooks.of(List.of(), List.of());

        assertThatExceptionOfType(BulkImportMissingHeaderException.class)
                .isThrownBy(() -> service.parse(new ByteArrayInputStream(emptySheet), "missing-header.xlsx"))
                .withMessageContaining("has no header row");
    }

    @Test
    void parse_nonXlsxExtension_isRefused() {
        var xlsx = BulkImportWorkbooks.of(ImportTemplate.COLUMNS, List.of());

        assertThatExceptionOfType(BulkImportInvalidWorkbookException.class)
                .isThrownBy(() -> service.parse(new ByteArrayInputStream(xlsx), "spreadsheet.csv"))
                .withMessageContaining("Only .xlsx files are accepted");
    }

    @Test
    void parse_corruptBytes_isRefused() {
        var corrupt = "not a real spreadsheet".getBytes(java.nio.charset.StandardCharsets.UTF_8);

        assertThatExceptionOfType(BulkImportInvalidWorkbookException.class)
                .isThrownBy(() -> service.parse(new ByteArrayInputStream(corrupt), "corrupt.xlsx"))
                .withMessageContaining("not a readable .xlsx workbook");
    }

    private static BulkImportWorkbooks.Sheet templateSheet(String name) {
        return new BulkImportWorkbooks.Sheet(name, ImportTemplate.COLUMNS, List.of());
    }
}
