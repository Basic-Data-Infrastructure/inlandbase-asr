package org.bdinetwork.archunit;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.arc.profile.IfBuildProfile;

/// Pins the reach of [SecurityHygieneRules#production_code_should_not_terminate_jvm]: only a private method of a bean
/// that exists only in the dev build profile may stop the JVM. The class still ships, so any wider method would let
/// production code reach the exit.
class SecurityHygieneRulesTest {

    @Test
    @DisplayName("a private method of a dev-profile-only bean may stop the JVM")
    void terminateJvmRule_exemptsPrivateMethodOfDevProfileOnlyBean() {
        assertThat(violatesTerminateJvmRule(DevOnlyPrivateExit.class)).isFalse();
    }

    @Test
    @DisplayName("a public method of a dev-profile-only bean may not stop the JVM")
    void terminateJvmRule_flagsPublicMethodOfDevProfileOnlyBean() {
        assertThat(violatesTerminateJvmRule(DevOnlyPublicExit.class)).isTrue();
    }

    @Test
    @DisplayName("a bean of any other build profile may not stop the JVM")
    void terminateJvmRule_flagsOtherProfileBean() {
        assertThat(violatesTerminateJvmRule(ProdOnlyPrivateExit.class)).isTrue();
    }

    @Test
    @DisplayName("a class with no build profile may not stop the JVM")
    void terminateJvmRule_flagsUnprofiledClass() {
        assertThat(violatesTerminateJvmRule(UnprofiledPrivateExit.class)).isTrue();
    }

    private static boolean violatesTerminateJvmRule(Class<?> type) {
        JavaClasses classes = new ClassFileImporter().importClasses(type);
        return SecurityHygieneRules.production_code_should_not_terminate_jvm.evaluate(classes).hasViolation();
    }

    @IfBuildProfile("dev")
    static final class DevOnlyPrivateExit {
        void stopLater() {
            stop();
        }

        private void stop() {
            System.exit(1);
        }
    }

    @IfBuildProfile("dev")
    static final class DevOnlyPublicExit {
        public static void stop() {
            System.exit(1);
        }
    }

    @IfBuildProfile("prod")
    static final class ProdOnlyPrivateExit {
        void stopLater() {
            stop();
        }

        private void stop() {
            System.exit(1);
        }
    }

    static final class UnprofiledPrivateExit {
        void stopLater() {
            stop();
        }

        private void stop() {
            System.exit(1);
        }
    }
}
