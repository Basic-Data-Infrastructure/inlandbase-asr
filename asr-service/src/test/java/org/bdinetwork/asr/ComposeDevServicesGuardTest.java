package org.bdinetwork.asr;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Properties;

import javax.xml.parsers.DocumentBuilder;
import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.parsers.ParserConfigurationException;
import javax.xml.xpath.XPath;
import javax.xml.xpath.XPathConstants;
import javax.xml.xpath.XPathExpressionException;
import javax.xml.xpath.XPathFactory;

import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.w3c.dom.Document;
import org.w3c.dom.Node;
import org.xml.sax.SAXException;

import static org.assertj.core.api.Assertions.assertThat;

/// Pins the shape of the Mailpit Compose Dev Services guard in `application.properties`:
/// `quarkus.compose.devservices.enabled` must be `false` at the unprofiled/default level and `true` only under `%dev`. A
/// `%test.`-only disable leaves the unprofiled default enabled, which any augmentation running with no runtime profile
/// active would still see as enabled. The pom.xml surefire/failsafe `systemPropertyVariables` carry the matching fix for
/// JUnit's own test-discovery classloader, which does not resolve `application.properties` at all.
class ComposeDevServicesGuardTest {

    private static final Path APPLICATION_PROPERTIES = ModuleFiles.at("src/main/resources/application.properties");

    private static final Path POM = ModuleFiles.at("pom.xml");

    private static final String ENABLED_KEY = "quarkus.compose.devservices.enabled";

    /// XPath for the top-level (non-profile) `<build><plugins>` entry of the named test plugin, scoped so that a
    /// same-named plugin under `<profiles>` or `<pluginManagement>` is never matched by mistake.
    private static final String SUREFIRE_SYSTEM_PROPERTY_XPATH = "/project/build/plugins/"
            + "plugin[artifactId='maven-surefire-plugin']/configuration/systemPropertyVariables/" + ENABLED_KEY;

    private static final String FAILSAFE_SYSTEM_PROPERTY_XPATH = "/project/build/plugins/"
            + "plugin[artifactId='maven-failsafe-plugin']/configuration/systemPropertyVariables/" + ENABLED_KEY;

    @Test
    @DisplayName("compose devservices is disabled at the unprofiled default level")
    void unprofiledDefault_disablesCompose() {
        Properties properties = readProperties();

        assertThat(properties.getProperty(ENABLED_KEY))
                .as("The unprofiled default for " + ENABLED_KEY + " must be \"false\" so that any augmentation "
                        + "running with no runtime profile active — including ArchUnit/Jupiter's test-discovery "
                        + "step — never starts the fixed-port Mailpit Compose container. A %test.-only disable "
                        + "leaves this key unset (defaulting to enabled) outside the %test profile, which is "
                        + "exactly the bug this guard prevents from reappearing.")
                .isEqualTo("false");
    }

    @Test
    @DisplayName("compose devservices is re-enabled only under %dev")
    void devProfile_enablesCompose() {
        Properties properties = readProperties();

        assertThat(properties.getProperty("%dev." + ENABLED_KEY))
                .as("quarkus:dev needs Mailpit to receive the applicant invitation and access-code mails; the %dev profile must "
                        + "re-enable Compose Dev Services on top of the unprofiled default's \"false\".")
                .isEqualTo("true");
    }

    @Test
    @DisplayName("pom.xml disables compose devservices for the surefire test-discovery JVM")
    void pom_surefireDisablesComposeDevServices() {
        assertThat(pomSystemPropertyValue(SUREFIRE_SYSTEM_PROPERTY_XPATH))
                .as(pomGuardRationale("maven-surefire-plugin", "Surefire",
                        "the properties-level default guarded above"))
                .isEqualTo("false");
    }

    @Test
    @DisplayName("pom.xml disables compose devservices for the failsafe integration-test JVM")
    void pom_failsafeDisablesComposeDevServices() {
        assertThat(pomSystemPropertyValue(FAILSAFE_SYSTEM_PROPERTY_XPATH))
                .as(pomGuardRationale("maven-failsafe-plugin", "Failsafe", "the surefire copy above"))
                .isEqualTo("false");
    }

    /// Returns the element's text content, or `<absent>` when the XPath matched no node at all — distinct from any real
    /// value, and printed straight into the assertion failure rather than an NPE.
    private static String pomSystemPropertyValue(String xpathExpression) {
        Node node = evaluateXPath(xpathExpression, pomDocument());
        return node == null ? "<absent>" : node.getTextContent();
    }

    /// Both pom guards assert the same thing about a forked test JVM, so the explanation lives here once; each caller
    /// supplies only the plugin it is about and the weaker guard that does not cover it.
    private static String pomGuardRationale(String pluginArtifactId, String plugin, String insufficientAlternative) {
        return "The " + pluginArtifactId + "'s systemPropertyVariables in asr-service/pom.xml must set " + ENABLED_KEY
                + " to \"false\". " + plugin + " forks its own JVM and reads its own system properties, so "
                + insufficientAlternative + " is not a substitute here: the build-time Compose Dev Services "
                + "@ConfigMapping does not see application.properties in JUnit's test-discovery classloader, which "
                + "would otherwise race every other container for the fixed host ports 1025/8025.";
    }

    /// Returns `null` when the expression matches nothing; `XPathConstants.NODE` is chosen here, so the cast it implies
    /// belongs here too rather than at every call site.
    private static Node evaluateXPath(String expression, Document document) {
        XPath xPath = XPathFactory.newInstance().newXPath();
        try {
            return (Node) xPath.evaluate(expression, document, XPathConstants.NODE);
        } catch (XPathExpressionException e) {
            throw new IllegalStateException("Invalid XPath expression: " + expression, e);
        }
    }

    /// Parses `pom.xml` with namespace-awareness turned off, so its default `xmlns="http://maven.apache.org/POM/4.0.0"`
    /// does not force every XPath step above to carry a namespace prefix binding just to match plain element names.
    private static Document pomDocument() {
        DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
        factory.setNamespaceAware(false);
        try {
            // This parses the module's own pom, so there is no untrusted input here today. The feature is set anyway
            // because this method is the pattern the next XML-reading test will copy, possibly for a file we do not own.
            factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
            DocumentBuilder builder = factory.newDocumentBuilder();
            return builder.parse(POM.toFile());
        } catch (ParserConfigurationException | SAXException | IOException e) {
            throw new IllegalStateException("Could not parse " + POM.toAbsolutePath() + " as XML", e);
        }
    }

    private static Properties readProperties() {
        Properties properties = new Properties();
        try (var in = Files.newInputStream(APPLICATION_PROPERTIES)) {
            properties.load(in);
        } catch (IOException e) {
            throw new UncheckedIOException("Could not read " + APPLICATION_PROPERTIES.toAbsolutePath()
                    + " — the Compose Dev Services guard reads it from the module directory, "
                    + "which ModuleFiles resolves independently of the working directory.", e);
        }
        return properties;
    }
}
