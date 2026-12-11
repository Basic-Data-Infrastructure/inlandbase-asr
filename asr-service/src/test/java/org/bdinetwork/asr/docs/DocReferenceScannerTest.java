package org.bdinetwork.asr.docs;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import org.bdinetwork.asr.docs.DocReferenceScanner.Finding;
import org.bdinetwork.asr.docs.DocReferenceScanner.Reason;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

/// Pins [DocReferenceScanner]'s scope — which files it reads, what counts as a reference in them, and what it
/// deliberately ignores — against fixture trees, and demonstrates by mutation that a broken reference reds.
///
/// Each fixture tree is a real, disposable git repository ([FixtureRepository]), because the scan's file set is the
/// repository's tracked contents.
class DocReferenceScannerTest {

    @TempDir
    Path root;

    /// A directory that is no repository at all, for the fail-loudly cases.
    @TempDir
    Path unversioned;

    private FixtureRepository repository;

    @BeforeEach
    void createFixtureRepository() {
        repository = FixtureRepository.initialisedAt(root);
    }

    @Test
    @DisplayName("a broken reference in a source comment is found, named and explained")
    void brokenReferenceInJavaComment_isReported() {
        write("bdi-core/docs/agents/test-tiers.md", "# tiers\n");
        write("asr-service/src/main/java/Foo.java", """
                /// Tiers: bdi-core/docs/agents/test-tiers.md
                /// Gone:  docs/agents/verify-contract.md
                class Foo {}
                """);

        assertThat(scan()).as("only the reference with no file behind it is a finding").singleElement()
                .satisfies(finding -> {
                    assertThat(finding.citingFile()).isEqualTo(Path.of("asr-service/src/main/java/Foo.java"));
                    assertThat(finding.line()).isEqualTo(2);
                    assertThat(finding.reference()).isEqualTo("docs/agents/verify-contract.md");
                    assertThat(finding.reason()).isEqualTo(Reason.NO_SUCH_FILE);
                });
    }

    @Test
    @DisplayName("mutation: deleting the target of a resolving reference reds the scan")
    void deletingAReferencedDocument_turnsAResolvingReferenceIntoAFinding() throws IOException {
        Path target = write("bdi-core/docs/agents/test-tiers.md", "# tiers\n");
        write("AGENTS.md", "See bdi-core/docs/agents/test-tiers.md.\n");

        assertThat(scan()).as("green while the target exists").isEmpty();

        Files.delete(target);

        assertThat(scan()).as("the same reference, the same scan, one deleted file").extracting(Finding::toString)
                .containsExactly("AGENTS.md:1 -> bdi-core/docs/agents/test-tiers.md (no file at this path)");
    }

    @Test
    @DisplayName("a subtree-root-relative path is reported with its root cause, not as a missing document")
    void subtreeRootRelativePath_isReportedAsSuch() {
        write("visibility-dashboard/docs/migration-roadmap.md", "# roadmap\n");
        write("visibility-dashboard/backend/src/main/java/Sync.java", "/// See docs/migration-roadmap.md\n");

        assertThat(scan()).singleElement().satisfies(finding -> {
            assertThat(finding.reason()).isEqualTo(Reason.WRITTEN_AS_IF_SUBTREE_WERE_REPOSITORY_ROOT);
            assertThat(finding.toString()).contains("visibility-dashboard/docs/migration-roadmap.md");
        });
    }

    @Test
    @DisplayName("a decision citation with no file behind it is found")
    void decisionCitationWithNoFile_isReported() {
        write("docs/arc42/09-decisions/00023-test-strategy.md", "# strategy\n");
        write("asr-service/src/main/java/Foo.java", "/// Per ADR-00023 and ADR-00099.\n");

        assertThat(scan()).extracting(Finding::reference).containsExactly("ADR-00099");
    }

    @Test
    @DisplayName("an owner-prefixed TDR citation with no matching record is reported")
    void ownerPrefixedTdrCitationWithNoFile_isReported() {
        write("AGENTS.md", "See TDR-CORE-0099.\n");

        assertThat(scan()).extracting(Finding::reference).containsExactly("TDR-CORE-0099");
    }

    @Test
    @DisplayName("a decision number inside an explicit document link is resolved by its path")
    void explicitDecisionDocumentPath_isNotReResolvedAsAnAmbiguousCitation() {
        write("asr-service/docs/ai/adrs/TDR-0016-onboarding-decision.md", "# onboarding decision\n");
        write("infrastructure/docs/tdr/0016-estate-address-plan.md", "# estate address plan\n");
        write("bdi-core/bdi-core-runtime/src/main/java/Foo.java",
                "/// See the [onboarding decision](asr-service/docs/ai/adrs/TDR-0016-onboarding-decision.md).\n");

        assertThat(scan()).as("a valid explicit file path disambiguates which decision was cited").isEmpty();
    }

