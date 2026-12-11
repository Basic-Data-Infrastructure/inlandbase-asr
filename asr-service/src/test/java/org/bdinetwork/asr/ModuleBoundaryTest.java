package org.bdinetwork.asr;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeSet;

import org.bdinetwork.asr.fixture.consumer.SeamBreaker;
import org.bdinetwork.asr.fixture.modalpha.AlphaRoot;
import org.bdinetwork.asr.fixture.modbeta.BetaRoot;
import org.bdinetwork.asr.fixture.samplemod.internal.HiddenType;
import org.bdinetwork.asr.testsupport.NotCoreTestFixtures;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

import com.tngtech.archunit.core.domain.Dependency;
import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.junit.AnalyzeClasses;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.lang.ArchRule;

import static com.tngtech.archunit.base.DescribedPredicate.not;
import static com.tngtech.archunit.core.domain.JavaClass.Predicates.resideInAPackage;
import static com.tngtech.archunit.core.domain.JavaClass.Predicates.resideInAnyPackage;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/// Enforces the module seam pattern (ADR-00022): from outside a module, only the module's **seam** is reachable. The
/// seam is the module root package (types directly in `M`, no sub-packages) plus the whitelisted seam sub-packages
/// `dto`, `exceptions` and `entity`. Everything else — `M.internal..` and the `M.rest..` HTTP boundary — is off-limits;
/// a resource is an inbound adapter, never module API.
///
/// Only the modules listed in [#MODULES] are enforced. Extend the list as each module migrates to the seam pattern.
/// Boundary rules apply to production code only ([ImportOption.DoNotIncludeTests]); a module's own tests may touch its
/// internals. The analyzed scope spans all production roots (`org.bdinetwork` plus the `nl.ctn` tenant code), matching
/// [ArchitectureTest]: marketplace and tenant code are exactly the outside-module consumers the seam exists to
/// constrain, so a narrower scope would silently exempt them.
///
/// ## Two-graph cycle freedom (ADR-00022 Amendment 1)
///
/// Cross-module dependencies split by target zone into two graphs, each judged for cycles **independently** so that a
/// module may be upstream in one and downstream in the other without that counting as a cycle:
///
/// - the **data graph** counts only dependencies that target a module's published-entity zone (`M.entity..`);
/// - the **behavior graph** counts only dependencies that target a module's behavior seam (root types plus `M.dto..` and
///   `M.exceptions..`).
///
/// Stratifying the graphs is what would legalise a module pair that is upstream of each other in the two zones — reading
/// a sibling's entities (data) while driving it through its behavior seam (behavior), edges that point in opposite
/// directions but live in different graphs, so a single combined slice would raise a false positive that the split
/// avoids. No enforced module pair currently exercises that shape (COMP-1047 dissolved the one that used to, between
/// `onboarding` and the module now named `attribute`), but the split stays in place for the next one that will. Non-seam
/// cross-module dependencies never enter either graph; [#onlySeamReachableAcrossModules] rejects them outright.
///
/// **Enforcement status.** **Both graphs are enforced, unconditionally for behavior and with a one-entry allow-list for
/// data** ([#behaviorGraphIsCycleFree], [#dataGraphIsCycleFree]). The data graph now carries a live cycle:
/// `participant.entity.Participant` moved into its owning module, and `onboarding.entity.OnboardingRequest` holds a
/// direct association to it, so [#ALLOWED_DATA_CYCLES]'s one pre-authorized pair, `participant <-> onboarding`, is a
/// live suppression rather than a pre-authorization ahead of the moves that would make it one.
/// `ParticipantAdmission.admit(OnboardingRequest, Actor)` (ADR-00031 §2) carries the `participant -> onboarding` edge,
/// and `OnboardingRequest.participant` / `OnboardingTransitionsImpl` carry the return leg. TDR-CORE-0053 accepts this
/// residual pair rather than cutting it, and names two candidate ways out, both declined for now rather than taken:
/// **Option 3**, retyping `admit` to take a participant-owned command or read model instead of `OnboardingRequest`,
/// would cut the `participant -> onboarding` edge, but is declined because the "onboarding is optional" use case that
/// would justify it is a direction of travel, not a commitment; and dropping `OnboardingRequest.participant` would cut
/// the `onboarding -> participant` return leg, but is declined because onboarding must still record what a request
/// became, so the edge would only survive relocated onto an unpublished class rather than disappear. Both stay on the
/// shelf pending that domain decision (TDR-CORE-0053 "Neutral" consequence and Option 3). An allow-list entry naming a
/// pair the graph does not actually cycle through is a stale exemption, not a harmless one —
/// [#staleAllowListEntryIsReported] pins the detection logic against a hand-built graph, deliberately not against this
/// class's own live graph, so the check's correctness never depends on which production cycles happen to exist in a
/// given week.
///
/// **Limitation: bytecode-only, JPQL-invisible.** Every rule in this class judges compiled dependencies — field types,
/// method signatures, generics, annotations. A module that names another module's entity only inside a JPQL/HQL/native
/// query string leaves no such dependency at all, so none of these rules can see it;
/// [#queryStringsNameNoOtherModulesEntity] exists precisely because this class of coupling is otherwise invisible.
/// TDR-CORE-0053 measured the gap concretely: `EvidenceRepository` used to navigate
/// `legalEntityIdentifier.onboardingRequest.id` four times, and only one of those four was a real, countable dependency
/// edge — the other three were query strings the data graph could not see at all. The graph under-counted that one
/// coupling **3-to-1**. The detection machinery for cycles themselves (as opposed to the query-string guard) is
/// exercised by [#cycleRuleRejectsSingleGraphCycle].
@AnalyzeClasses(packages = { "org.bdinetwork", "nl.ctn" }, importOptions = { ImportOption.DoNotIncludeTests.class,
        NotCoreTestFixtures.class })
