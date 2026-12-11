package nl.ctn.asr.onboarding;

import java.io.ByteArrayInputStream;
import java.util.ArrayList;
import java.util.Map;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.backgroundtask.BackgroundTaskFixtures;
import org.bdinetwork.asr.onboarding.OnboardingFixtures;
import org.bdinetwork.asr.onboarding.exceptions.BulkImportTooManyRowsException;
import org.bdinetwork.asr.onboarding.exceptions.BulkImportUploadTooLargeException;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatExceptionOfType;

import io.quarkus.test.junit.QuarkusTest;

/// Service-seam tests of [BulkImportService]'s row-count and upload-size enforcement (COMP-401), against whatever the
/// %test overrides in `application.properties` currently pin the caps to (read via the injected
/// [BulkImportLimits] rather than restated as a literal here, so the two can never drift apart). Both rejections happen
/// before [BulkImportService#importParsedRows] reaches the seam, so nothing is ever persisted and no Background Task is
/// started; both are asserted directly rather than via a mock, since this class is a real `@QuarkusTest` against
/// the database.
@QuarkusTest
@Tag("requires-database")
class BulkImportLimitsEnforcementTest {

    @Inject
    BulkImportService service;

    @Inject
    BulkImportLimits limits;

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    BackgroundTaskFixtures tasks;

    /// Builds a template-shaped `.xlsx` with `rowCount` valid data rows, each with a distinct KvK. Full template shape
    /// on purpose: the row cap is the subject here, so the workbook must clear the shape gate (COMP-587) first, or the
    /// test would pass on the wrong rejection.
    private ByteArrayInputStream workbookWithRows(int rowCount) {
        var rows = new ArrayList<Map<String, String>>(rowCount);
        for (int r = 1; r <= rowCount; r++) {
            rows.add(BulkImportWorkbooks.row("Naam", "Acme " + r + " B.V.", "KVK", OnboardingFixtures.uniqueKvkNumber(),
                    "Contact e-mail", "row" + r + "@acme.example", "Contact volledige naam", "Contact " + r));
        }
        return new ByteArrayInputStream(BulkImportWorkbooks.templateShaped(rows));
    }

    @Test
    void importWorkbook_moreRowsThanTheCap_rejectsBeforeReachingTheImportSeam() {
        // one row past the %test cap must be rejected up front.
        var before = fixtures.totalRequestCount();
        var tasksBefore = tasks.count();
        var oversized = workbookWithRows(limits.maxRows() + 1);

        assertThatExceptionOfType(BulkImportTooManyRowsException.class)
                .isThrownBy(() -> service.importWorkbook(oversized, "rows.xlsx", UUID.randomUUID()))
                .satisfies(e -> {
                    assertThat(e.getRows()).isEqualTo(limits.maxRows() + 1);
                    assertThat(e.getMaxRows()).isEqualTo(limits.maxRows());
                });

        assertThat(fixtures.totalRequestCount()).isEqualTo(before);
        assertThat(tasks.count()).isEqualTo(tasksBefore);
    }

    @Test
    void importWorkbook_rowCountAtTheCap_isAccepted() {
        // exactly the %test cap must pass the row-count gate (and then import normally).
        int atCapCount = limits.maxRows();
        var atCap = workbookWithRows(atCapCount);

        var checked = service.check(atCap, "rows.xlsx");
        var result = service.commit(checked, UUID.randomUUID());

        assertThat(checked.total()).isEqualTo(atCapCount);
        assertThat(result.created()).hasSize(atCapCount);
    }

    @Test
    void importWorkbook_uploadOverTheByteCap_rejectedWithoutParsing() {
        // a stream of raw bytes one byte past the %test byte cap is rejected before any workbook parsing is
        // attempted, so it need not even look like an .xlsx.
        var before = fixtures.totalRequestCount();
        var tasksBefore = tasks.count();
        var oversizedStream = new ByteArrayInputStream(new byte[Math.toIntExact(limits.maxUploadBytes()) + 1]);

        assertThatExceptionOfType(BulkImportUploadTooLargeException.class)
                .isThrownBy(() -> service.importWorkbook(oversizedStream, "big.xlsx", UUID.randomUUID()))
                .satisfies(e -> assertThat(e.getMaxBytes()).isEqualTo(limits.maxUploadBytes()));

        assertThat(fixtures.totalRequestCount()).isEqualTo(before);
        assertThat(tasks.count()).isEqualTo(tasksBefore);
    }
}
