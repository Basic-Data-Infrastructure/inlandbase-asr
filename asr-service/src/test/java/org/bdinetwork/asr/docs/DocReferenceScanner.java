package org.bdinetwork.asr.docs;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.MalformedInputException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.bdinetwork.asr.docs.DocReferenceIndex.DecisionCitation;
import org.bdinetwork.asr.docs.DocReferenceIndex.DecisionResolution;
import org.bdinetwork.asr.docs.DocReferenceIndex.PathResolution;

/// Reads a repository's tracked files, extracts every internal document reference it recognises, and resolves each
/// through [DocReferenceIndex].
///
/// The scope is deliberate and stated in `bdi-core/docs/agents/doc-link-check.md`: tracked text files a human or an
/// agent reads, excluding build output, dependency trees and generated sources. The file set comes from
/// [TrackedFiles], so a file the repository does not contain — scratch notes, a git-ignored artefact, another checkout
/// parked inside this one — can never produce a finding. What counts as a reference is equally deliberate — a repository
/// path under a `docs/` directory, and a decision citation at the series' own written width. Everything else, notably an
/// external URL, is out of scope: this check exists for the references that rot silently, and a dead link to somebody
/// else's website is neither silent nor ours to fix.
final class DocReferenceScanner {

    /// File types worth reading: source and configuration a reference is written into, plus the Markdown corpus.
    private static final Set<String> SCANNED_EXTENSIONS = Set.of("java", "md", "ts", "tsx", "vue", "js", "mjs", "cjs",
            "sh", "bats", "properties", "sql", "xml", "yaml", "yml", "tf", "hcl", "json", "txt");

    /// Directory names never read: build output, dependency trees, virtual environments and caches. Every one of these
    /// is either generated or vendored, so a reference inside it is not ours to keep true. Most are also git-ignored and
    /// therefore already outside the tracked file set; this holds for the few that a subtree tracks anyway.
    private static final Set<String> EXCLUDED_DIRECTORIES = Set.of(".git", "target", "node_modules", "dist", "build",
            "coverage", "playwright-report", "test-results", ".venv", "__pycache__", ".terraform", ".nx", ".idea",
            ".gradle", ".m2", ".quinoa", ".yarn", ".mvn");

    /// The check's own sources and allow-list. Their whole job is to hold deliberately broken references — fixture
    /// trees, a mutation demonstration, and the list of references already accounted for — so scanning them would make
    /// the check red on its own evidence.
    ///
    /// Matched as a path SUFFIX rather than against the repository root, so the exclusion still holds for a copy of the
    /// module sitting one nesting level deeper than the root the scan was pointed at.
    private static final Set<Path> EXCLUDED_PATH_SUFFIXES = Set.of(
            Path.of("asr-service/src/test/java/org/bdinetwork/asr/docs"),
            Path.of("asr-service/src/test/resources/doc-links"));

    /// Generated sources, which carry whatever their generator emitted.
    private static final Set<String> EXCLUDED_FILENAME_SUFFIXES = Set.of(".gen.d.ts", ".gen.ts", "-lock.json",
            "package-lock.json", "yarn.lock");

    /// A referenced repository path: a whole `docs` path segment, then a filename with one of the document extensions
    /// this repository stores, then an optional `#section` anchor. The optional prefix carries `../` chains and subtree
    /// prefixes, so a citing-file-relative reference is captured whole rather than truncated at `docs/`.
    ///
    /// `docs` must be a whole segment and the match may not begin mid-segment, which is what keeps `javadocs/` and a
    /// `docs-api/` URL out — both look like a reference to a looser pattern and neither is one.
    ///
    /// The anchor is part of the match because the accepted-reference list is keyed on the reference TEXT: a reference
    /// truncated at the extension cannot be named by an entry that spells it as it was written.
    private static final Pattern REFERENCED_PATH = Pattern.compile("(?<![A-Za-z0-9._/-])(?:\\.{1,2}/)*"
            + "(?:[A-Za-z0-9._-]+/)*docs/[A-Za-z0-9._/-]+\\.(?:md|ya?ml|json|pdf|wsdl|xlsx|adoc|txt|sql|png|html)"
            + "(?:#[A-Za-z0-9._-]+)?");

