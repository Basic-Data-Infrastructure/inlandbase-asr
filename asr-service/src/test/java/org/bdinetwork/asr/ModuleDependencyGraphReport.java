package org.bdinetwork.asr;

import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeSet;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;

import com.tngtech.archunit.core.domain.Dependency;
import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;

/// Prints the cross-module dependency graphs that [ModuleBoundaryTest] judges, with the individual class references
/// behind every module edge and every simple cycle in each graph. It answers "which classes would have to stop naming
/// each other for this cycle to go away", which is the question a cycle-cutting option has to be judged on.
///
/// It exists for COMP-773 and its subtasks: each of those moves a type out of the `model` / `repository` parking
/// packages into an owning module, and every such move can create data-graph cycles that were previously invisible
/// because the parking packages belong to no module. Running this before and after a candidate move turns "does this
/// option help" into a number.
///
/// ## Running it
///
/// It is a report, never an assertion — it passes whatever it finds, and the normal suite never collects it: its name
/// does not match Surefire's test patterns, and the method is gated on a system property. Run it deliberately:
///
/// ```
/// mvn -f asr-service/pom.xml test -Dtest=ModuleDependencyGraphReport -DfailIfNoTests=false \
///     -DmoduleGraphReport=true -Dsurefire.useFile=false
/// ```
///
/// Without `-Dsurefire.useFile=false` the output lands in
/// `asr-service/target/surefire-reports/org.bdinetwork.asr.ModuleDependencyGraphReport.txt` instead of the console.
///
/// ## Reading the output
///
/// Each graph is printed as its module edges, then the class references behind each edge, then its simple cycles. An
/// edge `A -> B` survives until **every** class reference under it is gone, which is the trap this report exists to
/// expose: dropping one association often leaves the module edge — and therefore the cycle — standing.
///
/// ## Baseline, measured 2026-09-10
///
/// The **data graph carries one cycle**, `evidence <-> onboarding`, routed through the parking packages. Publishing
/// `Participant` and `LegalEntityIdentifier` into `participant.entity` takes it to **five**: `evidence`, `onboarding`
/// and `participant` become a fully connected triangle. The **behavior graph is acyclic**, which is why
/// [ModuleBoundaryTest] enforces it and defers the data graph. A reader finding other numbers is looking at a graph that
/// has moved since.
///
/// @implNote The module list and the two zone predicates are read off [ModuleBoundaryTest] by reflection rather than
///           copied, so this report can never drift from the rule it explains.
class ModuleDependencyGraphReport {

    /// Whether an edge is counted for its target's published-entity zone (the data graph) or its behavior seam.
    private enum Zone {
        DATA("data"), BEHAVIOR("behavior");

        private final String label;

        Zone(String label) {
            this.label = label;
        }
    }

    @Test
    @EnabledIfSystemProperty(named = "moduleGraphReport", matches = "true", disabledReason = "Diagnostic report; run it with -DmoduleGraphReport=true")
    void printModuleDependencyGraphs() {
        // assertDoesNotThrow, not a plain call: TestConventionTest#tests_should_not_be_empty requires every @Test
        // method to make an assertion-starting call. This report has nothing to assert — it prints, it does not
        // judge — so the assertion is that generating it doesn't blow up, which is still a real regression signal.
        assertDoesNotThrow(ModuleDependencyGraphReport::report);
    }

    /// Entry point for running the report straight from a built test classpath, without Maven.
    public static void main(String[] args) throws ReflectiveOperationException {
        report();
    }

    private static void report() throws ReflectiveOperationException {
        var zones = new BoundaryZones();
        JavaClasses production = new ClassFileImporter().withImportOption(ImportOption.Predefined.DO_NOT_INCLUDE_TESTS)
                .importPackages("org.bdinetwork", "nl.ctn");

        System.out.println();
        System.out.println("=== Module dependency graphs (production classes only) ===");
        System.out.println("Baseline measured 2026-09-10: data graph 1 cycle (evidence <-> onboarding),"
                + " behavior graph acyclic.");
        System.out.println("Modules judged: " + String.join(", ", zones.modules()));

        for (Zone zone : Zone.values()) {
            print(zone, buildGraph(production, zones, zone));
        }
    }

    /// The class references behind each module edge, keyed by the edge as `from -> to`.
    private static Map<String, Set<String>> buildGraph(JavaClasses classes, BoundaryZones zones, Zone zone)
            throws ReflectiveOperationException {
        Map<String, Set<String>> references = new LinkedHashMap<>();
        for (JavaClass origin : classes) {
            String from = zones.moduleOwning(origin.getPackageName());
            if (from.isEmpty()) {
                continue;
            }
            for (Dependency dependency : origin.getDirectDependenciesFromSelf()) {
                String targetPackage = dependency.getTargetClass().getPackageName();
                String to = zones.moduleOwning(targetPackage);
                if (to.isEmpty() || to.equals(from) || !zones.inZone(zone, targetPackage, to)) {
                    continue;
                }
                references.computeIfAbsent(from + " -> " + to, key -> new TreeSet<>())
                        .add(origin.getName() + " -> " + dependency.getTargetClass().getName());
            }
        }
        return references;
    }

