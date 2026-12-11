package org.bdinetwork.asr.docs;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/// Resolves an internal document reference — a repository path or a decision citation such as `ADR-00023` or `TDR-0044`
/// — against one repository root, with no side effects and no reliance on the working directory.
///
/// Two properties of this repository make naive resolution wrong, and both live here rather than in the scanner:
/// decision filenames use inconsistent zero-padding widths, and the TDR series is spread over several trees that number
/// independently, so the same `TDR-00NN` names different documents depending on which subtree cites it.
///
/// The trees themselves are DISCOVERED from the repository's tracked contents, never listed here. A subtree that starts
/// keeping its own decisions is found without a code change — with an inventory in source, it was found only once
/// somebody remembered to extend the list, and until then every citation of the new tree read as a missing decision.
final class DocReferenceIndex {

    /// A decision record's filename: an optional explicit series and owner prefix, then the number and a slug. Both
    /// legacy shapes (`TDR-0010-email-spi.md`, `0014-tls-letsencrypt-dns01-wildcard.md`) and owner namespaces
    /// are recognised.
    private static final Pattern DECISION_FILENAME = Pattern.compile(
            "^(?:(ADR|TDR)(?:-(CORE|MARKETPLACE|INLANDBASE))?-)?(\\d+)-.+\\.md$");

    /// Each series and the width its numbers are written at, which is the same rule the scanner's citation pattern
    /// applies. The width is what tells a record apart from a look-alike: `asr-service/docs/adr/0003-*.md` is written
    /// four digits wide in a directory naming the ADR series, so no `ADR-00003` citation can mean it, and indexing it as
    /// ADR 3 would resolve asr-service's citations of the repository-wide ADR-00003 to the wrong document.
    private static final Map<String, Series> SERIES = Map.of("ADR", new Series(5, 6), "TDR", new Series(4, 4),
            "TDR-CORE", new Series(4, 4), "TDR-MARKETPLACE", new Series(4, 4),
            "TDR-INLANDBASE", new Series(4, 4));

    private final Path repositoryRoot;

    /// The repository's tracked files, absolute and in path order — the content both this index and
    /// [DocReferenceScanner] read, listed once per index rather than once per reader.
    private final List<Path> trackedFiles;

    /// Decision files per tree, keyed by the decision number the filename encodes. A number mapping to more than one
    /// file is the duplicate case, kept rather than collapsed so it can be reported.
    private final Map<DecisionTree, Map<Integer, List<Path>>> decisionsByTree;

    private DocReferenceIndex(Path repositoryRoot) {
        this.repositoryRoot = repositoryRoot;
        this.trackedFiles = TrackedFiles.under(repositoryRoot);
        this.decisionsByTree = discoverDecisionTrees(repositoryRoot, trackedFiles);
    }

    static DocReferenceIndex over(Path repositoryRoot) {
        return new DocReferenceIndex(repositoryRoot.toAbsolutePath().normalize());
    }

    Path repositoryRoot() {
        return repositoryRoot;
    }

    List<Path> trackedFiles() {
        return trackedFiles;
    }

    /// The decision trees found in this repository, as `<series> <directory>`, sorted.
    ///
    /// Observable so a test can pin the set against the repository as it stands: a tree appearing or disappearing is a
    /// change in what every bare citation means, and it must not pass unnoticed.
    List<String> decisionTrees() {
        return decisionsByTree.keySet().stream()
                .map(tree -> "%s %s".formatted(tree.series(), tree.directory())).sorted().toList();
    }

    /// Where `citation` points, as seen from `citingFile`.
    ///
    /// Three stages, in the precedence `AGENTS.md` documents: the citing file's own subtree tree, because a bare
    /// `TDR-00NN` inside a subtree means that subtree's TDR; then the repository-wide tree, which everything not
    /// carrying its own decisions inherits; then whatever is left. Only that last stage can be
    /// [DecisionOutcome#AMBIGUOUS] — a number carried by two foreign subtrees and by no tree the citing file inherits,
    /// which no citation can disambiguate and no resolver should settle by coin toss.
    ///
    /// @param citingFile absolute, or relative to the repository root
    DecisionResolution resolve(DecisionCitation citation, Path citingFile) {
        String subtree = topLevelDirectoryOf(citingFile);
        List<DecisionTree> series = decisionsByTree.keySet().stream()
                .filter(tree -> tree.series().equals(citation.series())).toList();

        List<DecisionTree> ownSubtree = series.stream().filter(tree -> tree.isUnder(subtree)).toList();
        List<DecisionTree> repositoryWide = series.stream()
                .filter(tree -> tree.isRepositoryWide() && !ownSubtree.contains(tree)).toList();
        List<DecisionTree> remaining = series.stream()
                .filter(tree -> !ownSubtree.contains(tree) && !repositoryWide.contains(tree)).toList();

        for (List<DecisionTree> stage : List.of(ownSubtree, repositoryWide, remaining)) {
            DecisionResolution resolution = resolveWithin(stage, citation);
            if (resolution.outcome() != DecisionOutcome.MISSING) {
                return resolution;
            }
        }
        return new DecisionResolution(DecisionOutcome.MISSING, List.of());
    }

