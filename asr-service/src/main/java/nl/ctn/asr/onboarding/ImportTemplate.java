package nl.ctn.asr.onboarding;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.List;
import java.util.Map;

import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.ss.util.CellRangeAddressList;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

import nl.ctn.asr.onboarding.de.DeIdentifierRules;

/// The bulk-import template spreadsheet, generated from the column definition in [#COLUMNS]. The served `.xlsx` is
/// built from that list rather than committed as a binary, so it stays in step with [BulkImportService]'s parser, which
/// matches the same headers normalised.
///
/// @apiNote `ImportTemplateTest` round-trips the generated workbook back through the parser, so a change on either side
///          that breaks the other fails the build. The worked example rows cover the whole identifier precedence of
///          [ImportRowMapper] (NL KvK, BE KBO, DE Registerart and Registernummer with Registergericht) and the
///          contact-name fallback columns. `Bron` and `Bron-klantcode` are there for the user's own bookkeeping; the
///          parser ignores them.
final class ImportTemplate {

    /// The download filename served to the admin.
    static final String FILENAME = "ctn-import-template.xlsx";

    static final String KVK = "KVK";
    static final String KBO = "KBO";
    static final String REGISTERART = "Registerart";
    static final String REGISTERNUMMER = "Registernummer";
    static final String REGISTERGERICHT = "Registergericht";

    /// The ordered display headers of the template's single row of column titles, and — normalised — the only header
    /// row the parser accepts (COMP-587). `BulkImportService.EXPECTED_HEADERS` is derived from this list, and
    /// `ImportTemplateTest` asserts the generated workbook still matches it, because drift between the served template
    /// and the parser locks every admin out of bulk import rather than degrading gracefully.
    static final List<String> COLUMNS = List.of("Naam", "Adres", "Postcode", "Plaats", "Landcode", KVK, KBO,
            REGISTERART, REGISTERNUMMER, REGISTERGERICHT, "Contact e-mail", "Contact volledige naam",
            "Contact voornaam", "Contact achternaam",
            "Bron", "Bron-klantcode");

    /// The single identifier column of the template issued up to 2026-08, which held a German HRB number on its own.
    static final String LEGACY_HRB = "HRB";

    /// The header row of the template issued up to 2026-08: [#COLUMNS] with one [#LEGACY_HRB] column where
    /// [#REGISTERART] and [#REGISTERNUMMER] now stand. Admins in the field still hold it, so the parser accepts it as
    /// the one alternative shape and reads its HRB cell as Registerart `HRB` with that cell as the Registernummer.
    static final List<String> LEGACY_HRB_COLUMNS = COLUMNS.stream()
            .filter(column -> !column.equals(REGISTERNUMMER))
            .map(column -> column.equals(REGISTERART) ? LEGACY_HRB : column)
            .toList();

    /// The template column a row error names, by the intake API field the failure is raised on. A field not listed is
    /// not a template column and is reported without one. `identifiers` is absent on purpose: which of KVK, KBO or
    /// Registernummer it means depends on the row.
    static final Map<String, String> COLUMN_BY_API_FIELD = Map.of(
            "legalName", "Naam",
            "street", "Adres",
            "houseNumber", "Adres",
            "postalCode", "Postcode",
            "city", "Plaats",
            "countryCode", "Landcode",
            "applicantEmail", "Contact e-mail",
            "applicantName", "Contact volledige naam",
            "applicantFirstName", "Contact voornaam",
            "applicantLastName", "Contact achternaam");

    /// The worked example rows, aligned to [#COLUMNS] by position, with an empty string for a blank cell so each row is
    /// a full-width record. One row per identifier the mapper honours (KvK→NL, KBO→BE, Registerart+Registernummer→DE);
    /// the DE row uses the first-name and last-name pair rather than the full-name column.
    private static final List<List<String>> EXAMPLE_ROWS = List.of(
            List.of("Voorbeeld Logistiek B.V.", "Havenkade 12", "3011 AA", "Rotterdam", "NL", "81234567", "", "", "",
                    "",
                    "contact@voorbeeld.example", "Vera Voorbeeld", "", "", "CRM", "K-001"),
            List.of("Tweede Voorbeeld BV", "Havenlaan 8", "2000", "Antwerpen", "BE", "", "0439291125", "", "", "",
                    "tweede@voorbeeld.example", "Tom Tweede", "", "", "CRM", "K-002"),
            List.of("Dritte Beispiel GmbH", "Hafenstraße 5", "20457", "Hamburg", "DE", "", "", "HRB", "98765",
                    "München",
                    "derde@voorbeeld.example", "", "Dirk", "Dritte", "CRM", "K-003"));

    /// The last row index an `.xlsx` sheet has, so the Registerart dropdown covers every data row an admin adds.
    private static final int MAX_EXCEL_ROW = 1_048_575;

    private ImportTemplate() {
    }

    /// Builds the template workbook and returns its `.xlsx` bytes: a header row of [#COLUMNS] followed by the worked
    /// example rows.
    static byte[] xlsxBytes() {
        try (Workbook workbook = new XSSFWorkbook(); var out = new ByteArrayOutputStream()) {
            var sheet = workbook.createSheet("Onboarding import");

            var headerStyle = workbook.createCellStyle();
            var boldFont = workbook.createFont();
            boldFont.setBold(true);
            headerStyle.setFont(boldFont);

            var header = sheet.createRow(0);
            for (int column = 0; column < COLUMNS.size(); column++) {
                var cell = header.createCell(column);
                cell.setCellValue(COLUMNS.get(column));
                cell.setCellStyle(headerStyle);
            }

            for (int r = 0; r < EXAMPLE_ROWS.size(); r++) {
                var values = EXAMPLE_ROWS.get(r);
                var row = sheet.createRow(r + 1);
                for (int column = 0; column < values.size(); column++) {
                    row.createCell(column).setCellValue(values.get(column));
                }
            }

            var validations = sheet.getDataValidationHelper();
            var registerTypes = validations
                    .createExplicitListConstraint(DeIdentifierRules.REGISTER_TYPE_PATTERN.split("\\|"));
            var registerArtColumn = COLUMNS.indexOf(REGISTERART);
            var validation = validations.createValidation(registerTypes,
                    new CellRangeAddressList(1, MAX_EXCEL_ROW, registerArtColumn, registerArtColumn));
            validation.setShowErrorBox(true);
            sheet.addValidationData(validation);

            workbook.write(out);
            return out.toByteArray();
        } catch (IOException e) {
            // The workbook is written to an in-memory buffer, so this is not reachable in practice; surface it
            // unchecked rather than forcing every caller (a resource method) to declare a checked IOException.
            throw new UncheckedIOException("Failed to build the bulk-import template workbook", e);
        }
    }
}