class ModuleBoundaryTest {

    /// Module roots to enforce. Extend as modules migrate to the seam pattern (ADR-00022). `participant` is enforced
    /// from birth: the skeleton was created empty so participant-domain code lands module-shaped from the start.
    private static final String[] MODULES = { "org.bdinetwork.asr.audit", "org.bdinetwork.asr.onboarding",
            "org.bdinetwork.asr.backgroundtask",
            "org.bdinetwork.asr.attribute", "org.bdinetwork.asr.participant", "org.bdinetwork.marketplace.asr.email",
            "org.bdinetwork.asr.document", "org.bdinetwork.asr.governance",
            "org.bdinetwork.marketplace.asr.eherkenning",
            "org.bdinetwork.marketplace.asr.document" };

    /// Data-graph module pairs the admission decision accepts rather than cuts (TDR-CORE-0053), keyed by the unordered
    /// pair and carrying the reason it is tolerated. An entry here excuses [#assertAcyclic] only from the direct `a -> b
    /// -> a` round trip between the two named modules, nothing else — a longer cycle that merely passes through one of
    /// that pair's edges is still rejected — so it must never grow beyond a deliberate, documented exemption. A pair
    /// with no reason is not added; see [#staleAllowListEntryIsReported] for what happens to one.
    private static final Map<Set<String>, String> ALLOWED_DATA_CYCLES = Map.of(
            Set.of("org.bdinetwork.asr.participant", "org.bdinetwork.asr.onboarding"),
            "ADR-00031 §2 (ParticipantAdmission.admit(OnboardingRequest, Actor) -> Participant) and TDR-CORE-0053, which "
                    + "accepts this residual participant <-> onboarding pair rather than cutting it (Option 3 stays "
                    + "on the shelf).");

    /// Seam sub-packages, relative to a module root. The root package itself is always seam. `entity` is the published
    /// persistence zone (ADR-00022 Amendment 1): a whitelisted seam sub-package other modules may hold associations to.
    private static final String[] SEAM_SUBPACKAGES = { "dto", "exceptions", "entity" };

    /// Behavior-seam sub-packages: the subset of the seam that carries **behavior** rather than data. Used to build the
    /// behavior dependency graph; `entity` is intentionally excluded (it feeds the data graph instead).
    private static final String[] BEHAVIOR_SUBPACKAGES = { "dto", "exceptions" };

    /// From outside a module, only its seam is reachable: root types (package `M`, no trailing `..`) plus `M.dto..`,
    /// `M.exceptions..` and `M.entity..`. Everything else in `M` (its `internal..` and `rest..`) is module-private.
    @ArchTest
    static void onlySeamReachableAcrossModules(JavaClasses classes) {
        for (String module : MODULES) {
            seamRule(module).check(classes);
        }
    }

