package org.bdinetwork.asr.testsupport;

import java.io.IOException;
import java.net.JarURLConnection;
import java.net.URISyntaxException;
import java.net.URL;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.attribute.PosixFilePermission;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.Collections;
import java.util.Comparator;
import java.util.Set;
import java.util.jar.JarFile;

/// Stages application and library changelogs under one classpath-shaped directory for Liquibase CLI tests.
public final class LiquibaseTestResources implements AutoCloseable {

    private static final Set<PosixFilePermission> READABLE_DIRECTORY = PosixFilePermissions.fromString("rwxr-xr-x");

    private static final Set<PosixFilePermission> READABLE_FILE = PosixFilePermissions.fromString("rw-r--r--");

    static final String CORE_CHANGELOGS = "db/changelog/bdi-core";

    static final String MARKETPLACE_CHANGELOGS = "db/changelog/marketplace";

    private final Path root;

    private LiquibaseTestResources(Path root) {
        this.root = root;
    }

    public static LiquibaseTestResources create() throws IOException {
        Path target = ModuleFiles.at("target");
        Files.createDirectories(target);
        Path root = Files.createTempDirectory(target, "liquibase-resources-");
        try {
            copyTree(ModuleFiles.at("src/main/resources"), root);
            copyClasspathTree(CORE_CHANGELOGS, root);
            copyClasspathTree(MARKETPLACE_CHANGELOGS, root);
            copyTree(ModuleFiles.at("src/test/resources/legacy-db-changelog"), root.resolve("legacy-db-changelog"));
            makeReadableByContainers(root);
            return new LiquibaseTestResources(root);
        } catch (IOException | RuntimeException failure) {
            try {
                deleteTree(root);
            } catch (IOException cleanupFailure) {
                failure.addSuppressed(cleanupFailure);
            }
            throw failure;
        }
    }

    /// Makes the staged tree world-readable: the Liquibase CLI container runs as a non-root user, and a temporary
    /// directory is owner-only on POSIX file systems, so a bind mount of it reads as empty on native Linux Docker. Set
    /// after copying, because a permission requested at creation is still narrowed by the process umask.
    private static void makeReadableByContainers(Path root) throws IOException {
        if (!root.getFileSystem().supportedFileAttributeViews().contains("posix")) {
            return;
        }
        try (var paths = Files.walk(root)) {
            for (Path path : paths.toList()) {
                Files.setPosixFilePermissions(path, Files.isDirectory(path) ? READABLE_DIRECTORY : READABLE_FILE);
            }
        }
    }

    public Path root() {
        return root;
    }

    @Override
    public void close() throws IOException {
        deleteTree(root);
    }

    /// Copies every classpath directory named `resourceDirectory` — one per library jar (or `target/classes`, in a
    /// reactor build) — under `root`, so the library changelogs come from the artifacts the application runs with, not
    /// from library source on the disk.
    private static void copyClasspathTree(String resourceDirectory, Path root) throws IOException {
        var urls = Collections.list(LiquibaseTestResources.class.getClassLoader().getResources(resourceDirectory));
        if (urls.isEmpty()) {
            throw new IllegalStateException("No " + resourceDirectory + " on the test classpath");
        }
        for (URL url : urls) {
            if ("file".equals(url.getProtocol())) {
                try {
                    copyTree(Path.of(url.toURI()), root.resolve(resourceDirectory));
                } catch (URISyntaxException e) {
                    throw new IOException("Not a file path: " + url, e);
                }
            } else {
                copyFromJar(url, resourceDirectory, root);
            }
        }
    }

    private static void copyFromJar(URL url, String resourceDirectory, Path root) throws IOException {
        var connection = (JarURLConnection) url.openConnection();
        connection.setUseCaches(false);
        try (JarFile jar = connection.getJarFile()) {
            for (var entry : Collections.list(jar.entries())) {
                if (entry.isDirectory() || !entry.getName().startsWith(resourceDirectory + "/")) {
                    continue;
                }
                Path target = root.resolve(entry.getName());
                Files.createDirectories(target.getParent());
                try (var in = jar.getInputStream(entry)) {
                    Files.copy(in, target, StandardCopyOption.REPLACE_EXISTING);
                }
            }
        }
    }

    private static void copyTree(Path source, Path destination) throws IOException {
        try (var paths = Files.walk(source)) {
            for (Path path : paths.toList()) {
                Path target = destination.resolve(source.relativize(path));
                if (Files.isDirectory(path)) {
                    Files.createDirectories(target);
                } else {
                    Files.createDirectories(target.getParent());
                    Files.copy(path, target, StandardCopyOption.REPLACE_EXISTING);
                }
            }
        }
    }

    private static void deleteTree(Path root) throws IOException {
        try (var paths = Files.walk(root)) {
            for (Path path : paths.sorted(Comparator.reverseOrder()).toList()) {
                Files.delete(path);
            }
        }
    }
}