    /// A URL from its scheme separator onwards: `://`, then everything up to a character that cannot continue one. The
    /// scheme in front of it is taken by walking back over scheme characters, which keeps this pattern free of a leading
    /// unbounded run — one of those made the repository-wide scan six times slower through backtracking.
    ///
    /// Most of these terminators ARE an enclosing construct's own delimiter — a Markdown link's `)`, an autolink's `>`,
    /// a code span's backtick, a quoted attribute's quote — which is a parse of the construct rather than a guess about
    /// spacing. A BARE url, with no enclosing bracket/quote/backtick at all, has no such delimiter to parse: whitespace
    /// and the comma/semicolon added for it are a terminator by convention, not by construct, because prose commonly
    /// runs a sentence straight on from one (`see https://example.org, then docs/agents/x.md`). This is a real gap, not
    /// a full parse: a bare URL whose own query string or path genuinely contains a comma or semicolon is
    /// over-terminated by it, and a bare URL followed by some OTHER unbracketed punctuation (a bare URL then a colon,
    /// say) still swallows whatever comes right after. Accepted rather than chased further, because a full grammar for
    /// "where does an unbracketed URL end" is a much larger parser for a check whose scope is deliberately narrow.
    private static final Pattern URL_FROM_SCHEME_SEPARATOR = Pattern.compile("://[^\\s,;)>\\]\"'`]*");

    /// A decision citation at its series' own written width — five or six digits for an ADR, four for a TDR —
    /// optionally followed by a TDR owner namespace, and terminated by a non-alphanumeric character. The width and the
    /// terminator together keep the templates' `ADR-000NN` and `TDR-00NN` placeholders out: a placeholder is not a
    /// citation, and a check that reds on the template teaches people to delete the check.
    private static final Pattern DECISION_CITATION = Pattern
            .compile("\\b(ADR-\\d{5,6}|TDR-(?:CORE-|MARKETPLACE-|INLANDBASE-)?\\d{4})(?![A-Za-z0-9])");

    /// A path shape standing in for a real one in prose: an ellipsis, or an `N`-run placeholder for a number.
    private static final Pattern PLACEHOLDER_SHAPE = Pattern.compile("\\.\\.\\.|NNN+|<[^>]*>");

    private final DocReferenceIndex index;

    DocReferenceScanner(DocReferenceIndex index) {
        this.index = index;
    }

    /// Every reference in the repository that does not resolve, in scan order.
    ///
    /// A resolved reference produces no finding at all, so the returned list is what a build has to be able to account
    /// for — either empty, or matched entry for entry by an accepted-reference list.
    List<Finding> scan() {
        List<Finding> findings = new ArrayList<>();
        for (Path file : scannedFiles()) {
            findings.addAll(findingsIn(file));
        }
        return List.copyOf(findings);
    }

    private List<Finding> findingsIn(Path file) {
        Path relativeFile = index.repositoryRoot().relativize(file);
        List<Finding> findings = new ArrayList<>();
        List<String> lines = readLines(file);
        for (int lineNumber = 1; lineNumber <= lines.size(); lineNumber++) {
            String line = lines.get(lineNumber - 1);
            collectPathFindings(relativeFile, lineNumber, line, findings);
            collectDecisionFindings(relativeFile, lineNumber, line, findings);
        }
        return findings;
    }

