package org.bdinetwork.asr.docs;

import java.nio.file.Path;
import java.util.List;

import org.bdinetwork.asr.docs.DocReferenceIndex.DecisionCitation;
import org.bdinetwork.asr.docs.DocReferenceIndex.DecisionOutcome;
import org.bdinetwork.asr.docs.DocReferenceIndex.DecisionResolution;
import org.bdinetwork.asr.docs.DocReferenceIndex.PathOutcome;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import static org.assertj.core.api.Assertions.assertThat;

/// Pins the resolver rules [DocReferenceIndex] exists for, each against a fixture tree small enough to read: the two
/// decision filename widths, the three TDR trees, and the three rungs of the path ladder.
///
/// @implNote Fixture trees rather than the real repository, so a rule stays provable after the repository stops
///           exhibiting the shape that motivated it — the real repository is [DocReferenceLinkTest]'s subject. Each tree
///           is a real, disposable repository because the decision trees are discovered from tracked contents.
class DocReferenceIndexTest {

    @TempDir
    Path root;

    private FixtureRepository repository;

    @BeforeEach
    void createFixtureRepository() {
        repository = FixtureRepository.initialisedAt(root);
    }

    @Test
    @DisplayName("a decision tree at a path no source file names is discovered")
    void decisionTree_atAnArbitraryPath_isDiscovered() {
        Path record = write("visibility-dashboard/docs/adrs/TDR-0099-itv-sync-batching.md");

        assertThat(resolve("TDR", 99, "visibility-dashboard/backend/src/main/java/Sync.java").candidates()).as("""
                The tree set is measured from the repository, so a subtree that starts keeping its own decisions is \
                found without a code change. A hand-written inventory instead reports every citation of the new tree \
                as a missing decision.""").containsExactly(record);
    }

    @Test
    @DisplayName("padding width does not decide identity: ADR-00017 finds 000017-*.md")
    void adrCitation_resolvesAcrossFilenamePaddingWidths() {
        write("docs/arc42/09-decisions/000017-test-automation-using-playwright-with-typescript.md");

        assertThat(resolve("ADR", 17, "asr-service/src/main/java/Foo.java").outcome())
                .as("the one non-canonical ADR filename width in this repository is not rot")
                .isEqualTo(DecisionOutcome.RESOLVED);
    }

    @Test
    @DisplayName("a number no decision file carries is missing")
    void adrCitation_withNoFileAnywhere_isMissing() {
        write("docs/arc42/09-decisions/00023-test-strategy.md");

        assertThat(resolve("ADR", 99, "AGENTS.md").outcome()).isEqualTo(DecisionOutcome.MISSING);
    }

    @Test
    @DisplayName("infrastructure TDRs resolve under their own naming, without a TDR- prefix")
    void tdrCitation_fromInfrastructure_resolvesInTheInfrastructureTree() {
        write("infrastructure/docs/tdr/0014-tls-letsencrypt-dns01-wildcard.md");

        assertThat(resolve("TDR", 14, "inlandbase/docs/arc42/12-glossary/infrastructure-glossary.md").outcome())
                .as("infrastructure/docs/tdr/00NN-*.md is a TDR tree even though its filenames carry no series prefix")
                .isEqualTo(DecisionOutcome.RESOLVED);
    }

    @Test
    @DisplayName("an owner-prefixed TDR citation resolves only within that owner's namespace")
    void ownerPrefixedTdrCitation_resolvesAmongEqualNumbers() {
        Path core = write("bdi-core/docs/arc42/09-decisions/tdr/TDR-CORE-0001-record.md");
        write("inlandbase/docs/arc42/09-decisions/tdr/TDR-INLANDBASE-0001-record.md");

        assertThat(resolve("TDR-CORE", 1, "AGENTS.md").candidates())
                .as("an explicit owner prefix distinguishes equal TDR suffixes across owner trees")
                .containsExactly(core);
    }

