package org.bdinetwork.asr.onboarding;

import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

import jakarta.enterprise.context.ApplicationScoped;

import org.bdinetwork.marketplace.asr.vies.CheckVatRequest;
import org.bdinetwork.marketplace.asr.vies.CheckVatResponse;
import org.bdinetwork.marketplace.asr.vies.CheckVatResponse.ErrorWrapper;
import org.bdinetwork.marketplace.asr.vies.ViesClient;
import org.eclipse.microprofile.rest.client.inject.RestClient;
import org.jspecify.annotations.Nullable;

import io.quarkus.test.Mock;

/// CDI stand-in for the keyless [ViesClient] in **every** `@QuarkusTest` (`io.quarkus.test.Mock`): CI never touches the
/// live EU VIES service, and the invocation counter makes the one-call-per-run invariant provable (COMP-195, mirroring
/// [StubKvkBasisprofielClient]).
///
/// The canned answers follow the VIES **test-service** magic numbers: a `vatNumber` of [#VALID_NUMBER] (`100`) — and any
/// number without a specific canned answer — validates, [#INVALID_NUMBER] (`200`) is invalid, and
/// [#MS_UNAVAILABLE_NUMBER] (`301`) returns the HTTP-200 fault body (`actionSucceed = false`, `MS_UNAVAILABLE`) that the
/// enricher must turn into its own FAILED outcome. A consultation number is echoed only when the request carried a
/// requester VAT — proving the "persist the consultation number when present" path. Tests can override per-number
/// answers via [#respondWith] and must [#reset] in their `@BeforeEach`.
@Mock
@RestClient
@ApplicationScoped
public class StubViesClient implements ViesClient {

    /// VIES test-service magic number that validates.
    public static final String VALID_NUMBER = "100";

    /// VIES test-service magic number that is invalid.
    public static final String INVALID_NUMBER = "200";

    /// VIES test-service magic number wired to the `MS_UNAVAILABLE` service fault (carried in the HTTP-200 body).
    public static final String MS_UNAVAILABLE_NUMBER = "301";

    /// The consultation number the stub echoes when the request carried a requester VAT.
    public static final String CONSULTATION_NUMBER = "WAPIAAAAX0000001";

    /// The best-effort member-state name the stub returns for a valid number.
    public static final String VALID_NAME = "STUB VALID BV";

    private final AtomicInteger invocations = new AtomicInteger();
    private final Map<String, CheckVatResponse> cannedByVatNumber = new ConcurrentHashMap<>();

    @Override
    public CheckVatResponse checkVatNumber(CheckVatRequest request) {
        invocations.incrementAndGet();
        var canned = cannedByVatNumber.get(request.vatNumber());
        if (canned != null) {
            return canned;
        }
        var consultation = request.requesterMemberStateCode() == null ? null : CONSULTATION_NUMBER;
        return switch (request.vatNumber()) {
        case INVALID_NUMBER -> invalid(consultation);
        case MS_UNAVAILABLE_NUMBER -> msUnavailable();
        default -> valid(consultation);
        };
    }

    /// Cans `response` as the answer for `vatNumber`, overriding the magic-number default (e.g. to force an invalid
    /// verdict or a fault for a register-derived number in an integration test).
    public void respondWith(String vatNumber, CheckVatResponse response) {
        cannedByVatNumber.put(vatNumber, response);
    }

    public int invocations() {
        return invocations.get();
    }

    /// Clears canned overrides and the invocation counter — call in `@BeforeEach`; the stub is application-scoped, so
    /// state would otherwise leak across tests.
    public void reset() {
        invocations.set(0);
        cannedByVatNumber.clear();
    }

    /// A valid VIES verdict with a best-effort name and — when a requester VAT was sent — a consultation number.
    public static CheckVatResponse valid(@Nullable String consultationNumber) {
        return new CheckVatResponse(true, VALID_NAME, consultationNumber, true, List.of());
    }

    /// An invalid VIES verdict (the VAT number is not valid — a discrepancy, never a fault).
    public static CheckVatResponse invalid(@Nullable String consultationNumber) {
        return new CheckVatResponse(false, "---", consultationNumber, true, List.of());
    }

    /// The `MS_UNAVAILABLE` fault shape VIES carries in a **200** body: the enricher must inspect the body, not the
    /// status, and turn it into this enricher's FAILED outcome (COMP-192 isolation).
    public static CheckVatResponse msUnavailable() {
        return new CheckVatResponse(null, null, null, false,
                List.of(new ErrorWrapper("MS_UNAVAILABLE", "The Member State service is unavailable")));
    }
}
