package org.bdinetwork.archunit;

import java.io.PrintStream;

import com.tngtech.archunit.base.DescribedPredicate;
import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaMethodCall;
import com.tngtech.archunit.core.domain.JavaModifier;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.lang.ArchRule;

import static com.tngtech.archunit.base.DescribedPredicate.not;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;

import io.quarkus.arc.profile.IfBuildProfile;

/// Production-code hygiene and OWASP ASVS 5.0 rules every Quarkus module enforces, pulled into a module's ArchUnit test
/// with `ArchTests.in(SecurityHygieneRules.class)`.
///
/// The `asr-service` copy is the source; `asr-participant-portal` carries a byte-identical copy, held so by its
/// `SharedArchRulesSourceTest`, because the modules build standalone and share no test artifact. Edit this copy and copy
/// it over.
public final class SecurityHygieneRules {

    @ArchTest
    public static final ArchRule production_code_should_not_call_println = noClasses().should()
            .callMethodWhere(callTo(PrintStream.class, "println"))
            .because("production code logs through the logging framework, which carries level, context and redaction");

    @ArchTest
    public static final ArchRule production_code_should_not_call_print_stack_trace = noClasses().should()
            .callMethod(Throwable.class, "printStackTrace")
            .because("production code logs through the logging framework, which carries level, context and redaction");

    @ArchTest
    public static final ArchRule production_code_should_not_execute_os_commands = noClasses().should()
            .dependOnClassesThat().haveNameMatching("java\\.lang\\.(ProcessBuilder|Process|ProcessHandle.*)")
            .orShould().callMethodWhere(callTo(Runtime.class, "exec"))
            .because("an OS command built from input is an injection sink (ASVS 1.2.5)");

    @ArchTest
    public static final ArchRule production_code_should_not_use_script_engines = noClasses().should()
            .dependOnClassesThat().resideInAPackage("javax.script..")
            .because("dynamic code evaluation is an injection sink (ASVS 1.3.2)");

    @ArchTest
    public static final ArchRule production_code_should_not_use_jndi = noClasses().should()
            .dependOnClassesThat().resideInAPackage("javax.naming..")
            .because("a JNDI lookup built from input is an injection sink (ASVS 1.3.8)");

    @ArchTest
    public static final ArchRule production_code_should_not_use_java_native_deserialization = noClasses().should()
            .dependOnClassesThat().haveFullyQualifiedName("java.io.ObjectInputStream")
            .orShould().dependOnClassesThat().haveFullyQualifiedName("java.beans.XMLDecoder")
            .because("deserializing untrusted Java objects executes attacker-chosen code (ASVS 1.5.2)");

    @ArchTest
    public static final ArchRule production_code_should_not_use_insecure_randomness = noClasses().should()
            .dependOnClassesThat().haveFullyQualifiedName("java.util.Random")
            .because("a non-guessable value needs a CSPRNG such as java.security.SecureRandom (ASVS 11.5.1)");

    @ArchTest
    public static final ArchRule production_code_should_not_terminate_jvm = noClasses().should()
            .callMethodWhere(callTo(System.class, "exit").or(callTo(Runtime.class, "exit"))
                    .or(callTo(Runtime.class, "halt"))
                    .and(not(fromPrivateMethodOfDevProfileOnlyBean())))
            .because("the runtime owns the process lifecycle; a code path that stops the JVM takes the service down."
                    + " Only a private method of a dev-profile-only bean may end dev mode: the class still ships,"
                    + " so a wider method would let production code reach the exit");

    private SecurityHygieneRules() {
    }

    private static DescribedPredicate<JavaMethodCall> fromPrivateMethodOfDevProfileOnlyBean() {
        return DescribedPredicate.describe("made from a private method of a dev-profile-only bean",
                call -> call.getOrigin().getModifiers().contains(JavaModifier.PRIVATE)
                        && isDevProfileOnlyBean(call.getOriginOwner()));
    }

    private static boolean isDevProfileOnlyBean(JavaClass type) {
        return type.tryGetAnnotationOfType(IfBuildProfile.class)
                .map(profile -> "dev".equals(profile.value()))
                .orElse(false);
    }

    private static DescribedPredicate<JavaMethodCall> callTo(Class<?> owner, String methodName) {
        return DescribedPredicate.describe("call " + owner.getSimpleName() + "." + methodName,
                call -> call.getTargetOwner().isEquivalentTo(owner) && call.getName().equals(methodName));
    }
}
