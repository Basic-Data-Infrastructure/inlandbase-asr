package org.bdinetwork.asr;

import org.bdinetwork.archunit.SecurityHygieneRules;
import org.bdinetwork.asr.testsupport.NotCoreTestFixtures;

import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.junit.AnalyzeClasses;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.junit.ArchTests;

/// ArchUnit rules for production-code hygiene and OWASP ASVS 5.0 security compliance.
@AnalyzeClasses(packages = { "org.bdinetwork", "nl.ctn" }, importOptions = { ImportOption.DoNotIncludeTests.class,
        NotCoreTestFixtures.class })
public class ProductionHygieneArchitectureTest {

    @ArchTest
    static final ArchTests security_hygiene = ArchTests.in(SecurityHygieneRules.class);
}
