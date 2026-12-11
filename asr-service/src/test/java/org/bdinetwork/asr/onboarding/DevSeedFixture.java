package org.bdinetwork.asr.onboarding;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/// The fixed UUIDs of the dev demo seed (`db/changelog/dev-seed/onboarding-demo-data.sql`). Single test-side source of
/// truth: when the seed changes, update the SQL and these constants together — [DevSeedAbsenceTest] and
/// [DevSeedAppliedTest] assert against them from opposite directions.
public final class DevSeedFixture {

    /// Participant backing the approved demo onboarding request.
    public static final UUID SEED_PARTICIPANT_ID = UUID.fromString("00000000-0000-4000-8000-000000000f01");

    /// The dev realm's North Sea Logistics organization id (identical in both realm exports), and arda's sub, the
    /// seeded owner of [#SEED_PARTICIPANT_ID] and an UNMANAGED member of that organization (COMP-396).
    public static final UUID SEED_KEYCLOAK_ORGANIZATION_ID = UUID.fromString("05afe388-6a52-4d3b-a7f2-5a836dfe7ba1");

    public static final UUID SEED_ARDA_SUSPENDED_ORGANIZATION_ID = UUID
            .fromString("00000000-0000-4000-8000-000000000c02");

    public static final UUID SEED_OWNER_USER_ID = UUID.fromString("d25d8f6b-9686-446c-b9dc-1de63581c868");

    /// The participant test-automation's participant-lifecycle audit test suspends and reactivates on every run, as its
    /// `AuditFixtureParticipantId`. It must stay Active, own no system and have no contact, and nothing else may use it.
    public static final UUID SEED_AUDIT_FIXTURE_PARTICIPANT_ID = UUID
            .fromString("00000000-0000-4000-8000-000000000f03");

    /// The legal entity of [#SEED_PARTICIPANT_ID], and its Primary and Technical contacts (COMP-396).
    public static final UUID SEED_LEGAL_ENTITY_ID = UUID.fromString("00000000-0000-4000-8000-000000000f20");

    public static final UUID SEED_PRIMARY_CONTACT_ID = UUID.fromString("00000000-0000-4000-8000-000000000f21");

    public static final UUID SEED_TECHNICAL_CONTACT_ID = UUID.fromString("00000000-0000-4000-8000-000000000f22");

    /// The approved onboarding request that was promoted into [#SEED_PARTICIPANT_ID] (COMP-538): its legal name and
    /// address must agree with [#SEED_LEGAL_ENTITY_ID]'s, since the participant side (Keycloak org/owner linkage) is
    /// pinned and cannot change.
    public static final UUID SEED_APPROVED_REQUEST_ID = UUID.fromString("00000a05-0000-4000-8000-000000000a05");

    /// Legal name shared by [#SEED_APPROVED_REQUEST_ID] and [#SEED_LEGAL_ENTITY_ID] — the single source of truth a seed
    /// rename must keep in agreement on both sides.
    public static final String SEED_APPROVED_REQUEST_LEGAL_NAME = "North Sea Logistics B.V.";

    /// The one demo request that is ready to approve: `NeedsReview`, Dutch intake, carrying a single Verified
    /// `urn:iso6523:0106` identifier, so the NL evaluation leaves no approval blocker standing and the admin's Approve
    /// needs no override.
    public static final UUID SEED_APPROVABLE_REQUEST_ID = UUID.fromString("00000a10-0000-4000-8000-000000000a10");

    /// Arda's editable demo request: `InProgress`, Dutch intake, carrying the `urn:iso6523:0106:90012345` identifier
    /// that arda's eherkenning-sim acting person also carries. The applicant flows need an editable request — the wizard
    /// redirects anything outside {Created, InProgress, SentBack} and the step-up start endpoint refuses it.
    public static final UUID SEED_ARDA_EDITABLE_REQUEST_ID = UUID.fromString("00000a08-0000-4000-8000-000000000a08");

    /// The one request past submit that carries no signed terms: Antwerp Freight Analytics, the BE request whose
    /// missing signature an admin may override at Accept.
    public static final UUID SEED_UNSIGNED_SUBMITTED_REQUEST_ID = UUID
            .fromString("00000a04-0000-4000-8000-000000000a04");

    /// Arda's sent-back request, whose signature the admin rejected: its terms row is `Rejected`, so the applicant has
    /// to sign again before she can resubmit. It also carries approved eHerkenning control evidence on its identifier,
    /// so the only open ask is the signature.
    public static final UUID SEED_REJECTED_TERMS_REQUEST_ID = UUID.fromString("00000a43-0000-4000-8000-000000000a43");