    /// The behavior graph — cross-module dependencies that target module roots, `M.dto..` and `M.exceptions..` — must
    /// be free of cycles.
    @ArchTest
    static void behaviorGraphIsCycleFree(JavaClasses classes) {
        assertAcyclic(buildModuleGraph(classes, MODULES, false), "behavior", Map.of());
    }

    /// The data graph — cross-module dependencies that target a module's published-entity zone (`M.entity..`) — must be
    /// free of cycles, except for the pairs named in [#ALLOWED_DATA_CYCLES] (see the class javadoc "Enforcement
    /// status"). Otherwise guards the data graph exactly as [#behaviorGraphIsCycleFree] guards the behavior graph.
    @ArchTest
    static void dataGraphIsCycleFree(JavaClasses classes) {
        assertAcyclic(buildModuleGraph(classes, MODULES, true), "data", ALLOWED_DATA_CYCLES);
    }

    private static ArchRule seamRule(String module) {
        // Seam allow-set for this module: the root package only (no ".."), plus each seam sub-package tree.
        String[] seam = new String[SEAM_SUBPACKAGES.length + 1];
        seam[0] = module; // root package ONLY — no trailing ".." so sub-packages are excluded
        for (int i = 0; i < SEAM_SUBPACKAGES.length; i++) {
            seam[i + 1] = module + "." + SEAM_SUBPACKAGES[i] + "..";
        }

        // dependOnClassesThat, not accessClassesThat: a dependency check also catches type references — fields, method
        // signatures, generics, annotations — where an access check only sees calls and field accesses. A module
        // aggregate leaking through a signature is as much a boundary breach as a call into it.
        return noClasses().that().resideOutsideOfPackage(module + "..").should()
                .dependOnClassesThat(resideInAPackage(module + "..").and(not(resideInAnyPackage(seam)))).as("Only "
                        + module + " (root) + " + String.join(", ", SEAM_SUBPACKAGES) + " form the seam of " + module);
    }

    /// Builds a directed graph over [#MODULES]. A node is a module; an edge `A -> B` means some class in module `A`
    /// depends on a class in module `B`'s counted zone. When {@code dataGraph} is true only dependencies targeting
    /// `B.entity..` are counted; otherwise only dependencies targeting `B`'s behavior seam (root + `dto` + `exceptions`)
    /// are counted. Dependencies to non-seam zones are ignored here — [#onlySeamReachableAcrossModules] forbids them.
    private static Map<String, Set<String>> buildModuleGraph(JavaClasses classes, String[] modules, boolean dataGraph) {
        Map<String, Set<String>> graph = new LinkedHashMap<>();
        for (String module : modules) {
            graph.put(module, new LinkedHashSet<>());
        }
        for (JavaClass origin : classes) {
            String from = owningModule(origin.getPackageName(), modules);
            if (from == null) {
                continue;
            }
            for (Dependency dependency : origin.getDirectDependenciesFromSelf()) {
                String targetPackage = dependency.getTargetClass().getPackageName();
                String to = owningModule(targetPackage, modules);
                if (to == null || to.equals(from)) {
                    continue;
                }
                if (dataGraph ? inEntityZone(targetPackage, to) : inBehaviorZone(targetPackage, to)) {
                    Objects.requireNonNull(graph.get(from), "graph is pre-populated with every module").add(to);
                }
            }
        }
        return graph;
    }

    /// Returns the module in {@code modules} that owns {@code packageName}, or {@code null} if none does.
    private static @Nullable String owningModule(String packageName, String[] modules) {
        for (String module : modules) {
            if (packageName.equals(module) || packageName.startsWith(module + ".")) {
                return module;
            }
        }
        return null;
    }

    private static boolean inEntityZone(String packageName, String module) {
        String entity = module + ".entity";
        return packageName.equals(entity) || packageName.startsWith(entity + ".");
    }

    private static boolean inBehaviorZone(String packageName, String module) {
        if (packageName.equals(module)) {
            return true; // module root
        }
        for (String sub : BEHAVIOR_SUBPACKAGES) {
            String zone = module + "." + sub;
            if (packageName.equals(zone) || packageName.startsWith(zone + ".")) {
                return true;
            }
        }
        return false;
    }

