package nl.ctn.asr.onboarding;

import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.apache.poi.xssf.usermodel.XSSFWorkbook;

/// Builds bulk-import workbooks for tests, derived from [ImportTemplate#COLUMNS] rather than committed as binary
/// fixtures.
///
/// @apiNote The parser accepts exactly one workbook shape (COMP-587), so a fixture whose header row is written out by
///          hand stops being uploadable the moment a column is added — which is how the `.xlsx` files this replaced came
///          to carry a stale ten-column header. Generating from the template means a column change reaches every test at
///          once, and a test that needs a *wrong* shape says so by naming its divergence.
///
///          The cost of generating is that these workbooks follow [ImportTemplate#COLUMNS] wherever it goes, including
///          somewhere nobody meant it to go: an accidental column would be absorbed here in silence.
///          `BulkImportIssuedTemplateTest` is the counterweight — one frozen `.xlsx` that cannot follow. Do not generate
///          that one.
final class BulkImportWorkbooks {

    private BulkImportWorkbooks() {
    }

    /// One data row, given as column-title to cell value. Titles are the template's own, so a caller reads as the
    /// spreadsheet does; unnamed columns are left blank.
    static Map<String, String> row(String... titleThenValue) {
        var cells = new LinkedHashMap<String, String>();
        for (int i = 0; i < titleThenValue.length; i += 2) {
            cells.put(titleThenValue[i], titleThenValue[i + 1]);
        }
        return cells;
    }

    /// A workbook in the template's exact shape — every column, in order — carrying `rows`.
    static byte[] templateShaped(List<Map<String, String>> rows) {
        var positioned = new ArrayList<List<String>>(rows.size());
        for (var row : rows) {
            var unknown = new ArrayList<>(row.keySet());
            unknown.removeAll(ImportTemplate.COLUMNS);
            if (!unknown.isEmpty()) {
                throw new IllegalArgumentException("Not template columns: " + unknown);
            }
            positioned.add(ImportTemplate.COLUMNS.stream().map(column -> row.getOrDefault(column, "")).toList());
        }
        return of(ImportTemplate.COLUMNS, positioned);
    }

    /// A single-sheet workbook with an explicit header row — for the tests whose subject is a shape the parser
    /// must refuse.
    static byte[] of(List<String> headers, List<List<String>> rows) {
        return ofSheets(List.of(new Sheet("Sheet1", headers, rows)));
    }

    static byte[] ofSheets(List<Sheet> sheets) {
        try (var workbook = new XSSFWorkbook(); var bytes = new ByteArrayOutputStream()) {
            for (var spec : sheets) {
                var sheet = workbook.createSheet(spec.name());
                var headerRow = sheet.createRow(0);
                for (int column = 0; column < spec.headers().size(); column++) {
                    headerRow.createCell(column).setCellValue(spec.headers().get(column));
                }
                for (int r = 0; r < spec.rows().size(); r++) {
                    var row = sheet.createRow(r + 1);
                    var values = spec.rows().get(r);
                    for (int column = 0; column < values.size(); column++) {
                        row.createCell(column).setCellValue(values.get(column));
                    }
                }
            }
            workbook.write(bytes);
            return bytes.toByteArray();
        } catch (Exception cannotBuild) {
            throw new IllegalStateException("Could not build the test workbook", cannotBuild);
        }
    }

    record Sheet(String name, List<String> headers, List<List<String>> rows) {
    }
}
