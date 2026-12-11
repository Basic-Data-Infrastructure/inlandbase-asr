package org.bdinetwork.asr.testsupport;

import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.core.importer.Location;

/// Leaves out the classes of bdi-core-runtime's tests jar. They are test fixtures, but ArchUnit's
/// [ImportOption.DoNotIncludeTests] only recognises a `test-classes` directory, so without this option the fixtures
/// would be judged as production code by the rules that scan production code.
public final class NotCoreTestFixtures implements ImportOption {

    @Override
    public boolean includes(Location location) {
        return !location.contains("-tests.jar");
    }
}
