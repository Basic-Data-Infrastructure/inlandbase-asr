package nl.ctn.asr.onboarding;

import java.io.ByteArrayInputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import nl.ctn.asr.onboarding.de.DeIdentifierRules;

/// Guards the coupling COMP-242 relies on: the generated bulk-import template and the parser that reads uploaded sheets
/// must not drift apart. The template is generated from [ImportTemplate#COLUMNS], so these assertions run the generated
/// workbook straight back through [BulkImportService]'s parser and [ImportRowMapper] — if either side changes in a way
/// the other cannot follow, the build fails here rather than in production.
class ImportTemplateTest {

    private final DataFormatter formatter = new DataFormatter();

    @Test
    void xlsxBytes_headerRow_matchesTheCanonicalColumns() throws Exception {
        var headers = readHeaderRow(ImportTemplate.xlsxBytes());

        assertThat(headers).containsExactlyElementsOf(ImportTemplate.COLUMNS);
    }

    @Test
    void xlsxBytes_headerRow_hasRegisterartAndRegisternummerAndNoHrbColumn() throws Exception {
        var headers = readHeaderRow(ImportTemplate.xlsxBytes());

        assertThat(headers).contains("Registerart", "Registernummer").doesNotContain("HRB");
    }

    @Test
    void xlsxBytes_registerartCells_carryAListValidationOfTheSixRegisterTypes() throws Exception {
        try (var workbook = new XSSFWorkbook(new ByteArrayInputStream(ImportTemplate.xlsxBytes()))) {
            var sheet = workbook.getSheetAt(0);
            var registerart = ImportTemplate.COLUMNS.indexOf(ImportTemplate.REGISTERART);

            var onRegisterart = sheet.getDataValidations().stream()
                    .filter(validation -> validation.getRegions().getCellRangeAddresses().length == 1
                            && validation.getRegions().getCellRangeAddress(0).getFirstColumn() == registerart
                            && validation.getRegions().getCellRangeAddress(0).getLastColumn() == registerart)
                    .toList();

            assertThat(onRegisterart).singleElement().satisfies(validation -> {
                assertThat(validation.getValidationConstraint().getValidationType())
                        .isEqualTo(org.apache.poi.ss.usermodel.DataValidationConstraint.ValidationType.LIST);
                assertThat(validation.getValidationConstraint().getExplicitListValues())
                        .containsExactly(DeIdentifierRules.REGISTER_TYPE_PATTERN.split("\\|"));
                assertThat(validation.getRegions().getCellRangeAddress(0).getFirstRow()).isEqualTo(1);
            });
        }
    }

    @Test
    void xlsxBytes_headerRow_isExactlyWhatTheParserDemands() throws Exception {
        var normalisedHeaders = readHeaderRow(ImportTemplate.xlsxBytes()).stream()
                .map(header -> header.trim().toLowerCase(Locale.ROOT)).toList();

        // The parser now requires the template's headers exactly and in order (COMP-587), so the served template is the
        // only workbook shape that can be uploaded: any drift between the two locks every admin out of bulk import.
        assertThat(normalisedHeaders).isEqualTo(BulkImportService.EXPECTED_HEADERS);
    }

    @Test
    @SuppressWarnings("NullAway") // parse() never reaches the import seam, so the null seam is inert here
    void xlsxBytes_isAcceptedByTheParser_andEveryIdentifierColumnRoundTripsThroughTheMapper() {
        var template = new ByteArrayInputStream(ImportTemplate.xlsxBytes());
        var mapper = new ImportRowMapper();

        // parse() applies the same .xlsx gate and required-header check an upload faces
        List<ImportRow> rows = new BulkImportService(mapper, null, null, null, null).parse(template,
                ImportTemplate.FILENAME);

        // one example row per honoured identifier column (KvK→NL, KBO→BE, Registerart+Registernummer+Registergericht→DE), so a rename of any
        // of those parser-coupled columns breaks the mapping here and fails the build
        assertThat(rows).hasSize(3);
        var intakeCountries = new ArrayList<String>();
        for (var row : rows) {
            // a throw here (unmappable row) is itself the failure — the example rows must stay importable
            var request = mapper.map(row.cells()).request();
            assertThat(request.identifiers()).hasSize(1);
            intakeCountries.add(request.intakeCountry());
        }
        assertThat(intakeCountries).containsExactly("NL", "BE", "DE");
    }

    private List<String> readHeaderRow(byte[] xlsx) throws Exception {
        try (var workbook = new XSSFWorkbook(new ByteArrayInputStream(xlsx))) {
            var headerRow = workbook.getSheetAt(0).getRow(0);
            var headers = new ArrayList<String>();
            for (var cell : headerRow) {
                headers.add(formatter.formatCellValue(cell));
            }
            return headers;
        }
    }
}