    /// Fails if {@code graph} has any elementary cycle that is not exactly the two-node cycle `[a, b, a]` of an
    /// allow-listed pair `{a, b}`. Every elementary cycle in the graph is enumerated ([#elementaryCycles]) and checked
    /// on its own shape; an allow-listed pair only ever excuses **that** cycle — the direct `a -> b -> a` round trip
    /// named in {@code allowedCycles} — never a longer cycle that merely routes through one of its edges, because that
    /// longer cycle is itself enumerated and checked independently rather than becoming unreachable once the pair's
    /// edges are excused. [#staleAllowListEntryIsReported] separately guards against an allow-list entry that names a
    /// pair the graph never actually cycles through.
    private static void assertAcyclic(
            Map<String, Set<String>> graph,
            String label,
            Map<Set<String>, String> allowedCycles) {
        for (List<String> cycle : elementaryCycles(graph)) {
            if (exactAllowedTwoNodeCycle(cycle, allowedCycles.keySet()) == null) {
                throw new AssertionError(
                        "The " + label + " dependency graph has a cross-module cycle: " + String.join(" -> ", cycle));
            }
        }
    }

    /// Every elementary cycle in {@code graph} (a simple path that returns to its own start node), each returned as a
    /// closing node list `[a, b, ..., a]`. Enumerated, not just the first found: pruning an excused cycle's edges out of
    /// the graph before continuing (the previous approach) made a longer cycle that merely routed through one of those
    /// edges unreachable to the search — an allow-listed pair's excused edges can still be an interior leg of a longer,
    /// unexcused cycle, and that longer cycle has to be found on its own shape rather than disappear along with the
    /// edges it shares. The module graph is a handful of nodes, so a plain per-start-node DFS over all simple paths is
    /// adequate; it may revisit the same cycle under a different rotation (once per node it passes through), which costs
    /// nothing here — [#assertAcyclic] only needs to find one unexcused cycle, and a duplicate is exactly as excused or
    /// as damning as the original.
    private static List<List<String>> elementaryCycles(Map<String, Set<String>> graph) {
        List<List<String>> cycles = new ArrayList<>();
        for (String start : graph.keySet()) {
            Deque<String> path = new ArrayDeque<>();
            path.addLast(start);
            collectCyclesFrom(start, start, graph, path, cycles);
        }
        return cycles;
    }

    /// Depth-first search over simple paths starting and rooted at {@code start}, currently sitting at {@code node}
    /// with {@code path} the path taken so far. Records a cycle into {@code cycles} whenever an edge leads back to
    /// {@code start}; otherwise recurses into any neighbor not already on {@code path}, since revisiting one would make
    /// the path non-simple.
    private static void collectCyclesFrom(
            String start,
            String node,
            Map<String, Set<String>> graph,
            Deque<String> path,
            List<List<String>> cycles) {
        for (String next : graph.getOrDefault(node, Set.of())) {
            if (next.equals(start)) {
                List<String> cycle = new ArrayList<>(path);
                cycle.add(start);
                cycles.add(cycle);
            } else if (!path.contains(next)) {
                path.addLast(next);
                collectCyclesFrom(start, next, graph, path, cycles);
                path.removeLast();
            }
        }
    }

    /// {@code cycle} (as returned by [#elementaryCycles]: a closing node list `[a, b, a]`) is exactly the direct round
    /// trip between the two modules of some pair in {@code allowedPairs} — never merely a cycle that touches one of that
    /// pair's edges among others. Returns that pair, or {@code null} if the cycle is longer than two nodes, or its pair
    /// is not allow-listed.
    private static @Nullable Set<String> exactAllowedTwoNodeCycle(List<String> cycle, Set<Set<String>> allowedPairs) {
        if (cycle.size() != 3) {
            return null; // [a, b, a]: exactly two distinct nodes, closing back on the first
        }
        Set<String> pair = Set.of(cycle.get(0), cycle.get(1));
        return allowedPairs.contains(pair) ? pair : null;
    }

