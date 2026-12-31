# Marketplace test scope

Marketplace unit and client tests live with the marketplace module that owns the production code. The following tests
remain in `asr-service` because they exercise the assembled application, its deployment resources, or behavior spanning
multiple modules:

| Tests | Why they remain in ASR |
| --- | --- |
| `DocumentEvidenceResourceTest`, `EHerkenningResourceTest` and its `EHerkenningCompleteTestResource`/`StepUpReq` test support | Both tests need the ASR Liquibase schema. The isolated module test applications start, but the ASR-owned `legal_entity_identifier` table is absent. |
| `GleifEnabledDefaultTest` and `GleifEnabledProfile` | They verify the value from ASR's `application.properties`, not only the GLEIF module's conditional bean. |
| `BeKboEnricherUnregisteredWithoutCredentialsTest`, `NlKvkEnricherUnregisteredWithoutKeyTest` | They assert that the assembled `CtnBeReviewEnricher` and `CtnNlReviewEnricher` omit the gated step. |
| `DevParticipantRealmKeyResourceTest` | It reads ASR's dev Keycloak realm file. |
| `EmailBrandingE2EIT`, `EmailRenderingGoldenTest`, `SubjectNoNameSweepTest`, `SmtpEmailProviderIT`, `SmtpEmailProviderProfile`, `OAuth2SmtpTransportIT`, `OAuth2SmtpRelayProfile`, `FakeXOAuth2SmtpRelay` | These need the ASR email templates and/or the assembled mail configuration. The OAuth2 transport test also renders `test-template` through `SmtpEmailProvider`. |
| `ProducedEvidenceTypesTest` | It spans checks, GLEIF, KBO, KVK, and VIES. Moving it to checks would create a dependency cycle because KBO and KVK already depend on checks. |
| `WriteBackDoubles` | Retained as ASR test support for the unregistered and assembled onboarding tests that remain in this suite. |
| `RegisterAttestationFixture`, `SignatoryAttestationFixture`, `UndeclaredDirectVatReadingCheck`, `UndeclaredRegisterReadingCheck` | Retained as shared test helpers because onboarding evaluator tests and `ConsumedAttestationsDeclarationTest` outside `marketplace/` reference them. |

`EmailStatusLabelPortalParityTest` is module-owned and now runs from `bdi-marketplace-checks`; it reads the email bundles
and portal package from their owning modules.