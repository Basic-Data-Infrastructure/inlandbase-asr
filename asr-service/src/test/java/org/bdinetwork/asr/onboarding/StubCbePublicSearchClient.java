package org.bdinetwork.asr.onboarding;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

import jakarta.enterprise.context.ApplicationScoped;

import org.bdinetwork.marketplace.asr.onboarding.kbo.CbePublicSearchClient;
import org.bdinetwork.marketplace.asr.onboarding.kbo.EnterpriseSnapshot;
import org.bdinetwork.marketplace.asr.onboarding.kbo.EnterpriseSnapshot.Denomination;

import io.quarkus.test.Mock;

/// CDI stand-in for the paid [CbePublicSearchClient] in **every** `@QuarkusTest` (`io.quarkus.test.Mock`): CI stays
/// offline and needs no CBE credentials, and the invocation counter makes the TDR-CORE-0008 one-call invariant provable
/// — a test can assert the count stays at exactly 1 across `getAttributeRequirements()`, checklist reads and the approve
/// gate.
///
/// Deterministic canned behaviour: any enterprise number answers with the fictitious multilingual *Test BV Donald BE*
/// snapshot (a `001` name in NL + FR, a `002` abbreviation, an open-ended registration), while
/// [#FORCED_ERROR_NUMBER] always throws — the failed-Enrichment-Run path. Tests override per-number responses via
/// [#respondWith] and must [#reset] in their `@BeforeEach` because the stub is application-scoped and would otherwise
/// leak state across tests.
@Mock
@ApplicationScoped
public class StubCbePublicSearchClient implements CbePublicSearchClient {

    /// CBE fictitious enterprise number wired to always fail — the demo's "register poll failed" company.
    public static final String FORCED_ERROR_NUMBER = "0999999999";

    /// CBE fictitious enterprise number wired to return 404 not found.
    public static final String NOT_FOUND_NUMBER = "0888888888";

    public static final String DEFAULT_OFFICIAL_NAME = "Test BV Donald BE";
    public static final String DEFAULT_FRENCH_NAME = "Test SA Donald BE";
    public static final String DEFAULT_ABBREVIATION = "TBD BE";
    public static final String DEFAULT_ADDRESS = "Vooruitgangsstraat 50, 1210 Sint-Joost-ten-Node";

    private final AtomicInteger invocations = new AtomicInteger();
    private final Map<String, EnterpriseSnapshot> cannedByNumber = new ConcurrentHashMap<>();

    @Override
    public Optional<EnterpriseSnapshot> readEnterprise(String enterpriseNumber) {
        invocations.incrementAndGet();
        // A canned override beats the forced error, so a test can prove the manual "Enrich now" RECOVERY: first run
        // fails on the forced-error number, then the test cans a good answer and the re-run succeeds.
        var canned = cannedByNumber.get(enterpriseNumber);
        if (canned != null) {
            return Optional.of(canned);
        }
        if (FORCED_ERROR_NUMBER.equals(enterpriseNumber)) {
            throw new IllegalStateException(
                    "CBE register poll failed for " + enterpriseNumber + " (stub forced error)");
        }
        if (NOT_FOUND_NUMBER.equals(enterpriseNumber)) {
            return Optional.empty();
        }
        return Optional.of(defaultSnapshot(enterpriseNumber));
    }

    /// Cans `snapshot` as the answer for `enterpriseNumber` (overriding the Test-BV-Donald-BE default).
    public void respondWith(String enterpriseNumber, EnterpriseSnapshot snapshot) {
        cannedByNumber.put(enterpriseNumber, snapshot);
    }

    public int invocations() {
        return invocations.get();
    }

    /// Clears canned overrides and the invocation counter — call in `@BeforeEach`.
    public void reset() {
        invocations.set(0);
        cannedByNumber.clear();
    }

    /// The canned Test-BV-Donald-BE answer for `enterpriseNumber` — public so a test can can it as a recovery response.
    public static EnterpriseSnapshot defaultSnapshot(String enterpriseNumber) {
        return new EnterpriseSnapshot(enterpriseNumber,
                List.of(new Denomination("001", "nl", DEFAULT_OFFICIAL_NAME),
                        new Denomination("001", "fr", DEFAULT_FRENCH_NAME),
                        new Denomination("002", "nl", DEFAULT_ABBREVIATION)),
                DEFAULT_ADDRESS, null, null, null);
    }
}
