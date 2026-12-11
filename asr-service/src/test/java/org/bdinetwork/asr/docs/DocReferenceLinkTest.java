package org.bdinetwork.asr.docs;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

import org.bdinetwork.asr.docs.DocReferenceScanner.Finding;
import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// The repository-wide doc-link check: every internal document reference in this repository resolves to a file that
/// exists, or is listed with a reason in `src/test/resources/doc-links/accepted-references.txt`.
///
/// Prose pointers between code, tests, agent instructions and decisions are load-bearing here and nothing else verifies
/// them, so they rot while every other test stays green. This test is that nothing else.
///
/// @implNote A plain surefire test in `asr-service` rather than a Maven plugin or a script: `verify` on this module is
///           what the ordinary and the gate build run, whereas the repository-root aggregator is deliberately not built,
///           and a check nobody runs is a check that does not exist. Reading its sibling modules follows the precedent
///           of `OpenApiContractSnapshotTest`.
class DocReferenceLinkTest {

    /// Repository root, the parent of the `asr-service` module directory.
    private static final Path REPOSITORY_ROOT = ModuleFiles.at("..");

    /// The accepted-references list relative to the module directory, the form the failure messages print.
    private static final String ACCEPTED_REFERENCES_PATH = "src/test/resources/doc-links/accepted-references.txt";

    private static final Path ACCEPTED_REFERENCES = ModuleFiles.at(ACCEPTED_REFERENCES_PATH);

    /// Built once, not once per test method (COMP-860): the index discovers every decision tree over
    /// [TrackedFiles#under], a `git ls-files` subprocess, and the scan below reads and regexes every tracked file in the
    /// repository. Four test methods each re-running that made this class's own runtime dominate the module's surefire
    /// tier; a fixture this expensive is read-only and safe to share across methods, since no test mutates the
    /// repository it points at.
    private static final DocReferenceIndex INDEX = DocReferenceIndex.over(REPOSITORY_ROOT);

    /// The one scan every finding-based test method reads from, built once alongside [#INDEX] for the same reason.
    /// References into BDI Core, BDI Marketplace and Inlandbase ASR are left out: those repositories check their
    /// own documents.
    private static final List<Finding> FINDINGS = new DocReferenceScanner(INDEX).scan().stream()
            .filter(finding -> !new ExternalReferences(REPOSITORY_ROOT).covers(finding)).toList();

    @Test
    @DisplayName("the scan really sees the repository, rather than passing by scanning nothing")
    void scanScope_coversTheRepository() {
        assertThat(REPOSITORY_ROOT.resolve("AGENTS.md")).as("""
                The doc-link check resolves references against %s, which does not look like this repository's root. \
                A check that scans an empty tree reports zero findings and passes, which is the one failure it must \
                never have.""".formatted(REPOSITORY_ROOT)).isRegularFile();
        assertLibraryDecisionFoldersExist();
    }

    /// The one place that names this repository's decision folder as a directory on the disk. It holds no records yet:
    /// Core's, Marketplace's and Inlandbase's decisions live in their own repositories.
    private static void assertLibraryDecisionFoldersExist() {
        assertThat(REPOSITORY_ROOT.resolve("docs/arc42/09-decisions")).isDirectory();
    }

    @Test
    @DisplayName("every internal document reference resolves, or is an accepted exclusion")
    void internalDocumentReferences_allResolve() {
        AcceptedReferences accepted = acceptedReferences();

        List<String> unaccepted = FINDINGS.stream().filter(finding -> !accepted.accepts(finding.key()))
                .map(Finding::toString).toList();

        assertThat(unaccepted).as("""
                Internal document references that do not resolve. Either fix the reference, or — if the target is \
                deliberately outside this repository — add `<citing file> -> <reference>  # <reason>` to \
                asr-service/%s.
                A reference reported as written as if the citing file's own subtree were the repository root names an \
                existing document by a path nobody can follow from where it is written; the fix is the path, not the \
                document.""".formatted(ACCEPTED_REFERENCES_PATH)).isEmpty();
    }

    @Test
    @DisplayName("no accepted exclusion outlives the finding it was written for")
    void acceptedReferences_areAllStillNeeded() {
        AcceptedReferences accepted = acceptedReferences();
        Set<String> current = new LinkedHashSet<>();
        FINDINGS.forEach(finding -> current.add(finding.key()));

        assertThat(accepted.keys()).as("""
                Accepted exclusions that no longer correspond to any finding — the reference was fixed or removed, so \
                the entry is now a licence nobody granted. Delete these lines from asr-service/%s.""".formatted(
                ACCEPTED_REFERENCES_PATH)).allMatch(current::contains, "still reported by the scan");
    }

    @Test
    @DisplayName("the decision trees discovered in this repository are exactly the ones it keeps")
    void decisionTrees_areExactlyTheOnesThisRepositoryKeeps() {
        assertThat(INDEX.decisionTrees()).as("""
                The decision trees, measured from the repository rather than listed in source. A tree appearing or \
                disappearing changes what every bare citation in the affected subtree means, so it may not pass \
                unnoticed — update this list deliberately, and check the citations that shift with it. None are \
                here yet: Core's, Marketplace's and Inlandbase's decisions live in their own repositories, and \
                citations of them are external references this check does not follow.""")
                .isEmpty();
    }

    @Test
    @DisplayName("decision numbering ambiguities are visible, not silently resolved")
    void duplicateDecisionNumbers_areReportedForRenaming() {
        List<String> duplicates = INDEX.duplicatelyNumberedDecisions();

        assertThat(duplicates).as("""
                Decision numbers carried by two files. Every citation of such a number is ambiguous, so the resolver \
                reports it rather than picking one, and this assertion pins the known set so a new collision fails \
                the build. The set is empty: the one collision it used to pin was cleared by renaming the \
                i18n record to TDR-CORE-0047. Empty is therefore the assertion doing its job, not a check \
                that stopped looking.""")
                .isEmpty();
    }

    /// The accepted exclusions this repository's own list spells. How a line is read is [AcceptedReferences]'s own
    /// subject; this only supplies the file.
    private static AcceptedReferences acceptedReferences() {
        return AcceptedReferences.from(readAcceptedReferences());
    }

    private static List<String> readAcceptedReferences() {
        try {
            return Files.readAllLines(ACCEPTED_REFERENCES);
        } catch (IOException e) {
            throw new UncheckedIOException("Cannot read " + ACCEPTED_REFERENCES.toAbsolutePath(), e);
        }
    }
}
