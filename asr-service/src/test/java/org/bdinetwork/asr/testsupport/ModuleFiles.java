package org.bdinetwork.asr.testsupport;

import java.net.URISyntaxException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.CodeSource;

/// Resolves a file a test reads by path against the `asr-service` module directory, whatever directory the JVM was
/// started in.
///
/// @apiNote For source-scanning and cross-module tests only. A file on the classpath is read through
///          `getResourceAsStream`, which needs none of this.
/// @implNote The anchor is this class's own code source — `target/test-classes` — walked up to the nearest directory
///           holding a `pom.xml`. A working-directory-relative [Path#of] passes under Surefire, whose working directory
///           is the module directory, and fails from an IDE or any build invoked from the repository root. Under
///           `-Pcoverage`, quarkus-jacoco redefines test classes in memory, with a code source that has no location;
///           there the anchor is the `basedir` system property, which Surefire and Failsafe set to the module directory.
public final class ModuleFiles {

    private static final Path MODULE_DIRECTORY = locateModuleDirectory();

    private ModuleFiles() {
    }

    /// Resolves a module-relative path, which may climb out of the module (`../asr-participant-portal/…`) to a sibling
    /// module.
    ///
    /// @param relativePath slash-separated path relative to the `asr-service` module directory
    /// @return the absolute, normalised path
    public static Path at(String relativePath) {
        return MODULE_DIRECTORY.resolve(relativePath).normalize();
    }

    private static Path locateModuleDirectory() {
        var codeSourceDirectory = codeSourceDirectory();
        for (Path candidate = codeSourceDirectory; candidate != null; candidate = candidate.getParent()) {
            if (Files.isRegularFile(candidate.resolve("pom.xml"))) {
                return candidate;
            }
        }
        throw new IllegalStateException("No directory holding a pom.xml above " + codeSourceDirectory);
    }

    private static Path codeSourceDirectory() {
        CodeSource codeSource = ModuleFiles.class.getProtectionDomain().getCodeSource();
        if (codeSource == null || codeSource.getLocation() == null) {
            String basedir = System.getProperty("basedir");
            if (basedir == null) {
                throw new IllegalStateException(
                        "No code source location for " + ModuleFiles.class
                                + " and no basedir; cannot anchor module paths");
            }
            return Path.of(basedir).toAbsolutePath();
        }
        try {
            return Path.of(codeSource.getLocation().toURI()).toAbsolutePath();
        } catch (URISyntaxException e) {
            throw new IllegalStateException("Code source location is not a file path: " + codeSource.getLocation(), e);
        }
    }
}
