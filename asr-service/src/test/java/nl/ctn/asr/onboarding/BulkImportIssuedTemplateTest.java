package nl.ctn.asr.onboarding;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;

import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.bdinetwork.asr.onboarding.exceptions.BulkImportHeaderMismatchException;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatExceptionOfType;

/// Guards the bulk-import column set against unintended change, using a frozen copy of the template as it was issued to
/// admins (`issued-template-2026-11.xlsx`). Every other bulk-import test builds its workbook from
/// [ImportTemplate#COLUMNS], so all of them follow that list wherever it goes — a column added by a slipped paste would
/// travel into the served template, the parser and all their fixtures in one edit, and the suite would stay green. This
/// class is the one that cannot follow, because its workbook is bytes on disk.
///
/// Since COMP-587 the parser accepts exactly one shape, so a change to [ImportTemplate#COLUMNS] is a breaking change:
/// every admin holding a previously downloaded template is refused at upload, whole-file, until they fetch a new one.
/// That may well be the intent — but it is a release concern, not a detail, and this test exists to make someone say so
/// out loud.
///
/// @implNote If a column change is deliberate, re-freeze the fixture from [ImportTemplate#xlsxBytes] under a new dated
///           name, and treat the old file as the compatibility question it represents: admins in the field hold it.
class BulkImportIssuedTemplateTest {

    /// The template as served from 2026-11, frozen. Never regenerate this in a test — the moment it is derived from
    /// [ImportTemplate#COLUMNS] again it stops guarding anything.
    private static final String ISSUED_TEMPLATE = "/bulkimport/issued-template-2026-11.xlsx";

    /// The template as served on 2026-08-14, frozen: its single HRB column predates the Registerart and Registernummer
    /// columns. Admins still hold filled copies, so the parser accepts it and reads HRB as Registerart `HRB`.
    private static final String SUPERSEDED_TEMPLATE = "/bulkimport/issued-template-2026-08.xlsx";

    private static final String BREAKING_CHANGE = """
            The bulk-import column set no longer matches the template issued to admins.

            Every admin holding a downloaded template is now refused at upload (COMP-587 accepts exactly one \
            shape, whole-file). If that is intended, re-freeze the fixture from ImportTemplate.xlsxBytes() \
            under a new dated name and say so in the release notes. If a column arrived here by accident, \
            this is the accident.""";

    private final DataFormatter formatter = new DataFormatter();

    @Test
    void issuedTemplate_headerRow_stillMatchesTheColumnSet() throws Exception {
        var headers = readHeaderRow(bytes());

        assertThat(headers).as(BREAKING_CHANGE).containsExactlyElementsOf(ImportTemplate.COLUMNS);
    }

    @Test
    @SuppressWarnings("NullAway") // parse() is refused or returns before the import seam, so the null seam is inert
    void issuedTemplate_isStillAccepted_andItsExampleRowsStillMap() {
        var mapper = new ImportRowMapper();
        var service = new BulkImportService(mapper, null, null, null, null);

        // the file an admin actually holds must survive the shape gate untouched
        assertThatCode(() -> service.parse(new ByteArrayInputStream(bytes()), "issued-template.xlsx"))
                .as(BREAKING_CHANGE).doesNotThrowAnyException();

        // and its worked examples must still map, so the rows an admin was shown as correct stay correct
        var rows = service.parse(new ByteArrayInputStream(bytes()), "issued-template.xlsx");
        assertThat(rows).hasSize(3);
        assertThat(rows.stream().map(row -> mapper.map(row.cells()).request().intakeCountry()))
                .containsExactly("NL", "BE", "DE");
    }

    @Test
    @SuppressWarnings("NullAway") // parse() returns before the import seam, so the null seam is inert
    void supersededTemplate_withTheHrbColumn_isAccepted_andItsHrbCellMapsAsRegisterartHrb() throws Exception {
        var superseded = bytes(SUPERSEDED_TEMPLATE);
        var mapper = new ImportRowMapper();
        var service = new BulkImportService(mapper, null, null, null, null);

        assertThat(readHeaderRow(superseded)).contains("HRB").doesNotContain("Registerart", "Registernummer");
        var rows = service.parse(new ByteArrayInputStream(superseded), "superseded-template.xlsx");

        var mapped = rows.stream().map(row -> mapper.map(row.cells())).toList();
        assertThat(mapped).allSatisfy(row -> assertThat(row.unmappableReason()).isNull());
        assertThat(mapped.stream().map(row -> row.request().intakeCountry())).contains("NL", "BE", "DE");
        assertThat(mapped.stream().flatMap(row -> row.request().identifiers().stream())
                .filter(identifier -> identifier.value().startsWith("DE")))
                .allSatisfy(euid -> assertThat(euid.value()).contains(".HRB"));
    }

    @Test
    @SuppressWarnings("NullAway") // parse() is refused before the import seam, so the null seam is inert
    void headerRow_neitherCurrentNorSuperseded_isRefusedByTheExactHeaderCheck() {
        var mixed = BulkImportWorkbooks.of(
                Stream.concat(ImportTemplate.LEGACY_HRB_COLUMNS.stream(), Stream
                        .of(ImportTemplate.REGISTERNUMMER)).toList(),
                List.of());
        var service = new BulkImportService(new ImportRowMapper(), null, null, null, null);

        assertThatExceptionOfType(BulkImportHeaderMismatchException.class)
                .isThrownBy(() -> service.parse(new ByteArrayInputStream(mixed), "mixed-template.xlsx"));
    }

    private static byte[] bytes() {
        return bytes(ISSUED_TEMPLATE);
    }

    private static byte[] bytes(String fixture) {
        try (InputStream in = BulkImportIssuedTemplateTest.class.getResourceAsStream(fixture)) {
            if (in == null) {
                throw new IllegalStateException("Missing frozen fixture " + fixture);
            }
            return in.readAllBytes();
        } catch (Exception cannotRead) {
            throw new IllegalStateException("Could not read " + fixture, cannotRead);
        }
    }

    private List<String> readHeaderRow(byte[] xlsx) throws Exception {
        try (var workbook = new XSSFWorkbook(new ByteArrayInputStream(xlsx))) {
            var headers = new ArrayList<String>();
            for (var cell : workbook.getSheetAt(0).getRow(0)) {
                headers.add(formatter.formatCellValue(cell));
            }
            return headers;
        }
    }
}