    @Test
    @DisplayName("an external URL is out of scope, even when its path contains a docs directory")
    void externalUrl_isNotAReference() {
        write("docs/ai/research/notes.md", "See https://www.keycloak.org/docs/latest/server_admin/index.md today.\n");

        assertThat(scan()).as("network liveness is explicitly out of scope; only internal references rot silently")
                .isEmpty();
    }

    @Test
    @DisplayName("decision IDs in external URLs are ignored but adjacent internal citations are checked")
    void decisionIdsInExternalUrls_areNotCitations() {
        write("AGENTS.md", "See https://example.org/TDR-CORE-9999,ADR-99999 and "
                + "[external](https://example.org/ADR-99998)TDR-MARKETPLACE-9998.\n");

        assertThat(scan()).extracting(Finding::reference).containsExactly("ADR-99999", "TDR-MARKETPLACE-9998");
    }

    @Test
    @DisplayName("a bare URL trailed by a non-terminator separator does not suppress a following reference")
    void urlFollowedByNonTerminatorSeparator_doesNotSuppressFollowingReference() {
        write("AGENTS.md", "See https://example.org/changelog,docs/agents/gone.md for the note.\n");

        assertThat(scan()).as("""
                A bare URL — no enclosing Markdown link, autolink or code span — has no bracket or quote to parse as \
                its own terminator, so a comma right after it ends the URL by convention rather than by construct. \
                A scan that only guessed from spacing would swallow the reference straight after the comma along \
                with the URL, exactly as it once swallowed one straight after a construct's own delimiter.""")
                .extracting(Finding::reference).containsExactly("docs/agents/gone.md");
    }

    @Test
    @DisplayName("an illustrative placeholder path is not a reference")
    void placeholderPath_isNotAReference() {
        write("docs/arc42/09-decisions/00001-record-architecture-decisions.md",
                "Name the file `docs/arc42/09-decisions/NNNNN-active-sentence.md`.\n");

        assertThat(scan()).as("a template's own placeholder is prose about a shape, not a pointer at a document")
                .isEmpty();
    }

    @Test
    @DisplayName("a decision-number placeholder is not a citation")
    void decisionNumberPlaceholder_isNotACitation() {
        write("docs/ai/adrs/TDR-TEMPLATE.md", "Copy to `TDR-00NN-<slug>.md` and cite it as ADR-000NN.\n");

        assertThat(scan()).isEmpty();
    }

    @Test
    @DisplayName("build output and dependency trees are never scanned")
    void generatedAndVendoredTrees_areExcluded() {
        write("asr-service/target/classes/Generated.java", "/// docs/agents/nowhere.md\n");
        write("asr-participant-portal/src/main/webui/node_modules/pkg/README.md", "See docs/agents/nowhere.md\n");
        write("asr-participant-portal/src/main/webui/src/data/api-types.gen.d.ts", "// docs/agents/nowhere.md\n");

        assertThat(scan()).as("generated or vendored content is not ours to keep true").isEmpty();
    }

    @Test
    @DisplayName("a binary file type is not scanned")
    void unscannedFileType_isIgnored() {
        write("docs/ai/research/kbo/Cookbook.pdf", "%PDF docs/agents/nowhere.md\n");

        assertThat(scan()).isEmpty();
    }

    @Test
    @DisplayName("a nested checkout of this repository is not repository content")
    void nestedCheckouts_areExcluded() {
        write("AGENTS.md", "# agents\n");
        writeUntracked(".claude/worktrees/wf_a1b2c3/AGENTS.md", "See docs/agents/nowhere.md\n");
        writeUntracked("vendor/other-repo/README.md", "See docs/agents/nowhere.md\n");

        assertThat(scan()).as("""
                An agent worktree and a nested clone are separate working trees, kept true by whoever owns them. \
                Neither is in this repository's index, which is why the scan never sees them: scanning them would \
                red the main checkout for every worktree that happens to exist, while the worktree the gate ran in \
                stayed green because it has none of its own.""").isEmpty();
    }

    @Test
    @DisplayName("an untracked file is not repository content, so its broken reference is not reported")
    void untrackedFile_isNotScanned() {
        write("AGENTS.md", "See docs/agents/gone.md\n");
        writeUntracked("scratch-notes.md", "See docs/agents/gone.md\n");

        assertThat(scan()).as("the tracked twin carries the same reference, so a green here would prove nothing")
                .extracting(Finding::citingFile).containsExactly(Path.of("AGENTS.md"));
    }

    @Test
    @DisplayName("a git-ignored file is not repository content either")
    void gitIgnoredFile_isNotScanned() {
        write(".gitignore", "*.log\nscratch/\n");
        write("AGENTS.md", "See docs/agents/gone.md\n");
        writeUntracked("build.log", "See docs/agents/gone.md\n");
        writeUntracked("scratch/notes.md", "See docs/agents/gone.md\n");

        assertThat(scan()).as("a generated or throwaway file the repository ignores cannot rot a pointer it owns")
                .extracting(Finding::citingFile).containsExactly(Path.of("AGENTS.md"));
    }