    /// The module pairs in {@code allowedCycles} that the graph does not actually carry a cycle through in both
    /// directions — a stale exemption, naming a pair that either never coupled or has since been decoupled. Exercised
    /// only by [#staleAllowListEntryIsReported] against a hand-built graph, deliberately not against this class's own
    /// live [#ALLOWED_DATA_CYCLES]: now that `Participant` has moved into `participant.entity`, the data graph carries
    /// both edges of `participant <-> onboarding` — `ParticipantAdmission.admit` and `OnboardingRequest.participant` —
    /// so applying this method to the live [#ALLOWED_DATA_CYCLES] correctly reports the entry as live, not stale,
    /// matching TDR-CORE-0053's permanent, forward-looking exemption.
    private static Set<Set<String>> staleAllowListEntries(
            Map<String, Set<String>> graph,
            Map<Set<String>, String> allowedCycles) {
        Set<Set<String>> stale = new LinkedHashSet<>();
        for (Set<String> pair : allowedCycles.keySet()) {
            List<String> nodes = new ArrayList<>(pair);
            if (nodes.size() != 2) {
                continue; // an allow-list entry is a module pair by construction; nothing else is meaningful here
            }
            boolean aToB = graph.getOrDefault(nodes.get(0), Set.of()).contains(nodes.get(1));
            boolean bToA = graph.getOrDefault(nodes.get(1), Set.of()).contains(nodes.get(0));
            if (!(aToB && bToA)) {
                stale.add(pair);
            }
        }
        return stale;
    }

    /// Finds one cycle in {@code graph} via depth-first search, returning it as a node list closing on itself (e.g.
    /// `[a, b, a]`), or {@code null} if the graph is acyclic.
    private static @Nullable List<String> firstCycle(Map<String, Set<String>> graph) {
        Set<String> visited = new LinkedHashSet<>();
        Set<String> onStack = new LinkedHashSet<>();
        Deque<String> path = new ArrayDeque<>();
        for (String node : graph.keySet()) {
            List<String> cycle = dfs(node, graph, visited, onStack, path);
            if (cycle != null) {
                return cycle;
            }
        }
        return null;
    }

    private static @Nullable List<String> dfs(
            String node,
            Map<String, Set<String>> graph,
            Set<String> visited,
            Set<String> onStack,
            Deque<String> path) {
        if (onStack.contains(node)) {
            List<String> cycle = new ArrayList<>();
            boolean collecting = false;
            for (String n : path) {
                if (n.equals(node)) {
                    collecting = true;
                }
                if (collecting) {
                    cycle.add(n);
                }
            }
            cycle.add(node);
            return cycle;
        }
        if (visited.contains(node)) {
            return null;
        }
        visited.add(node);
        onStack.add(node);
        path.addLast(node);
        for (String next : graph.getOrDefault(node, Set.of())) {
            List<String> cycle = dfs(next, graph, visited, onStack, path);
            if (cycle != null) {
                return cycle;
            }
        }
        path.removeLast();
        onStack.remove(node);
        return null;
    }

    // --- Test-scope internal-zone ratchet (COMP-373) ---

    /// The test-side classes allowed to depend on module internals, each a module's fixture seam: `OnboardingFixtures`,
    /// whose interface is "give me an Onboarding Request in state X" and whose implementation is the single sanctioned
    /// internal-persistence toucher, and `AuditFixtures` and `ParticipantFixtures`, which install a failing audit
    /// recorder or admission so that no test needs a profile of its own for it, and `BackgroundTaskFixtures`, which
    /// stages task rows of any age and reads back what is stored. Extend only for such a fixture module, never for a
    /// test class.
    private static final Set<String> SANCTIONED_FIXTURES = Set.of(
            "org.bdinetwork.asr.onboarding.OnboardingFixtures",
            "org.bdinetwork.asr.audit.AuditFixtures",
            "org.bdinetwork.asr.participant.ParticipantFixtures",
            "org.bdinetwork.asr.backgroundtask.BackgroundTaskFixtures",
            "org.bdinetwork.asr.onboarding.EHerkenningCleanupContributor");