    @Test
    @DisplayName("a subtree's own TDR wins over the repository-wide one of the same number")
    void tdrCitation_prefersTheCitingSubtreesOwnTree() {
        Path repositoryWide = write("docs/ai/adrs/TDR-0010-frontend-contract-typed-mock-seam.md");
        Path subtreeLocal = write("asr-service/docs/ai/adrs/TDR-0010-email-spi.md");

        assertThat(resolve("TDR", 10, "asr-service/src/main/java/Foo.java").candidates())
                .as("a bare TDR-0010 inside asr-service means asr-service's TDR-0010")
                .containsExactly(subtreeLocal).doesNotContain(repositoryWide);
    }

    @Test
    @DisplayName("a citing subtree with no TDR tree of its own falls back to the repository-wide one")
    void tdrCitation_fromASubtreeWithoutItsOwnTree_fallsBackToTheRepositoryWideTree() {
        Path repositoryWide = write("docs/ai/adrs/TDR-0004-asr-service-ci-single-path-scoped-workflow.md");

        assertThat(resolve("TDR", 4, "test-automation/tests/api/headers.test.ts").candidates())
                .containsExactly(repositoryWide);
    }

    @Test
    @DisplayName("the repository-wide tree wins over a foreign subtree's tree of the same number")
    void tdrCitation_fromAnotherSubtree_prefersTheRepositoryWideTreeOverAForeignSubtreesTree() {
        Path repositoryWide = write("docs/ai/adrs/TDR-0010-frontend-contract-typed-mock-seam.md");
        write("asr-service/docs/ai/adrs/TDR-0010-email-spi.md");

        assertThat(resolve("TDR", 10, "asr-participant-portal/src/main/webui/src/data/types.ts").candidates())
                .as("asr-participant-portal carries no decisions, so it inherits the repository-wide series, not asr-service's")
                .containsExactly(repositoryWide);
    }

    @Test
    @DisplayName("one number spelled by two files in one tree is a duplicate, not a miss")
    void tdrCitation_withTwoFilesInOneTree_isDuplicate() {
        write("docs/ai/adrs/TDR-0044-configure-security-response-headers.md");
        write("docs/ai/adrs/TDR-0044-frontend-i18n-onboarding-refusal.md");

        assertThat(resolve("TDR", 44, "AGENTS.md").outcome())
                .as("a citation cannot say which of the two it means, so the numbering is the defect")
                .isEqualTo(DecisionOutcome.DUPLICATE);
    }

    @Test
    @DisplayName("one number in two trees the citing file prefers neither of is ambiguous")
    void tdrCitation_carriedByTwoNonPreferredTrees_isAmbiguous() {
        write("asr-service/docs/ai/adrs/TDR-0013-onboarding-lifecycle-listeners.md");
        write("infrastructure/docs/tdr/0013-platform-postgres-private-flexible-server.md");

        assertThat(resolve("TDR", 13, "docs/ai/research/some-research.md").outcome())
                .as("the TDR namespace is not repository-unique, so a root-level citation of 0013 is unresolvable")
                .isEqualTo(DecisionOutcome.AMBIGUOUS);
    }

    @Test
    @DisplayName("duplicate decision numbers are reported for the repository, once each")
    void duplicatelyNumberedDecisions_namesBothFiles() {
        write("docs/ai/adrs/TDR-0044-configure-security-response-headers.md");
        write("docs/ai/adrs/TDR-0044-frontend-i18n-onboarding-refusal.md");
        write("docs/ai/adrs/TDR-0045-decentralize-rest-error-mapping.md");

        List<String> duplicates = DocReferenceIndex.over(root).duplicatelyNumberedDecisions();

        assertThat(duplicates).hasSize(1);
        assertThat(duplicates.getFirst()).as("both colliding filenames must be named, or the rename is a search")
                .contains("TDR-44").contains("TDR-0044-configure-security-response-headers.md")
                .contains("TDR-0044-frontend-i18n-onboarding-refusal.md");
    }

