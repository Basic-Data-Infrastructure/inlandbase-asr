package org.bdinetwork.asr.testsupport;

import java.nio.file.Files;

/// The association's deployment material beside the application: `infrastructure/` with the preview and environment
/// copies of the realms, the preview scripts and the deployment docs. A copy of the application that leaves it out, such
/// as the BDI Demonstrator, skips the tests about it.
///
/// @apiNote Use as `@EnabledIf("org.bdinetwork.asr.testsupport.DeploymentTree#present")` on a test about that material,
///          so a copy without it reports the test as skipped instead of failing on a missing file.
public final class DeploymentTree {

    private DeploymentTree() {
    }

    /// Returns whether the deployment material is present in this checkout.
    public static boolean present() {
        return Files.isDirectory(ModuleFiles.at("../infrastructure/azure-cluster"));
    }
}