    /// Not-yet-migrated test classes that still fixture through module internals — frozen, not endorsed. The list only
    /// ever shrinks: a NEW offender fails the rule, and an entry that stopped offending fails too until removed here.
    /// Migrate by seeding through [org.bdinetwork.asr.onboarding.OnboardingFixtures] (or a sibling fixture module) and
    /// delete the entry.
    private static final Set<String> FROZEN_TEST_OFFENDERS = Set.of( // frozen 2026-08-01, 50 classes
            "nl.ctn.asr.onboarding.BulkImportResourceTest", //
            "nl.ctn.asr.onboarding.BulkImportServiceTest", //
            "nl.ctn.asr.onboarding.CtnBeOnboardingProviderTest", //
            "nl.ctn.asr.onboarding.CtnDeOnboardingProviderTest", //
            "nl.ctn.asr.onboarding.CtnNlOnboardingProviderTest", //
            "nl.ctn.asr.onboarding.EuidEnrichmentRunIT", //
            "nl.ctn.asr.onboarding.VatEnrichmentRunIT", //
            "org.bdinetwork.asr.document.DocumentExpiryPolicyTest", //
            "org.bdinetwork.asr.onboarding.AttributeLifecycleIT", //
            "org.bdinetwork.asr.onboarding.DevSeedAbsenceTest", //
            "org.bdinetwork.asr.onboarding.DevSeedAppliedTest", //
            "org.bdinetwork.asr.onboarding.EHerkenningTokenKeyRoundTripTest", //
            "org.bdinetwork.asr.onboarding.EHerkenningTokenStepUpTest", //
            "org.bdinetwork.asr.onboarding.EvidenceDetailsAndDownloadIT", //
            "org.bdinetwork.asr.onboarding.EvidenceEndToEndIT", //
            "org.bdinetwork.asr.onboarding.EvidenceIT", //
            "org.bdinetwork.asr.onboarding.GleifEnrichmentRunIT", //
            "org.bdinetwork.asr.onboarding.KboEnrichmentRunIT", //
            "org.bdinetwork.asr.onboarding.KvkEnrichmentRunIT", //
            "org.bdinetwork.asr.onboarding.MultiEnricherRunIT", //
            "org.bdinetwork.asr.onboarding.OnboardingApproveOverrideTest", //
            "org.bdinetwork.asr.onboarding.OnboardingAuditingIT", //
            "org.bdinetwork.asr.onboarding.OnboardingEditShellTest", //
            "org.bdinetwork.asr.onboarding.OnboardingEnrichmentTriggerTest", //
            "org.bdinetwork.asr.onboarding.OnboardingEvaluationEndpointTest", //
            "org.bdinetwork.asr.onboarding.OnboardingManualEnrichmentResourceTest", //
            "org.bdinetwork.asr.onboarding.OnboardingRequestResourceTest", //
            "org.bdinetwork.asr.onboarding.OnboardingSeamOperationsTest", //
            "org.bdinetwork.asr.onboarding.OnboardingStepUpResourceTest", //
            "org.bdinetwork.asr.onboarding.OnboardingSubmitRefusalIT", //
            "org.bdinetwork.asr.onboarding.OnboardingTransitionsEnrichmentTest", //
            "org.bdinetwork.asr.onboarding.TermsAndConditionsEvidenceIT", //
            "org.bdinetwork.asr.onboarding.VatValidityEnrichmentRunIT", //
            "org.bdinetwork.asr.onboarding.keycloak.BffLinkStepUpBrowserE2EIT", //
            "org.bdinetwork.asr.onboarding.keycloak.EHerkenningStepUpBrokerIT", //
            "org.bdinetwork.asr.onboarding.keycloak.KeycloakApplicantAccountProvisionerIT", //
            "org.bdinetwork.marketplace.asr.document.rest.DocumentEvidenceResourceTest", //
            "org.bdinetwork.marketplace.asr.eherkenning.rest.EHerkenningResourceTest");

    /// Test classes fixture through a module's seam, not its `internal..` zone (COMP-373): every test-side dependency
    /// into `M.internal..` couples the test to persistence shape, so a reshape breaks them all at once. Allowed are
    /// white-box tests residing in that internal zone themselves, the [#SANCTIONED_FIXTURES], and — frozen, shrinking —
    /// the [#FROZEN_TEST_OFFENDERS]. Complements [#onlySeamReachableAcrossModules], whose production scope
    /// ([ImportOption.DoNotIncludeTests]) never sees test classes.
    @Test
    void testClassesFixtureThroughTheSeamNotTheInternals() {
        JavaClasses tests = new ClassFileImporter().withImportOption(ImportOption.Predefined.ONLY_INCLUDE_TESTS)
                .importPackages("org.bdinetwork", "nl.ctn");

        Set<String> offenders = internalZoneOffenders(tests, MODULES, SANCTIONED_FIXTURES);

        Set<String> fresh = new TreeSet<>(offenders);
        fresh.removeAll(FROZEN_TEST_OFFENDERS);
        assertThat(fresh).as(
                "New test classes must fixture through the module seam (e.g. OnboardingFixtures), not `M.internal..`"
                        + " — the freeze list only shrinks (COMP-373)")
                .isEmpty();

        Set<String> stale = new TreeSet<>(FROZEN_TEST_OFFENDERS);
        stale.removeAll(offenders);
        assertThat(stale)
                .as("These froze as internal-zone offenders but no longer offend — delete them from"
                        + " FROZEN_TEST_OFFENDERS so the ratchet keeps shrinking (COMP-373)")
                .isEmpty();
    }