    private void collectPathFindings(Path relativeFile, int lineNumber, String line, List<Finding> findings) {
        List<Span> urls = line.contains("://") ? urlSpansIn(line) : List.<Span>of();
        Matcher matcher = REFERENCED_PATH.matcher(line);
        while (matcher.find()) {
            String reference = matcher.group();
            if (isWithinAUrl(urls, matcher.start()) || PLACEHOLDER_SHAPE.matcher(reference).find()) {
                continue;
            }
            PathResolution resolution = index.resolvePath(reference, relativeFile);
            switch (resolution.outcome()) {
            case MISSING -> findings.add(new Finding(relativeFile, lineNumber, reference, Reason.NO_SUCH_FILE, ""));
            case RESOLVED_ONLY_FROM_SUBTREE_ROOT -> findings.add(new Finding(relativeFile, lineNumber, reference,
                    Reason.WRITTEN_AS_IF_SUBTREE_WERE_REPOSITORY_ROOT,
                    resolution.target().map(index.repositoryRoot()::relativize).map(Path::toString).orElse("")));
            default -> {
                // Resolved: nothing to report.
            }
            }
        }
    }

    private void collectDecisionFindings(Path relativeFile, int lineNumber, String line, List<Finding> findings) {
        List<Span> resolvedDocumentPaths = resolvedDocumentPaths(relativeFile, line);
        List<Span> urls = line.contains("://") ? urlSpansIn(line) : List.<Span>of();
        Matcher matcher = DECISION_CITATION.matcher(line);
        while (matcher.find()) {
            if (isWithinAUrl(urls, matcher.start()) || isWithinAPath(resolvedDocumentPaths, matcher.start())) {
                continue;
            }
            String citationText = matcher.group(1);
            int separator = citationText.lastIndexOf('-');
            String series = citationText.substring(0, separator);
            int number = Integer.parseInt(citationText.substring(separator + 1));
            DecisionResolution resolution = index.resolve(new DecisionCitation(series, number), relativeFile);
            String candidates = resolution.candidates().stream().map(index.repositoryRoot()::relativize)
                    .map(Path::toString).reduce((left, right) -> left + ", " + right).orElse("");
            switch (resolution.outcome()) {
            case MISSING -> findings
                    .add(new Finding(relativeFile, lineNumber, citationText, Reason.NO_SUCH_DECISION, ""));
            case DUPLICATE -> findings.add(
                    new Finding(relativeFile, lineNumber, citationText, Reason.DUPLICATE_DECISION_NUMBER,
                            candidates));
            case AMBIGUOUS -> findings.add(new Finding(relativeFile, lineNumber, citationText,
                    Reason.AMBIGUOUS_ACROSS_DECISION_TREES, candidates));
            default -> {
                // Resolved: nothing to report.
            }
            }
        }
    }

    private List<Span> resolvedDocumentPaths(Path relativeFile, String line) {
        List<Span> paths = new ArrayList<>();
        List<Span> urls = line.contains("://") ? urlSpansIn(line) : List.<Span>of();
        Matcher matcher = REFERENCED_PATH.matcher(line);
        while (matcher.find()) {
            String reference = matcher.group();
            if (isWithinAUrl(urls, matcher.start()) || PLACEHOLDER_SHAPE.matcher(reference).find()) {
                continue;
            }
            DocReferenceIndex.PathOutcome outcome = index.resolvePath(reference, relativeFile).outcome();
            if (outcome == DocReferenceIndex.PathOutcome.RESOLVED_FROM_REPOSITORY_ROOT
                    || outcome == DocReferenceIndex.PathOutcome.RESOLVED_RELATIVE_TO_CITING_FILE) {
                paths.add(new Span(matcher.start(), matcher.end()));
            }
        }
        return paths;
    }

    private static boolean isWithinAPath(List<Span> paths, int start) {
        return paths.stream().anyMatch(path -> path.covers(start));
    }

    /// The stretches of `line` the URLs in it occupy, each taken from the first character of its scheme.
    private static List<Span> urlSpansIn(String line) {
        List<Span> spans = new ArrayList<>();
        Matcher matcher = URL_FROM_SCHEME_SEPARATOR.matcher(line);
        while (matcher.find()) {
            spans.add(new Span(startOfSchemeBefore(line, matcher.start()), matcher.end()));
        }
        return spans;
    }

    /// Where the scheme ending at `separator` begins.
    private static int startOfSchemeBefore(String line, int separator) {
        int start = separator;
        while (start > 0 && isSchemeCharacter(line.charAt(start - 1))) {
            start--;
        }
        return start;
    }