    /// The requests not yet submitted, which the wizard still edits.
    public static final List<UUID> SEED_DRAFT_REQUEST_IDS = List.of(SEED_ARDA_EDITABLE_REQUEST_ID,
            UUID.fromString("00000a41-0000-4000-8000-000000000a41"),
            UUID.fromString("00000a42-0000-4000-8000-000000000a42"));

    /// The ten demo onboarding requests (`…a01` – `…a10`). `…a08` and `…a10` are owned by the dev-realm user `arda`
    /// (applicant_user_id set) so the applicant-edit page + eHerkenning step-up can be driven by logging in as arda
    /// directly: `…a08` is the editable one, `…a10` the one waiting on the admin's Approve.
    public static final List<UUID> SEED_REQUEST_IDS = List.of(UUID.fromString("00000a01-0000-4000-8000-000000000a01"),
            UUID.fromString("00000a02-0000-4000-8000-000000000a02"),
            UUID.fromString("00000a03-0000-4000-8000-000000000a03"),
            UUID.fromString("00000a04-0000-4000-8000-000000000a04"),
            UUID.fromString("00000a05-0000-4000-8000-000000000a05"),
            UUID.fromString("00000a06-0000-4000-8000-000000000a06"),
            UUID.fromString("00000a07-0000-4000-8000-000000000a07"),
            SEED_ARDA_EDITABLE_REQUEST_ID,
            UUID.fromString("00000a09-0000-4000-8000-000000000a09"),
            SEED_APPROVABLE_REQUEST_ID,
            UUID.fromString("00000a21-0000-4000-8000-000000000a21"), // Tonnie
            UUID.fromString("00000a22-0000-4000-8000-000000000a22"), // Famke
            UUID.fromString("00000a23-0000-4000-8000-000000000a23"), // Gerrit
            UUID.fromString("00000a24-0000-4000-8000-000000000a24"), // Ingrid
            UUID.fromString("00000a25-0000-4000-8000-000000000a25"), // Daan
            UUID.fromString("00000a26-0000-4000-8000-000000000a26"), // Bavo
            UUID.fromString("00000a27-0000-4000-8000-000000000a27"), // Eve
            UUID.fromString("00000a28-0000-4000-8000-000000000a28"), // Dieter
            UUID.fromString("00000a29-0000-4000-8000-000000000a29"), // Hans
            UUID.fromString("00000a30-0000-4000-8000-000000000a30"), // Sven
            UUID.fromString("00000a31-0000-4000-8000-000000000a31"), // Dora
            UUID.fromString("00000a32-0000-4000-8000-000000000a32"), // Udo
            UUID.fromString("00000a41-0000-4000-8000-000000000a41"), // Arda Created
            UUID.fromString("00000a42-0000-4000-8000-000000000a42"), // Arda InProgress
            UUID.fromString("00000a43-0000-4000-8000-000000000a43"), // Arda SentBack
            UUID.fromString("00000a44-0000-4000-8000-000000000a44"), // Arda Declined
            UUID.fromString("00000a45-0000-4000-8000-000000000a45"), // Arda Cancelled
            UUID.fromString("00000a46-0000-4000-8000-000000000a46") // Arda Archived
    );

    /// Terms and Conditions versions (v1 old, v2 current) per locale.
    public static final UUID SEED_TC_V1_EN_ID = UUID.fromString("00000000-0000-4000-8000-000000000301");
    public static final UUID SEED_TC_V2_EN_ID = UUID.fromString("00000000-0000-4000-8000-000000000302");
    public static final UUID SEED_TC_V1_NL_ID = UUID.fromString("00000000-0000-4000-8000-000000000303");
    public static final UUID SEED_TC_V2_NL_ID = UUID.fromString("00000000-0000-4000-8000-000000000304");
    public static final UUID SEED_TC_V1_DE_ID = UUID.fromString("00000000-0000-4000-8000-000000000305");
    public static final UUID SEED_TC_V2_DE_ID = UUID.fromString("00000000-0000-4000-8000-000000000306");

    /// Documents for T&C versions.
    public static final UUID SEED_TC_V1_EN_DOC_ID = UUID.fromString("00000000-0000-4000-8000-000000000201");
    public static final UUID SEED_TC_V2_EN_DOC_ID = UUID.fromString("00000000-0000-4000-8000-000000000202");
    public static final UUID SEED_TC_V1_NL_DOC_ID = UUID.fromString("00000000-0000-4000-8000-000000000203");
    public static final UUID SEED_TC_V2_NL_DOC_ID = UUID.fromString("00000000-0000-4000-8000-000000000204");
    public static final UUID SEED_TC_V1_DE_DOC_ID = UUID.fromString("00000000-0000-4000-8000-000000000205");
    public static final UUID SEED_TC_V2_DE_DOC_ID = UUID.fromString("00000000-0000-4000-8000-000000000206");