    /// Where a referenced repository path points, as seen from `citingFile`.
    ///
    /// The rung that hit is part of the answer, because rung three — resolvable only when the citing file's own subtree
    /// is treated as the repository root — is one recurring authoring mistake rather than a missing document, and naming
    /// it is what makes such a finding fixable without a search.
    ///
    /// Every rung is confined to the repository: a `../` chain that normalises above the root resolves nowhere, however
    /// many files happen to sit there. Without that, the verdict would depend on where the checkout is parked — a
    /// worktree nested inside its own main checkout would see the parent's documents and call a broken reference good.
    PathResolution resolvePath(String reference, Path citingFile) {
        // A `#section` anchor names a place inside the document, so it is no part of the path. Whether the section
        // exists is deliberately out of scope — the document is what rots.
        String path = reference.contains("#") ? reference.substring(0, reference.indexOf('#')) : reference;
        Optional<Path> fromRoot = containedFile(repositoryRoot.resolve(path));
        if (fromRoot.isPresent()) {
            return PathResolution.at(PathOutcome.RESOLVED_FROM_REPOSITORY_ROOT, fromRoot.get());
        }

        Path citingDirectory = relativeToRoot(citingFile).getParent();
        if (citingDirectory != null) {
            Optional<Path> fromCitingFile = containedFile(
                    repositoryRoot.resolve(citingDirectory).resolve(path));
            if (fromCitingFile.isPresent()) {
                return PathResolution.at(PathOutcome.RESOLVED_RELATIVE_TO_CITING_FILE, fromCitingFile.get());
            }
        }

        String subtree = topLevelDirectoryOf(citingFile);
        if (!subtree.isEmpty()) {
            Optional<Path> fromSubtree = containedFile(repositoryRoot.resolve(subtree).resolve(path));
            if (fromSubtree.isPresent()) {
                return PathResolution.at(PathOutcome.RESOLVED_ONLY_FROM_SUBTREE_ROOT, fromSubtree.get());
            }
        }

        return PathResolution.missing();
    }

    /// Decision numbers a single tree spells twice, as `<series>-<number> (<file>, <file>)` — an ambiguity in the
    /// numbering itself, so it is reported once for the repository rather than once per citation.
    List<String> duplicatelyNumberedDecisions() {
        List<String> duplicates = new ArrayList<>();
        decisionsByTree.forEach((tree, byNumber) -> byNumber.forEach((number, files) -> {
            if (files.size() > 1) {
                duplicates.add("%s-%d (%s)".formatted(tree.series(), number,
                        files.stream().map(file -> repositoryRoot.relativize(file).toString()).sorted()
                                .collect(Collectors.joining(", "))));
            }
        }));
        return duplicates.stream().sorted().toList();
    }

    /// `candidate` normalised, when it is a file this repository actually contains — empty when nothing is there, and
    /// equally empty when a `../` chain normalised the candidate out of the repository altogether.
    private Optional<Path> containedFile(Path candidate) {
        Path normalized = candidate.normalize();
        boolean inside = normalized.startsWith(repositoryRoot) && !normalized.equals(repositoryRoot);
        return inside && Files.isRegularFile(normalized) ? Optional.of(normalized) : Optional.empty();
    }

    private DecisionResolution resolveWithin(List<DecisionTree> trees, DecisionCitation citation) {
        List<Path> hits = trees.stream().map(tree -> numbersIn(tree).getOrDefault(citation.number(), List.<Path>of()))
                .flatMap(List::stream).sorted(Comparator.comparing(Path::toString)).toList();

        if (hits.isEmpty()) {
            return new DecisionResolution(DecisionOutcome.MISSING, List.of());
        }
        if (hits.size() == 1) {
            return new DecisionResolution(DecisionOutcome.RESOLVED, hits);
        }
        boolean withinOneTree = trees.stream()
                .anyMatch(tree -> numbersIn(tree).getOrDefault(citation.number(), List.of()).size() > 1);
        return new DecisionResolution(withinOneTree ? DecisionOutcome.DUPLICATE : DecisionOutcome.AMBIGUOUS, hits);
    }

    private Map<Integer, List<Path>> numbersIn(DecisionTree tree) {
        return decisionsByTree.getOrDefault(tree, Map.of());
    }

    /// The first path segment of `citingFile` relative to the repository root, or the empty string for a file sitting
    /// in the root itself.
    private String topLevelDirectoryOf(Path citingFile) {
        Path relative = relativeToRoot(citingFile);
        return relative.getNameCount() > 1 ? relative.getName(0).toString() : "";
    }

    private Path relativeToRoot(Path citingFile) {
        Path normalized = citingFile.normalize();
        return normalized.isAbsolute() ? repositoryRoot.relativize(normalized) : normalized;
    }

