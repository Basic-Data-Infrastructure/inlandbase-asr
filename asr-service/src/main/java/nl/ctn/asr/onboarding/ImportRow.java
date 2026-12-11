package nl.ctn.asr.onboarding;

import java.util.Map;

/// One data row of a parsed import sheet.
///
/// @apiNote The sheet parser produces these and the import orchestrator consumes them, which keeps the per-row mapping
///          logic testable without a workbook.
/// @param number the 1-based sheet row number; the header is row 1, so the first data row is 2
/// @param cells  the cells keyed by normalised (trimmed, lower-cased) header name, so columns match by name rather than
///               by position
public record ImportRow(int number, Map<String, String> cells) {

    public ImportRow {
        cells = Map.copyOf(cells);
    }
}