    @Test
    @DisplayName("a repository-root-relative path resolves as written")
    void referencedPath_presentAtTheRepositoryRoot_resolvesThere() {
        write("bdi-core/docs/agents/test-tiers.md");

        assertThat(DocReferenceIndex.over(root).resolvePath("bdi-core/docs/agents/test-tiers.md", Path.of("AGENTS.md"))
                .outcome()).isEqualTo(PathOutcome.RESOLVED_FROM_REPOSITORY_ROOT);
    }

    @Test
    @DisplayName("a citing-file-relative path resolves against the citing file's own directory")
    void referencedPath_writtenRelativeToTheCitingFile_resolvesThere() {
        write("bdi-core/docs/agents/test-tiers.md");

        assertThat(DocReferenceIndex.over(root)
                .resolvePath("../bdi-core/docs/agents/test-tiers.md", Path.of("asr-participant-portal/README.md"))
                .outcome())
                .isEqualTo(PathOutcome.RESOLVED_RELATIVE_TO_CITING_FILE);
    }

    @Test
    @DisplayName("a path resolvable only from the citing subtree's root is diagnosed as such")
    void referencedPath_resolvableOnlyFromTheCitingSubtreeRoot_isDiagnosedSeparatelyFromAMiss() {
        Path target = write("visibility-dashboard/docs/migration-roadmap.md");

        DocReferenceIndex.PathResolution resolution = DocReferenceIndex.over(root).resolvePath(
                "docs/migration-roadmap.md",
                Path.of("visibility-dashboard/backend/src/main/java/nl/bdi/cloudtower/itv/ItvSyncJob.java"));

        assertThat(resolution.outcome())
                .as("the document exists; the path is written as if visibility-dashboard were the repository root")
                .isEqualTo(PathOutcome.RESOLVED_ONLY_FROM_SUBTREE_ROOT);
        assertThat(resolution.target()).contains(target);
    }

    @Test
    @DisplayName("a path no rung of the ladder resolves is missing")
    void referencedPath_unresolvableByAnyRung_isMissing() {
        write("bdi-core/docs/agents/test-tiers.md");

        assertThat(DocReferenceIndex.over(root).resolvePath("docs/agents/verify-contract.md", Path.of("AGENTS.md"))
                .outcome()).isEqualTo(PathOutcome.MISSING);
        assertThat(DocReferenceIndex.over(root).resolvePath("docs/agents/verify-contract.md", Path.of("AGENTS.md"))
                .target()).isEmpty();
    }

    @Test
    @DisplayName("a ../ chain that escapes the repository root resolves nowhere, however real the file above it")
    void referencedPath_normalisingAboveTheRepositoryRoot_isMissing() {
        write("bdi-core/docs/agents/test-tiers.md");
        Path nested = write("nested-checkout/AGENTS.md").getParent();

        DocReferenceIndex.PathResolution resolution = DocReferenceIndex.over(nested)
                .resolvePath("../bdi-core/docs/agents/test-tiers.md", Path.of("AGENTS.md"));

        assertThat(resolution.outcome()).as("""
                The file exists, but not inside the repository being scanned. A checkout nested inside another must \
                not be able to satisfy its own broken references out of its parent: that would make the verdict \
                depend on where the checkout is parked.""").isEqualTo(PathOutcome.MISSING);
        assertThat(resolution.target()).isEmpty();
    }

    @Test
    @DisplayName("a directory named for a series but holding no record is not a tree")
    void directoryNamedForASeriesWithoutRecords_isNotATree() {
        write("subsystem/docs/adrs/README.md");
        write("subsystem/docs/adrs/TDR-TEMPLATE.md");
        write("docs/ai/adrs/TDR-0010-frontend-contract-typed-mock-seam.md");

        assertThat(DocReferenceIndex.over(root).decisionTrees())
                .as("an index page and a template are not decisions; a tree is where records actually live")
                .containsExactly("TDR docs/ai/adrs");
    }

    @Test
    @DisplayName("both decision filename shapes make a tree: an explicit series prefix, and a bare number")
    void bothDecisionFilenameShapes_makeATree() {
        write("docs/ai/adrs/TDR-0010-frontend-contract-typed-mock-seam.md");
        write("infrastructure/docs/tdr/0010-platform-postgres-private-flexible-server.md");

        assertThat(DocReferenceIndex.over(root).decisionTrees()).as("""
                This repository writes decision filenames both ways, and a discovery rule that recognised only one \
                shape would silently lose a whole tree.""")
                .containsExactly("TDR docs/ai/adrs", "TDR infrastructure/docs/tdr");
    }