    public static final UUID SEED_SYSTEM_ID = UUID.fromString("00000000-0000-4000-8000-000000000e01");

    /// The one Verified identifier of [#SEED_SYSTEM_ID]'s participant, and so the `legal_identifiers` claim of the dev
    /// realm's static M2M client that names that system.
    public static final String SEED_SYSTEM_VERIFIED_IDENTIFIER = "urn:iso6523:0106:49158372";

    // Personae Constants
    public static final UUID SEED_TONNIE_PARTICIPANT_ID = UUID.fromString("00000000-0000-4000-8000-000000000f31");
    public static final UUID SEED_FAMKE_PARTICIPANT_ID = UUID.fromString("00000000-0000-4000-8000-000000000f32");
    public static final UUID SEED_GERRIT_PARTICIPANT_ID = UUID.fromString("00000000-0000-4000-8000-000000000f33");
    public static final UUID SEED_INGRID_PARTICIPANT_ID = UUID.fromString("00000000-0000-4000-8000-000000000f34");
    public static final UUID SEED_DAAN_PARTICIPANT_ID = UUID.fromString("00000000-0000-4000-8000-000000000f35");
    public static final UUID SEED_BAVO_PARTICIPANT_ID = UUID.fromString("00000000-0000-4000-8000-000000000f36");
    public static final UUID SEED_EVE_PARTICIPANT_ID = UUID.fromString("00000000-0000-4000-8000-000000000f37");
    public static final UUID SEED_DIETER_PARTICIPANT_ID = UUID.fromString("00000000-0000-4000-8000-000000000f38");
    public static final UUID SEED_HANS_PARTICIPANT_ID = UUID.fromString("00000000-0000-4000-8000-000000000f39");

    /// The ids of the `Pending` decision rows the seed opens, keyed by request: one per declared decision on every
    /// request past submit that is open, Declined or Cancelled, except the signed-terms row
    /// [#SEED_UNSIGNED_SUBMITTED_REQUEST_ID] lacks. [#SEED_REJECTED_TERMS_REQUEST_ID] and `…a03` are absent, the admin
    /// having answered some of their rows, and the Approved and Archived requests carry only a signed-terms row.
    public static final Map<UUID, List<UUID>> SEED_PENDING_DECISION_ATTRIBUTE_IDS = Map.ofEntries(
            Map.entry(requestId("a01"), List.of(id("0000d10a0101"), id("0000d10a0102"), id("0000d10a0103"))),
            Map.entry(requestId("a02"), List.of(id("0000d10a0201"), id("0000d10a0202"), id("0000d10a0203"))),
            Map.entry(requestId("a04"), List.of(id("0000d10a0401"))),
            Map.entry(requestId("a07"), List.of(id("0000d10a0701"), id("0000d10a0703"))),
            Map.entry(requestId("a09"), List.of(id("0000d10a0901"), id("0000d10a0902"), id("0000d10a0903"))),
            Map.entry(requestId("a10"), List.of(id("0000d10a1001"), id("0000d10a1002"), id("0000d10a1003"))),
            Map.entry(requestId("a31"), List.of(id("0000d10a3101"), id("0000d10a3102"), id("0000d10a3103"))),
            Map.entry(requestId("a32"), List.of(id("0000d10a3201"), id("0000d10a3203"))),
            Map.entry(requestId("a06"), List.of(id("0000d10a0601"), id("0000d10a0602"), id("0000d10a0603"))),
            Map.entry(requestId("a30"), List.of(id("0000d10a3001"), id("0000d10a3002"), id("0000d10a3003"))),
            Map.entry(requestId("a44"), List.of(id("0000d10a4401"), id("0000d10a4402"), id("0000d10a4403"))),
            Map.entry(requestId("a45"), List.of(id("0000d10a4501"), id("0000d10a4502"), id("0000d10a4503"))));

    private DevSeedFixture() {
    }

    /// Returns the seed's fixed UUID ending in the 12-hex-digit `suffix`.
    private static UUID id(String suffix) {
        return UUID.fromString("00000000-0000-4000-8000-" + suffix);
    }

    /// A seeded request id leads with its own last eight digits, so the eight-character Ref the portals show tells the
    /// requests apart.
    private static UUID requestId(String code) {
        return UUID.fromString("00000" + code + "-0000-4000-8000-000000000" + code);
    }
}
