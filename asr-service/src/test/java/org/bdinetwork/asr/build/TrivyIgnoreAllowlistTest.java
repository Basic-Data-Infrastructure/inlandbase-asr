package org.bdinetwork.asr.build;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;

import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.dataformat.yaml.YAMLFactory;

import static org.assertj.core.api.Assertions.assertThat;

/// The vulnerability allowlist `.trivyignore.yaml` at the repository root is the only way past the `-Pcve` gate, so
/// every entry in it carries a reason a reviewer can judge and a date after which it stops suppressing.
///
/// @implNote A plain surefire test in `asr-service`, the module that already reads repository-root files in
///           `DocReferenceLinkTest`. The rules are exercised on inline documents as well, so the red for an entry
///           without a statement or an expiry is pinned by this class and not only by the committed file.
class TrivyIgnoreAllowlistTest {

    private static final Path ALLOWLIST = ModuleFiles.at("../.trivyignore.yaml");

    private static final ObjectMapper YAML = new ObjectMapper(new YAMLFactory());

    /// The sections Trivy reads an ignore entry from.
    private static final List<String> SECTIONS = List.of("vulnerabilities", "misconfigurations", "secrets", "licenses");

    @Test
    @DisplayName("every entry of the committed allowlist has a statement and a parseable expired_at")
    void committedAllowlistIsComplete() throws IOException {
        assertThat(ALLOWLIST).as("the allowlist the -Pcve profiles pass to Trivy").isRegularFile();

        assertThat(violations(Files.readString(ALLOWLIST))).isEmpty();
    }

    @Test
    @DisplayName("a document without any entry is valid")
    void emptyDocumentIsValid() throws IOException {
        assertThat(violations("vulnerabilities: []\n")).isEmpty();
    }

    @Test
    @DisplayName("an entry without a statement is a violation")
    void entryWithoutStatementIsRejected() throws IOException {
        var yaml = """
                vulnerabilities:
                  - id: CVE-2021-44228
                    expired_at: 2999-01-01
                """;

        assertThat(violations(yaml)).singleElement().asString().contains("CVE-2021-44228").contains("statement");
    }

    @Test
    @DisplayName("an entry with a blank statement is a violation")
    void entryWithBlankStatementIsRejected() throws IOException {
        var yaml = """
                misconfigurations:
                  - id: AVD-KSV-0001
                    statement: "  "
                    expired_at: 2999-01-01
                """;

        assertThat(violations(yaml)).singleElement().asString().contains("AVD-KSV-0001").contains("statement");
    }

    @Test
    @DisplayName("an entry without expired_at is a violation")
    void entryWithoutExpiryIsRejected() throws IOException {
        var yaml = """
                vulnerabilities:
                  - id: CVE-2021-44228
                    statement: not reachable, the logger is never configured from user input
                """;

        assertThat(violations(yaml)).singleElement().asString().contains("CVE-2021-44228").contains("expired_at");
    }

    @Test
    @DisplayName("an entry whose expired_at is not a date is a violation")
    void entryWithUnparseableExpiryIsRejected() throws IOException {
        var yaml = """
                vulnerabilities:
                  - id: CVE-2021-44228
                    statement: not reachable
                    expired_at: next quarter
                """;

        assertThat(violations(yaml)).singleElement().asString().contains("CVE-2021-44228").contains("expired_at");
    }

    @Test
    @DisplayName("an entry without an id is a violation")
    void entryWithoutIdIsRejected() throws IOException {
        var yaml = """
                vulnerabilities:
                  - statement: not reachable
                    expired_at: 2999-01-01
                """;

        assertThat(violations(yaml)).singleElement().asString().contains("no id");
    }

    @Test
    @DisplayName("a complete entry, with a date or a timestamp, is valid")
    void completeEntriesAreValid() throws IOException {
        var yaml = """
                vulnerabilities:
                  - id: CVE-2021-44228
                    statement: not reachable
                    expired_at: 2999-01-01
                  - id: CVE-2022-22965
                    statement: not reachable
                    expired_at: 2999-01-01T00:00:00Z
                """;

        assertThat(violations(yaml)).isEmpty();
    }

    @Test
    @DisplayName("a section that is not a list is a violation, not a crash")
    void sectionThatIsNotAListIsRejected() throws IOException {
        var yaml = """
                vulnerabilities:
                  id: CVE-2021-44228
                  statement: not reachable
                  expired_at: 2999-01-01
                """;

        assertThat(violations(yaml)).singleElement().asString().contains("vulnerabilities").contains("not a list");
    }

    @Test
    @DisplayName("a misspelled top-level section is a violation because Trivy ignores it")
    void unknownSectionIsRejected() throws IOException {
        var yaml = """
                vulnerability:
                  - id: CVE-2021-44228
                    statement: not reachable
                    expired_at: 2999-01-01
                """;

        assertThat(violations(yaml)).singleElement().asString().contains("vulnerability").contains("unknown");
    }

    @Test
    @DisplayName("a document whose root is not a mapping is a violation")
    void rootThatIsNotAMappingIsRejected() throws IOException {
        var yaml = """
                - id: CVE-2021-44228
                  statement: not reachable
                  expired_at: 2999-01-01
                """;

        assertThat(violations(yaml)).singleElement().asString().contains("root");
    }

    private static List<String> violations(String yaml) throws IOException {
        var root = YAML.readTree(yaml);
        var violations = new ArrayList<String>();
        if (!root.isObject() && !root.isMissingNode()) {
            violations.add("the document root is not a mapping of sections");
            return violations;
        }
        root.fieldNames().forEachRemaining(key -> {
            if (!SECTIONS.contains(key)) {
                violations.add("unknown top-level key " + key + ", Trivy ignores it");
            }
        });
        for (var section : SECTIONS) {
            var entries = root.path(section);
            if (!entries.isMissingNode() && !entries.isArray()) {
                violations.add(section + " is not a list of entries");
                continue;
            }
            for (int index = 0; index < entries.size(); index++) {
                collectViolations(section, index, entries.get(index), violations);
            }
        }
        return violations;
    }

    private static void collectViolations(String section, int index, JsonNode entry, List<String> violations) {
        var id = entry.path("id").asText("").strip();
        var label = id.isEmpty() ? section + "[" + index + "]" : section + " " + id;
        if (id.isEmpty()) {
            violations.add(label + " has no id");
        }
        if (entry.path("statement").asText("").isBlank()) {
            violations.add(label + " has no statement");
        }
        if (!isDate(entry.path("expired_at").asText(""))) {
            violations.add(label + " has no parseable expired_at");
        }
    }

    private static boolean isDate(String text) {
        try {
            LocalDate.parse(text);
            return true;
        } catch (DateTimeParseException notADate) {
            try {
                OffsetDateTime.parse(text);
                return true;
            } catch (DateTimeParseException notATimestamp) {
                return false;
            }
        }
    }
}
