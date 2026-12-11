package org.bdinetwork.asr.onboarding;

import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

import jakarta.enterprise.context.ApplicationScoped;

import org.bdinetwork.marketplace.asr.onboarding.gleif.GleifLeiClient;
import org.bdinetwork.marketplace.asr.onboarding.gleif.LeiRecords;
import org.eclipse.microprofile.rest.client.inject.RestClient;

import io.quarkus.test.Mock;

/// CDI stand-in for the public [GleifLeiClient] in **every** `@QuarkusTest` (`io.quarkus.test.Mock`), the
/// [StubKvkBasisprofielClient] pattern: CI stays offline (GLEIF is keyless, so nothing but this stub prevents a test
/// from hitting the real production API — no sandbox exists), and the invocation counter makes the one-logical-lookup
/// invariant assertable.
///
/// Default canned behaviour: **no LEI found** (the empty page — the realistic answer for most SMEs), so unrelated tests
/// that happen to run with `gleif.enabled=true` see a harmless nothing-to-run. Tests can can a record per `registeredAs`
/// value via [#respondWith] and must [#reset] in their `@BeforeEach`.
@Mock
@RestClient
@ApplicationScoped
public class StubGleifLeiClient implements GleifLeiClient {

    private final AtomicInteger invocations = new AtomicInteger();
    private final Map<String, LeiRecords.LeiRecord> cannedByRegisteredAs = new ConcurrentHashMap<>();

    @Override
    public LeiRecords byRegisterNumber(String registrationAuthority, String registeredAs) {
        invocations.incrementAndGet();
        var canned = cannedByRegisteredAs.get(registeredAs);
        return new LeiRecords(canned == null ? List.of() : List.of(canned));
    }

    /// Cans a single-record answer for `registeredAs`: the given LEI with the given registration status, held by the
    /// entity GLEIF names `legalName` and places in `country`, as every real GLEIF record does.
    public void respondWith(
            String registeredAs,
            String lei,
            String registrationStatus,
            String legalName,
            String country) {
        var entity = new LeiRecords.Entity(new LeiRecords.Name(legalName), List.of(), new LeiRecords.Address(country),
                country);
        cannedByRegisteredAs.put(registeredAs, new LeiRecords.LeiRecord(
                new LeiRecords.Attributes(lei, new LeiRecords.Registration(registrationStatus), entity)));
    }

    public int invocations() {
        return invocations.get();
    }

    /// Clears canned answers and the counter — call in `@BeforeEach`; the stub is application-scoped, so state would
    /// otherwise leak across tests.
    public void reset() {
        invocations.set(0);
        cannedByRegisteredAs.clear();
    }
}