    private static boolean isSchemeCharacter(char character) {
        return Character.isLetterOrDigit(character) || character == '+' || character == '.' || character == '-';
    }

    /// Whether the match starting at `start` is inside one of the line's URLs, and so out of scope.
    private static boolean isWithinAUrl(List<Span> urls, int start) {
        return urls.stream().anyMatch(url -> url.covers(start));
    }

    /// The tracked files this check reads, in path order.
    ///
    /// Nothing here probes the filesystem for a nested checkout: an agent worktree's or a submodule's files are not in
    /// this repository's index, so they are already out. That is a stronger guarantee than the walk's `.git` probe was —
    /// it holds for every second checkout, wherever it is parked.
    private List<Path> scannedFiles() {
        return index.trackedFiles().stream()
                .filter(file -> isScanned(file.getFileName().toString()))
                .filter(file -> !isExcluded(index.repositoryRoot().relativize(file))).toList();
    }

    /// Whether `relativeFile` sits under a directory outside the scan's scope: generated or vendored output, or the
    /// check's own fixtures.
    ///
    /// Visible to [DocReferenceIndex], which discovers decision trees over the same file set and so must apply the same
    /// scope. A series-named directory inside `node_modules/` or `target/` holds a vendored or generated copy's
    /// decisions, and indexing those makes a citation resolve to a document this repository does not maintain.
    static boolean isExcluded(Path relativeFile) {
        for (Path directory = relativeFile.getParent(); directory != null; directory = directory.getParent()) {
            if (EXCLUDED_DIRECTORIES.contains(directory.getFileName().toString())
                    || EXCLUDED_PATH_SUFFIXES.stream().anyMatch(directory::endsWith)) {
                return true;
            }
        }
        return false;
    }

    private static boolean isScanned(String filename) {
        if (EXCLUDED_FILENAME_SUFFIXES.stream().anyMatch(filename::endsWith)) {
            return false;
        }
        int dot = filename.lastIndexOf('.');
        return dot > 0 && SCANNED_EXTENSIONS.contains(filename.substring(dot + 1));
    }

    private static List<String> readLines(Path file) {
        try {
            return Files.readAllLines(file);
        } catch (MalformedInputException e) {
            return List.of(); // Not text after all; nothing a human reads, so nothing to keep true.
        } catch (IOException e) {
            throw new UncheckedIOException("Cannot read " + file, e);
        }
    }

    /// A half-open stretch of one line.
    private record Span(int start, int end) {

        boolean covers(int index) {
            return index >= start && index < end;
        }
    }

    /// Why a reference does not resolve. The distinction is the point: the four cases have four different fixes.
    enum Reason {
        NO_SUCH_FILE("no file at this path"),
        WRITTEN_AS_IF_SUBTREE_WERE_REPOSITORY_ROOT(
                "written as if the citing file's own subtree were the repository root"),
        NO_SUCH_DECISION("no decision file carries this number"),
        DUPLICATE_DECISION_NUMBER("this number is carried by two files, so the citation is ambiguous"),
        AMBIGUOUS_ACROSS_DECISION_TREES("this number exists in several decision trees and none is the citing "
                + "subtree's own, so the citation cannot say which");

        private final String explanation;

        Reason(String explanation) {
            this.explanation = explanation;
        }

        String explanation() {
            return explanation;
        }
    }

    /// One unresolvable reference, rendered as `<file>:<line> -> <reference> (<reason>)` so a red is fixable without a
    /// search, and keyed for acceptance on file and reference alone — a line number would rot on the next edit above it.
    record Finding(Path citingFile, int line, String reference, Reason reason, String detail) {

        String key() {
            return "%s -> %s".formatted(citingFile, reference);
        }

        @Override
        public String toString() {
            String suffix = detail.isEmpty() ? "" : "; found instead at " + detail;
            return "%s:%d -> %s (%s%s)".formatted(citingFile, line, reference, reason.explanation(), suffix);
        }
    }
}