    /// Collects the top-level names of classes in {@code classes} that depend on some module's `internal..` zone
    /// without residing in that zone themselves, minus the {@code sanctioned} fixture modules.
    private static Set<String> internalZoneOffenders(JavaClasses classes, String[] modules, Set<String> sanctioned) {
        Set<String> offenders = new TreeSet<>();
        for (JavaClass candidate : classes) {
            for (Dependency dependency : candidate.getDirectDependenciesFromSelf()) {
                String targetPackage = dependency.getTargetClass().getPackageName();
                String module = owningModule(targetPackage, modules);
                if (module == null || !inInternalZone(targetPackage, module)) {
                    continue;
                }
                if (inInternalZone(candidate.getPackageName(), module)) {
                    continue; // a module's own white-box tests live in its internal zone and may touch it
                }
                offenders.add(topLevelName(candidate));
            }
        }
        offenders.removeAll(sanctioned);
        return offenders;
    }

    private static boolean inInternalZone(String packageName, String module) {
        String internal = module + ".internal";
        return packageName.equals(internal) || packageName.startsWith(internal + ".");
    }

    /// Returns the top-level class name owning {@code javaClass}, so nested and anonymous classes report as their
    /// enclosing source file's class.
    private static String topLevelName(JavaClass javaClass) {
        int nested = javaClass.getName().indexOf('$');
        return nested < 0 ? javaClass.getName() : javaClass.getName().substring(0, nested);
    }

    // --- Negative tests: prove each rule actually bites on a hand-built fixture (not @ArchTest — they run against a
    // curated ClassFileImporter import of the test-only fixtures under org.bdinetwork.asr.fixture, so they never touch
    // the production @AnalyzeClasses scope above).

    /// The seam rule must reject an outside class that references a module's hidden `internal` type through a field (a
    /// type reference `accessClassesThat` would miss but `dependOnClassesThat` catches).
    @Test
    void seamRuleRejectsNonSeamCrossModuleDependency() {
        JavaClasses fixture = new ClassFileImporter().importClasses(HiddenType.class, SeamBreaker.class);
        assertThatThrownBy(() -> seamRule("org.bdinetwork.asr.fixture.samplemod").check(fixture))
                .isInstanceOf(AssertionError.class).hasMessageContaining("seam");
    }

    /// The cycle rule must reject a single-graph cycle: two fixture modules whose root types reference each other form
    /// a behavior-graph cycle, while the data graph over the same classes stays empty (control). It must also still
    /// reject that same cycle when no allow-list covers it, and tolerate it once an allow-list entry names the pair —
    /// proving [#assertAcyclic] actually consults [#ALLOWED_DATA_CYCLES]-shaped input rather than always rejecting or
    /// always passing.
    @Test
    void cycleRuleRejectsSingleGraphCycle() {
        JavaClasses fixture = new ClassFileImporter().importClasses(AlphaRoot.class, BetaRoot.class);
        String[] fixtureModules = { "org.bdinetwork.asr.fixture.modalpha", "org.bdinetwork.asr.fixture.modbeta" };
        Set<String> fixturePair = Set.of(fixtureModules[0], fixtureModules[1]);

        Map<String, Set<String>> behaviorGraph = buildModuleGraph(fixture, fixtureModules, false);
        Map<String, Set<String>> dataGraph = buildModuleGraph(fixture, fixtureModules, true);

        assertThat(firstCycle(behaviorGraph)).as("behavior graph must detect the modalpha <-> modbeta cycle")
                .isNotNull();
        assertThat(firstCycle(dataGraph)).as("data graph carries no entity edges here, so it is acyclic").isNull();

        assertThatThrownBy(() -> assertAcyclic(behaviorGraph, "behavior", Map.of()))
                .as("an un-allow-listed cycle must still fail the build").isInstanceOf(AssertionError.class);
        assertAcyclic(behaviorGraph, "behavior", Map.of(fixturePair, "test-only: proves an allow-listed pair cycle "
                + "is tolerated"));
    }