    @Test
    @DisplayName("a file added to the index but not yet committed is already repository content")
    void stagedButUncommittedFile_isScanned() {
        write("AGENTS.md", "See docs/agents/gone.md\n");

        assertThat(scan()).as("""
                The file set is the index, not HEAD, which is the half of the either/or this check answers: a broken \
                reference is reported while it is still staged, so the author sees it before the commit rather than \
                after it.""").extracting(Finding::citingFile).containsExactly(Path.of("AGENTS.md"));
    }

    @Test
    @DisplayName("a repository with nothing tracked fails loudly rather than reporting a green")
    void repositoryWithNoTrackedFiles_failsLoudly() {
        writeUntracked("AGENTS.md", "See docs/agents/gone.md\n");

        assertThatThrownBy(this::scan).as("""
                A scan over an empty file set finds no broken reference and passes. That green is the one failure \
                this check must never have, so an empty file source is an error and not an answer.""")
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("no tracked files");
    }

    @Test
    @DisplayName("a root that is no repository fails loudly rather than reporting a green")
    void rootOutsideAnyRepository_failsLoudly() {
        assertThatThrownBy(() -> new DocReferenceScanner(DocReferenceIndex.over(unversioned)).scan())
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("git ls-files");
    }

    @Test
    @DisplayName("an internal reference is inspected even where a URL ends immediately before it")
    void internalReferenceAbuttingAUrl_isStillInspected() {
        write("AGENTS.md", """
                A Markdown link: [the guide](https://example.org/docs/latest/index.md)docs/agents/gone.md.
                An autolink:     <https://example.org/docs/latest/index.md>docs/agents/gone.md.
                A code span:     `https://example.org/docs/latest/index.md`docs/agents/gone.md.
                """);

        assertThat(scan()).as("""
                Membership of a URL is decided by where the enclosing construct ends — a link's `)`, an autolink's \
                `>`, a code span's backtick — not by looking back for a space. Guessing from spacing skipped a real \
                internal reference on every line where a URL happened to end without one, and skipping is silent.""")
                .extracting(Finding::line, Finding::reference)
                .containsExactly(tuple(1, "docs/agents/gone.md"), tuple(2, "docs/agents/gone.md"),
                        tuple(3, "docs/agents/gone.md"));
    }

    @Test
    @DisplayName("a reference carrying a section anchor is reported with the anchor it was written with")
    void anchoredReference_keepsItsAnchorInTheFinding() {
        write("AGENTS.md", "See docs/agents/gone.md#reading-a-red for the table.\n");

        assertThat(scan()).as("""
                The allow-list is keyed on the reference text, so an anchored reference that lost its anchor could \
                not be named by an entry at all.""").extracting(Finding::reference)
                .containsExactly("docs/agents/gone.md#reading-a-red");
    }

    @Test
    @DisplayName("an anchor names a section inside the document, so it does not stop the path resolving")
    void anchoredReference_toAnExistingDocument_resolves() {
        write("bdi-core/docs/agents/doc-link-check.md", "# check\n");
        write("AGENTS.md", "See bdi-core/docs/agents/doc-link-check.md#reading-a-red.\n");

        assertThat(scan()).as("whether the section exists is out of scope; the document is what must be there")
                .isEmpty();
    }

    @Test
    @DisplayName("a reference written as a repository path inside a Markdown link label is inspected")
    void referenceInsideAMarkdownLinkLabel_isInspected() throws IOException {
        Path target = write("docs/ai/research/kvk-api-research.md", "# kvk\n");
        write("docs/ai/research/vies-api-research.md",
                "Companion to [`docs/ai/research/kvk-api-research.md`](kvk-api-research.md).\n");

        assertThat(scan()).as("green while the target exists").isEmpty();

        Files.delete(target);

        assertThat(scan()).as("""
                This is the shape a same-directory Markdown link is restored to: the label carries the \
                repository-root path the check inspects, the target stays the sibling filename that keeps the link \
                clickable. Dropping the label's docs/ segment made the pointer unchecked, which is how it would \
                rot next.""").extracting(Finding::reference)
                .containsExactly("docs/ai/research/kvk-api-research.md");
    }

    private List<Finding> scan() {
        return new DocReferenceScanner(DocReferenceIndex.over(root)).scan();
    }

    /// Writes repository content: the file, tracked in the fixture repository's index.
    private Path write(String relativePath, String content) {
        return repository.write(relativePath, content);
    }

    /// Writes a file and leaves it out of the index — a scratch file, or one the fixture's `.gitignore` covers.
    private Path writeUntracked(String relativePath, String content) {
        return repository.writeUntracked(relativePath, content);
    }
}