    private static void print(Zone zone, Map<String, Set<String>> references) {
        System.out.println();
        System.out.println("--- " + zone.label + " graph: " + references.size() + " module edges, "
                + references.values().stream().mapToInt(Set::size).sum() + " class references ---");
        for (String edge : new TreeSet<>(references.keySet())) {
            Set<String> behind = Objects.requireNonNull(references.get(edge), "iterating this map's own keys");
            System.out.println("  " + shorten(edge) + "  (" + behind.size() + ")");
            for (String reference : behind) {
                System.out.println("      " + reference);
            }
        }

        List<List<String>> cycles = simpleCycles(adjacency(references.keySet()));
        System.out.println("  " + zone.label + " cycles: " + cycles.size());
        for (List<String> cycle : cycles) {
            System.out.println("      " + shorten(String.join(" -> ", cycle)));
        }
    }

    private static Map<String, Set<String>> adjacency(Set<String> edges) {
        Map<String, Set<String>> adjacency = new LinkedHashMap<>();
        for (String edge : edges) {
            String[] ends = edge.split(" -> ");
            adjacency.computeIfAbsent(ends[0], key -> new TreeSet<>()).add(ends[1]);
            adjacency.computeIfAbsent(ends[1], key -> new TreeSet<>());
        }
        return adjacency;
    }

    /// Every simple cycle, each reported once and closing on itself, e.g. `[a, b, a]`.
    ///
    /// @implNote Each cycle is enumerated only from its lexicographically smallest node, which is what keeps the same
    ///           cycle from being reported once per node on it.
    private static List<List<String>> simpleCycles(Map<String, Set<String>> adjacency) {
        List<List<String>> cycles = new ArrayList<>();
        for (String start : new TreeSet<>(adjacency.keySet())) {
            walk(adjacency, start, start, new ArrayList<>(List.of(start)), new LinkedHashSet<>(Set.of(start)), cycles);
        }
        return cycles;
    }

    private static void walk(
            Map<String, Set<String>> adjacency,
            String start,
            String node,
            List<String> path,
            Set<String> onPath,
            List<List<String>> cycles) {
        for (String next : adjacency.getOrDefault(node, Set.of())) {
            if (next.equals(start)) {
                List<String> cycle = new ArrayList<>(path);
                cycle.add(start);
                cycles.add(cycle);
            } else if (!onPath.contains(next) && next.compareTo(start) > 0) {
                path.add(next);
                onPath.add(next);
                walk(adjacency, start, next, path, onPath, cycles);
                path.removeLast();
                onPath.remove(next);
            }
        }
    }

    /// Drops the shared package prefix so a module reads as `onboarding` rather than `org.bdinetwork.asr.onboarding` —
    /// module names only, never class names.
    private static String shorten(String modules) {
        return modules.replace("org.bdinetwork.asr.", "").replace("org.bdinetwork.marketplace.asr.", "");
    }

    /// [ModuleBoundaryTest]'s own module list and zone predicates, read by reflection so the numbers reported here are
    /// the numbers that rule sees.
    private static final class BoundaryZones {

        private final String[] modules;
        private final Method owningModule;
        private final Method inEntityZone;
        private final Method inBehaviorZone;

        private BoundaryZones() throws ReflectiveOperationException {
            var rule = ModuleBoundaryTest.class;
            var modulesField = rule.getDeclaredField("MODULES");
            modulesField.setAccessible(true);
            modules = (String[]) Objects.requireNonNull(modulesField.get(null), "MODULES is a constant array");
            owningModule = accessible(rule, "owningModule", String.class, String[].class);
            inEntityZone = accessible(rule, "inEntityZone", String.class, String.class);
            inBehaviorZone = accessible(rule, "inBehaviorZone", String.class, String.class);
        }

        private static Method accessible(Class<?> owner, String name, Class<?>... parameters)
                throws NoSuchMethodException {
            var method = owner.getDeclaredMethod(name, parameters);
            method.setAccessible(true);
            return method;
        }

        private String[] modules() {
            return modules.clone();
        }

        /// The judged module owning `packageName`, or the empty string when no judged module does.
        private String moduleOwning(String packageName) throws ReflectiveOperationException {
            Object owner = owningModule.invoke(null, packageName, modules);
            return owner == null ? "" : owner.toString();
        }

        private boolean inZone(Zone zone, String packageName, String module) throws ReflectiveOperationException {
            Method predicate = zone == Zone.DATA ? inEntityZone : inBehaviorZone;
            return Boolean.TRUE.equals(predicate.invoke(null, packageName, module));
        }
    }
}