    /// An allow-listed pair only excuses the direct round trip between its two modules, never a longer cycle that
    /// merely routes through one of that pair's edges: `participant -> onboarding -> attribute -> participant` shares
    /// its first edge with the allow-listed `participant <-> onboarding` pair, but the three-module cycle it forms is
    /// not itself allow-listed and must still be reported. Hand-built, not against this class's own
    /// [#ALLOWED_DATA_CYCLES], so the check's correctness never depends on which production cycles happen to exist that
    /// week — same reasoning as [#staleAllowListEntryIsReported]. Against the pruning implementation this ticket
    /// replaces, this cycle went unreported: excusing the direct round trip pruned both `participant <-> onboarding`
    /// edges from the working graph, which also removed the edge this longer cycle needed and left it invisible to
    /// the search.
    @Test
    void longerCycleThroughAllowListedPairEdgeIsRejected() {
        Map<String, Set<String>> graph = new LinkedHashMap<>();
        graph.put("participant", new LinkedHashSet<>(Set.of("onboarding")));
        graph.put("onboarding", new LinkedHashSet<>(List.of("participant", "attribute")));
        graph.put("attribute", new LinkedHashSet<>(Set.of("participant")));

        Map<Set<String>, String> allowedCycles = Map
                .of(Set.of("participant", "onboarding"), "test-only: direct round trip stays tolerated");

        assertThatThrownBy(() -> assertAcyclic(graph, "data", allowedCycles)).isInstanceOf(AssertionError.class)
                .hasMessageContaining("attribute");
    }

    /// The direct two-node round trip between an allow-listed pair stays tolerated: fixing
    /// [#longerCycleThroughAllowListedPairEdgeIsRejected] removes a hole that let a longer cycle hide behind the
    /// allow-list, it does not withdraw the ADR-00031 §2 / TDR-CORE-0053 exemption for the pair's own direct cycle.
    @Test
    void directAllowListedRoundTripStillTolerated() {
        Map<String, Set<String>> graph = new LinkedHashMap<>();
        graph.put("participant", new LinkedHashSet<>(Set.of("onboarding")));
        graph.put("onboarding", new LinkedHashSet<>(Set.of("participant")));

        Map<Set<String>, String> allowedCycles = Map
                .of(Set.of("participant", "onboarding"), "test-only: direct round trip stays tolerated");

        assertAcyclic(graph, "data", allowedCycles);
    }

    /// An allow-list entry for a module pair the graph does not actually cycle through must be reported, not silently
    /// tolerated — proven on a hand-built graph (not this class's own [#ALLOWED_DATA_CYCLES]) so the check's correctness
    /// never depends on which production cycles happen to exist that week. `modX <-> modY` genuinely cycles and must not
    /// be reported; `modX <-> modZ` has only a one-directional edge (no cycle at all) and must be.
    @Test
    void staleAllowListEntryIsReported() {
        Map<String, Set<String>> graph = new LinkedHashMap<>();
        graph.put("modX", new LinkedHashSet<>(Set.of("modY", "modZ")));
        graph.put("modY", new LinkedHashSet<>(Set.of("modX")));
        graph.put("modZ", new LinkedHashSet<>());

        Map<Set<String>, String> allowedCycles = Map.of( //
                Set.of("modX", "modY"), "genuine cycle: tolerated", //
                Set.of("modX", "modZ"), "stale: modX -> modZ has no return edge");

        assertThat(staleAllowListEntries(graph, allowedCycles)).containsExactly(Set.of("modX", "modZ"));
    }

    /// The internal-zone offender detection must flag an outside class reaching into a module's `internal` zone
    /// (SeamBreaker holds a HiddenType field), must not flag the internal type itself (it resides in the zone), and must
    /// exempt a sanctioned fixture — the three behaviors the ratchet's allow-set relies on.
    @Test
    void internalZoneOffenderDetectionFlagsOutsideDependantAndExemptsSanctioned() {
        JavaClasses fixture = new ClassFileImporter().importClasses(HiddenType.class, SeamBreaker.class);
        String[] fixtureModules = { "org.bdinetwork.asr.fixture.samplemod" };

        assertThat(internalZoneOffenders(fixture, fixtureModules, Set.of()))
                .containsExactly(SeamBreaker.class.getName());
        assertThat(internalZoneOffenders(fixture, fixtureModules, Set.of(SeamBreaker.class.getName()))).isEmpty();
    }
}