    /// The decision trees `trackedFiles` exhibits, each mapped to its records by the number their filenames encode.
    ///
    /// A tree is a directory whose own name names a decision series, holding at least one file whose name matches
    /// [#DECISION_FILENAME] at that series' written width, and lying inside the scan's own scope. Nothing about which
    /// directories those are is written here, which is the point: the convention is encoded, the inventory is measured.
    private static Map<DecisionTree, Map<Integer, List<Path>>> discoverDecisionTrees(
            Path repositoryRoot,
            List<Path> trackedFiles) {
        Map<DecisionTree, Map<Integer, List<Path>>> index = new LinkedHashMap<>();
        for (Path file : trackedFiles) {
            Path relative = repositoryRoot.relativize(file);
            Path directory = relative.getParent();
            if (directory == null || DocReferenceScanner.isExcluded(relative)) {
                continue;
            }
            Matcher filename = DECISION_FILENAME.matcher(file.getFileName().toString());
            Optional<String> directorySeries = seriesNamedByDirectory(directory);
            if (!filename.matches() || directorySeries.isEmpty()) {
                continue;
            }
            // An explicit prefix wins: the TDR tree under docs/ai/adrs holds TDRs, and an owner prefix
            // creates a distinct citation namespace within the TDR series.
            String series = filename.group(1) != null ? filename.group(1) : directorySeries.get();
            if (filename.group(2) != null) {
                series += "-" + filename.group(2);
            }
            String digits = filename.group(3);
            if (!seriesAdmits(series, digits)) {
                continue;
            }
            // Integer.parseInt normalises the padding width, so ADR-000017 and ADR-00017 are one decision.
            index.computeIfAbsent(new DecisionTree(series, directory), tree -> new LinkedHashMap<>())
                    .computeIfAbsent(Integer.parseInt(digits), number -> new ArrayList<>()).add(file);
        }
        return Map.copyOf(index);
    }

    /// Whether `digits` is written at `series`' own number width, which is what makes it a record of that series.
    private static boolean seriesAdmits(String series, String digits) {
        Series width = SERIES.get(series);
        return width != null && width.admits(digits);
    }

    /// The series `directory`'s own name declares, if it declares one.
    private static Optional<String> seriesNamedByDirectory(Path directory) {
        String name = directory.getFileName().toString().toLowerCase(Locale.ROOT);
        if (name.equals("tdr") || name.equals("tdrs")) {
            return Optional.of("TDR");
        }
        if (name.equals("adr") || name.equals("adrs") || name.equals("decisions") || name.endsWith("-decisions")) {
            return Optional.of("ADR");
        }
        return Optional.empty();
    }

    /// One decision series' written number width. A number outside it is not a record of that series, however much the
    /// filename looks like one.
    private record Series(int minimumWidth, int maximumWidth) {

        boolean admits(String digits) {
            return digits.length() >= minimumWidth && digits.length() <= maximumWidth;
        }
    }

    /// One directory holding the records of one decision series, relative to the repository root.
    private record DecisionTree(String series, Path directory) {

        /// Whether this tree belongs to `subtree`, the top-level directory of some citing file.
        boolean isUnder(String subtree) {
            return !subtree.isEmpty() && directory.getName(0).toString().equals(subtree);
        }

        /// Whether this tree is the repository-wide series every subtree without its own decisions inherits: the one
        /// living under the top-level `docs` directory.
        boolean isRepositoryWide() {
            return directory.getName(0).toString().equals("docs");
        }
    }

    /// A `<series>-<number>` citation, with the number already normalised away from its written padding width. A series
    /// may include an owner namespace, such as `TDR-CORE`.
    record DecisionCitation(String series, int number) {

        @Override
        public String toString() {
            return "%s-%d".formatted(series, number);
        }
    }

    enum DecisionOutcome {
        /// Exactly one file carries this number in the trees the citing file prefers.
        RESOLVED,
        /// No tree of this series carries the number.
        MISSING,
        /// One tree carries the number twice: the numbering itself is ambiguous.
        DUPLICATE,
        /// Several trees carry the number and the citing file prefers none of them.
        AMBIGUOUS
    }

    record DecisionResolution(DecisionOutcome outcome, List<Path> candidates) {
    }

    enum PathOutcome {
        RESOLVED_FROM_REPOSITORY_ROOT,
        RESOLVED_RELATIVE_TO_CITING_FILE,
        /// Resolvable only by treating the citing file's own subtree as the repository root — a real document behind a
        /// path nobody can follow from where it is written.
        RESOLVED_ONLY_FROM_SUBTREE_ROOT,
        MISSING
    }

    record PathResolution(PathOutcome outcome, Optional<Path> target) {

        static PathResolution at(PathOutcome outcome, Path target) {
            return new PathResolution(outcome, Optional.of(target));
        }

        static PathResolution missing() {
            return new PathResolution(PathOutcome.MISSING, Optional.empty());
        }
    }
}
