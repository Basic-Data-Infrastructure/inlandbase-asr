package org.bdinetwork.asr.testsupport;

import java.nio.file.Files;
import java.nio.file.Path;

/// The installed `@basic-data-infrastructure/core-ui` package, as the CTN admin portal resolves it from its own
/// `node_modules`.
///
/// A test that needs Core's portal locales or OpenAPI snapshot reads them from here, never from library source on the
/// disk: after the repository split the library source is not part of this repository, only the installed package is.
///
/// @apiNote Fails with an instruction, not a bare `NoSuchFileException`, when the package is not installed.
public final class CoreUiPackage {

    private static final String PORTAL_WEBUI = "asr-admin-portal/src/main/webui";

    private CoreUiPackage() {
    }

    /// @param locale a locale tag such as `en-GB`
    /// @return Core's catalog for the locale, `src/i18n/locales/<locale>.json` in the package
    public static Path locale(String locale) {
        return installed().resolve("src/i18n/locales").resolve(locale + ".json");
    }

    /// @return Core's committed OpenAPI snapshot, `openapi/openapi.json` in the package
    public static Path openApi() {
        return installed().resolve("openapi/openapi.json");
    }

    private static Path installed() {
        return installedAt(ModuleFiles.at("../" + PORTAL_WEBUI));
    }

    /// @param webuiDirectory a portal's `src/main/webui` directory
    /// @return its installed `@basic-data-infrastructure/core-ui` directory
    /// @throws IllegalStateException when the package is not installed, naming the command that installs it
    static Path installedAt(Path webuiDirectory) {
        Path installed = webuiDirectory.resolve("node_modules/@basic-data-infrastructure/core-ui");
        if (!Files.isDirectory(installed)) {
            throw new IllegalStateException(
                    "The @basic-data-infrastructure/core-ui package is not installed at " + installed
                            + "; run npm ci in " + PORTAL_WEBUI + " first");
        }
        return installed;
    }
}
