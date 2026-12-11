package org.bdinetwork.asr.docs;

import java.nio.file.Path;
import java.util.Set;

import org.bdinetwork.asr.docs.DocReferenceScanner.Finding;

/// Recognises a finding that reports a reference into BDI Core, BDI Marketplace or Inlandbase ASR, which live in their
/// own repositories at a version this one does not pin. The doc-link check leaves such references unchecked: here they
/// could only pass by the accident of a sibling checkout.
///
/// External are a `TDR-CORE-`, `TDR-MARKETPLACE-` or `TDR-INLANDBASE-` citation, an `ADR-` citation no decision file
/// here carries (this repository keeps no ADRs, and ADR numbers are unique across repositories), and a path that lands
/// under `bdi-core/`, `bdi-marketplace/` or `inlandbase/`.
///
/// @implNote The price is that a mistyped ADR number or Core path is no longer caught here; checking against a pinned
///           Core release would catch it.
final class ExternalReferences {

    /// The top-level directories of the former monorepo whose content lives in repositories of their own.
    private static final Set<String> REPOSITORIES = Set.of("bdi-core", "bdi-marketplace", "inlandbase");

    /// The decision series only those repositories keep.
    private static final Set<String> SERIES = Set.of("TDR-CORE", "TDR-MARKETPLACE", "TDR-INLANDBASE");

    private final Path repositoryRoot;

    ExternalReferences(Path repositoryRoot) {
        this.repositoryRoot = repositoryRoot.toAbsolutePath().normalize();
    }

    /// Whether `finding` reports a reference into another repository rather than a broken one in this repository.
    boolean covers(Finding finding) {
        return switch (finding.reason()) {
        case NO_SUCH_DECISION -> isExternalSeries(finding.reference());
        case NO_SUCH_FILE -> landsInAnotherRepository(finding.reference(), finding.citingFile());
        default -> false;
        };
    }

    private static boolean isExternalSeries(String citation) {
        String series = citation.substring(0, citation.lastIndexOf('-'));
        return series.equals("ADR") || SERIES.contains(series);
    }

    private boolean landsInAnotherRepository(String reference, Path citingFile) {
        String path = reference.contains("#") ? reference.substring(0, reference.indexOf('#')) : reference;
        Path citingDirectory = citingFile.getParent();
        return isInAnotherRepository(repositoryRoot.resolve(path)) || citingDirectory != null
                && isInAnotherRepository(repositoryRoot.resolve(citingDirectory).resolve(path));
    }

    private boolean isInAnotherRepository(Path candidate) {
        Path normalized = candidate.normalize();
        if (!normalized.startsWith(repositoryRoot) || normalized.equals(repositoryRoot)) {
            return false;
        }
        return REPOSITORIES.contains(repositoryRoot.relativize(normalized).getName(0).toString());
    }
}
