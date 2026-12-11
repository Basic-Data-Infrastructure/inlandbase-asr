package org.bdinetwork.asr.onboarding;

import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

import jakarta.enterprise.context.ApplicationScoped;

import org.bdinetwork.marketplace.asr.onboarding.kvk.Basisprofiel;
import org.bdinetwork.marketplace.asr.onboarding.kvk.KvkBasisprofielClient;
import org.eclipse.microprofile.rest.client.inject.RestClient;

import io.quarkus.test.Mock;

/// CDI stand-in for the paid [KvkBasisprofielClient] in **every** `@QuarkusTest` (`io.quarkus.test.Mock`): CI stays
/// offline, and the invocation counter makes the TDR-CORE-0008 one-call invariant provable — a test can assert the count
/// stays at exactly 1 across `getAttributeRequirements()`, checklist reads, review pages and the approve gate.
///
/// Deterministic canned behaviour mirrors the KVK public test environment: any KVK number answers with the fictitious
/// *Test BV Donald* profile (address, open-ended registration, legal form), while [#FORCED_ERROR_KVK] (`90004973`, the
/// number the demo seed uses as its forced-error company) always throws — the failed-Enrichment-Run path. Tests can
/// override per-number responses via [#respondWith] or [#forwardTo] and must [#reset] in their `@BeforeEach`.
@Mock
@RestClient
@ApplicationScoped
public class StubKvkBasisprofielClient implements KvkBasisprofielClient {

    /// KVK fictitious test number wired to always fail — the demo's "register poll failed" company.
    public static final String FORCED_ERROR_KVK = "90004973";

    public static final String DEFAULT_OFFICIAL_NAME = "Test BV Donald";
    public static final String DEFAULT_ADDRESS = "Abebe Bikilalaan 8, 2924VP Krimpen aan den IJssel";

    private final AtomicInteger invocations = new AtomicInteger();
    private final Map<String, Basisprofiel> cannedByKvkNummer = new ConcurrentHashMap<>();
    private final Map<String, KvkBasisprofielClient> forwardedByKvkNummer = new ConcurrentHashMap<>();

    @Override
    public Basisprofiel basisprofiel(String kvkNummer) {
        invocations.incrementAndGet();
        var forward = forwardedByKvkNummer.get(kvkNummer);
        if (forward != null) {
            return forward.basisprofiel(kvkNummer);
        }
        // A canned override beats the forced error, so a test can prove the manual "Enrich now" RECOVERY: first run
        // fails on 90004973, then the test cans a good answer and the re-run succeeds.
        var canned = cannedByKvkNummer.get(kvkNummer);
        if (canned != null) {
            return canned;
        }
        if (FORCED_ERROR_KVK.equals(kvkNummer)) {
            throw new IllegalStateException("KVK Basisprofiel poll failed for " + kvkNummer + " (stub forced error)");
        }
        return defaultProfile(kvkNummer);
    }

    /// Cans `profile` as the answer for `kvkNummer` (overriding the Test-BV-Donald default).
    public void respondWith(String kvkNummer, Basisprofiel profile) {
        cannedByKvkNummer.put(kvkNummer, profile);
    }

    /// Sends calls for `kvkNummer` to `client` instead of answering from the canned data, so a test can let the
    /// **real** client (pointed at a WireMock server) answer for one number while every other number keeps its
    /// canned answer.
    public void forwardTo(String kvkNummer, KvkBasisprofielClient client) {
        forwardedByKvkNummer.put(kvkNummer, client);
    }

    public int invocations() {
        return invocations.get();
    }

    /// Clears canned overrides, forwards and the invocation counter — call in `@BeforeEach`; the stub is
    /// application-scoped, so state would otherwise leak across tests.
    public void reset() {
        invocations.set(0);
        cannedByKvkNummer.clear();
        forwardedByKvkNummer.clear();
    }

    /// The canned Test-BV-Donald answer for `kvkNummer` — public so a test can can it as a recovery response.
    public static Basisprofiel defaultProfile(String kvkNummer) {
        return new Basisprofiel(kvkNummer, DEFAULT_OFFICIAL_NAME, null,
                new Basisprofiel.MaterieleRegistratie(null, null),
                new Basisprofiel.Embedded(
                        new Basisprofiel.Vestiging(null,
                                List.of(new Basisprofiel.Adres("bezoekadres", DEFAULT_ADDRESS))),
                        new Basisprofiel.Eigenaar("Besloten Vennootschap")));
    }
}