    @Test
    @DisplayName("a number carried by three trees resolves to the citing file's own tree")
    void tdrCitation_collidingAcrossThreeTrees_resolvesPerCitingSubtree() {
        Path repositoryWide = write("docs/ai/adrs/TDR-0008-move-frontend-behaviour-tests-to-vitest.md");
        Path asrService = write("asr-service/docs/ai/adrs/TDR-0008-move-validation-status-to-attribute.md");
        Path infrastructure = write("infrastructure/docs/tdr/0008-argocd-gitops-controller.md");

        assertThat(resolve("TDR", 8, "asr-service/src/main/java/Foo.java").candidates())
                .as("the real three-way collision in this repository's 0006-0012 range, in fixture form")
                .containsExactly(asrService);
        assertThat(resolve("TDR", 8, "infrastructure/bootstrap-runner/scripts/bootstrap-cluster.sh").candidates())
                .containsExactly(infrastructure);
        assertThat(resolve("TDR", 8, "asr-participant-portal/src/main/webui/src/data/types.ts").candidates())
                .as("asr-participant-portal keeps no decisions of its own, so it inherits the repository-wide tree")
                .containsExactly(repositoryWide);
    }

    @Test
    @DisplayName("a number carried only by two foreign subtrees is ambiguous, never an arbitrary winner")
    void tdrCitation_collidingAcrossTwoForeignTrees_isAmbiguous() {
        Path asrService = write("asr-service/docs/ai/adrs/TDR-0009-document-evidence-download.md");
        Path infrastructure = write("infrastructure/docs/tdr/0009-external-secrets-operator.md");

        DecisionResolution resolution = resolve("TDR", 9, "asr-participant-portal/src/main/webui/src/data/types.ts");

        assertThat(resolution.outcome())
                .as("""
                        No citation from asr-participant-portal can say which of the two it means, so picking one would launder an \
                        unanswerable reference into a green.""")
                .isEqualTo(DecisionOutcome.AMBIGUOUS);
        assertThat(resolution.candidates()).as("both candidates are named, so the citation can be made specific")
                .containsExactly(asrService, infrastructure);
    }

    @Test
    @DisplayName("a series-named directory under an excluded tree is not a decision tree")
    void decisionTree_underAnExcludedDirectory_isNotDiscovered() {
        write("asr-participant-portal/src/main/webui/node_modules/vendored/docs/arc42/09-decisions/00001-vendored.md");
        write("asr-service/target/generated-docs/tdr/TDR-0001-generated.md");
        write("docs/arc42/09-decisions/00023-test-strategy.md");

        DocReferenceIndex index = DocReferenceIndex.over(root);

        assertThat(index.decisionTrees()).as("""
                Discovery reads the same file set the scanner reads, so it must apply the same scope: a vendored \
                dependency's or a generated tree's decisions are not this repository's, and indexing them makes a \
                citation resolve to a document nobody here maintains.""")
                .containsExactly("ADR docs/arc42/09-decisions");
        assertThat(resolve("ADR", 1, "asr-participant-portal/src/main/webui/src/data/types.ts").outcome())
                .as("a number only a vendored copy carries is missing, not resolved")
                .isEqualTo(DecisionOutcome.MISSING);
        assertThat(resolve("TDR", 1, "asr-service/src/main/java/Foo.java").outcome())
                .as("and neither does build output contribute a TDR tree")
                .isEqualTo(DecisionOutcome.MISSING);
    }

    private DocReferenceIndex.DecisionResolution resolve(String series, int number, String citingFile) {
        return DocReferenceIndex.over(root).resolve(new DecisionCitation(series, number), Path.of(citingFile));
    }

    private Path write(String relativePath) {
        return repository.write(relativePath, "# fixture\n");
    }
}
