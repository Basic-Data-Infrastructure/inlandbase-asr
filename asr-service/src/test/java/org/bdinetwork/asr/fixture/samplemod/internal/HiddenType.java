package org.bdinetwork.asr.fixture.samplemod.internal;

/// Negative-test fixture: a hidden (non-seam) type of the synthetic module `samplemod`. Reaching it from outside the
/// module must trip the seam rule. Lives under the test tree, so [org.bdinetwork.asr.ModuleBoundaryTest]'s production
/// `@AnalyzeClasses` scope ([com.tngtech.archunit.core.importer.ImportOption.DoNotIncludeTests]) never sees it.
public class HiddenType {
}
