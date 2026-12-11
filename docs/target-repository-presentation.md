---
marp: true
theme: default
paginate: true
backgroundColor: #fff
footer: "COMP-942: ASR Target Repository Strategy"
---

# Presentation: ASR Target Repository Strategy
**Topic**: Transitioning from Monorepo to Layered Multi-Repo  
**Ticket**: COMP-942  
**Date**: 2026-09-03

---

## 1. The Challenge: Multiple Associations & Open Source
- **Current State**: Monorepo (`CNCL-BDI`) with mixed BDI and CTN code.
- **Problem**: Hard to support new associations (MoD, Demonstrator) without leaking CTN logic.
- **Goal**: Generic BDI Framework for the Eclipse Foundation; Association-specific private extensions.

---

## 2. Target Architecture: The Three-Layer Model
- **Status: Already Implemented** (Logical & Source split).
- **Core SPIs**: Backend plugin architecture (e.g., `OnboardingProvider`) already drives the logic.
- **Layer 1: BDI Core**: API, Security, SPIs, Core UI Lib. **Default Admin & Participant Portals.**
- **Layer 2: BDI Marketplace**: Generic plugins (Extensions to logic).
- **Layer 3: Association ASRs**: 
  - **CTN ASR**: Connekt branding & logic. **Branded extensions & theming for both portals.**
  - **MoD ASR**: Ministry of Defense branding & logic.
  - **Demonstrator**: Vanilla framework showcase.

---

## 3. The Technical Shift: From Monorepo to Artifacts
- **Already There (Current)**:
  - Three-layer plugin architecture (Source level).
  - Compile-time dependencies between local modules.
  - Decoupled Admin/Participant source trees (COMP-951).
- **Still To Do (Target)**:
  1. **Phase 1: Framework Extraction** (Artifact-based packaging).
  2. **Phase 2: Repository Extraction** (Multi-repo split).
  3. **Phase 3: Autonomous Assembly** (Final verification & cleanup).

---

## 4. Modular Frontend: Portal Decoupling (COMP-951)
- **Status: Source Decoupled; Deployment Pending.**
- **Separate Source Trees**: Independent builds for Admin vs. Participant.
- **Dedicated Keycloak Realms**: 
  - `asr-admin` for staff; `asr-participant` for orgs.
  - Better security isolation & custom auth flows.
- **Independent Deployables**: 
  - Separate OCI images for each portal.
  - Independent scaling and release cycles.
- **Admin Portal**: Standardized; Associations mostly use the `@bdi/admin-portal` as-is, though it remains fully extensible.
- **Participant Portal**: Custom flows; Associations typically extend `@bdi/participant-portal`, but can also use it as-is.

---

## 5. Deployment Scenarios: Main Differences
- **Scenario A: Full Independence (Strict Multi-Repo)**
  - **Strategy**: Every layer (Core, Marketplace, Association) is a standalone project.
  - **Difference**: Associations assemble their own images using versioned building blocks.
  - **Trade-off**: Maximum isolation (Eclipse-ready) vs. high versioning overhead.
- **Scenario B: Framework Bundle (Framework Monorepo)**
  - **Strategy**: BDI Core and Marketplace ship as a single "Framework" release.
  - **Difference**: Associations pull a single framework version to build their solutions.
  - **Trade-off**: Easier development flow vs. tighter coupling of core and plugins.
- **Scenario C: Platform Style (Thin Assembly)**
  - **Strategy**: BDI Core ships fully-assembled Generic OCI Images.
  - **Difference**: Associations only provide branding sidecars and configuration.
  - **Trade-off**: Instant setup and consistency vs. limited customization.

---

## 6. Types of Artifacts
- **JAR (Maven)**: 
  - Backend logic, SPI definitions, and Marketplace plugins.
  - Published to GitHub Packages Maven Registry.
  - *Role*: Build-time dependencies for the final assembly.
- **NPM (JavaScript/Vue)**:
  - UI Component libraries (`@bdi/core-ui`) and portal application bases.
  - Published to GitHub Packages NPM Registry.
  - *Role*: Frontend building blocks for association customization.
- **OCI (Container Images)**:
  - **The End Product**. Fully assembled, runnable units.
  - Backend services, Frontend portals, and branded Keycloak.
  - *Role*: The unit of deployment in the target environment.

---

## 7. Private Registry: GitHub vs. Azure
- **The Constraint**: No public publishing (Maven Central, npmjs.org).
- **Candidates**:
  - **GitHub Packages**: Native integration, shared auth with code.
  - **Azure Artifacts**: Enterprise-grade alternative for Azure ecosystems.
- **Selection**: **GitHub Packages** (Preferred for now).
  - Keeps code, PRs, and artifacts in one place.
  - Simplified auth via `GITHUB_TOKEN` in Actions.

---

## 8. How it Works: Artifact Distribution
- **Registry**: GitHub Packages (Private).
- **Maven**: Scoped JARs for backend logic and SPIs.
- **NPM**: `@bdi` scoped packages for UI libraries and app bases.
- **Dev Flow**: `mvn install` and `yalc`/`npm link` for local speed.

---

## 9. Frontend Strategy: Reuse vs Pluggability
- **Modular Portals**: Both portals are extensible; associations typically swap/extend Participant while reusing/theming Admin.
- **Reuse**: Shared `@bdi/core-ui` NPM package for consistency.
- **Pluggability**:
  - Association-defined routes and dashboard widgets.
  - "Final-Mile" branding injection (logos, colors).
- **Ownership**: BDI Foundation (Core) vs Association (Branding/Specifics).

---

## 10. Decentralized Documentation Strategy
- **BDI Core**: Global arc42, Framework ADRs, Core Glossary.
  - **Level 1**: Architectural Principles.
  - **Level 2**: Tokens & Exchange Policies.
  - **Level 3**: Reference Implementation.
- **BDI Marketplace**: Plugin-specific TDRs and extension docs.
- **Association ASRs**: Focus on "What is used from BDI Core", "Where we deviate", and "What is custom".

---

## 11. Migration Roadmap
- **Phase 1: Framework Extraction** (Ref: Slide 3) – Extract BDI Core/Marketplace into modules and setup publishing pipeline.
- **Phase 2: Repository Extraction** (Ref: Slide 3) – Setup `ctn-asr` repo, migrate association logic/assets, and consume core artifacts.
- **Phase 3: Autonomous Assembly** (Ref: Slide 3) – Verify via `bdi-demonstrator`, onboard MoD, and decommission the monorepo.

---

## 12. Key Takeaways
- **Multi-Association**: One engine, many associations (CTN, MoD, Demonstrator).
- **Eclipse Ready**: Clean BDI Framework for open source delivery.
- **Security Isolation**: Dedicated realms for Admin and Participant users.
- **Portal Flexibility**: "Admin mostly as-is, Participant mostly customized".
- **Extensibility**: Both portals are fully pluggable and extensible by associations.
- **Decoupled Ownership**: Core stability vs Association agility.

---

## 13. Repository to Artifact Matrix
| Repository | Produced Artifact | Type | End Product? |
| :--- | :--- | :--- | :---: |
| `bdi-core` | `core-spi.jar`, `core-runtime.jar` | Maven | No |
| | `@bdi/core-ui`, `@bdi/admin-portal` | NPM | No |
| | `@bdi/participant-portal` | NPM | No |
| | `bdi-admin-realm.json` | Config | No |
| | arc42, ADRs, TDRs | Docs | No |
| `bdi-marketplace` | `bdi-marketplace-*.jar` (submodules) | Maven | No |
| `ctn-asr` | `ctn-admin-portal` | OCI | **Yes** |
| | `ctn-participant-portal` | OCI | **Yes** |
| | `ctn-asr-backend` | OCI | **Yes** |
| | `ctn-keycloak` | OCI | **Yes** |
| | Solution Strategy | Docs | No |
| `mod-asr` | `mod-admin-portal` | OCI | **Yes** |
| | `mod-participant-portal` | OCI | **Yes** |
| | `mod-asr-backend` | OCI | **Yes** |
| | `mod-keycloak` | OCI | **Yes** |
| `bdi-demonstrator` | `bdi-demo-admin` | OCI | **Yes** |
| | `bdi-demo-participant` | OCI | **Yes** |
| | `bdi-demo-backend` | OCI | **Yes** |
| | `bdi-demo-keycloak` | OCI | **Yes** |

---

## 14. Artifact Combination & Ownership
```mermaid
flowchart TD
    subgraph L1 ["Layer 1: BDI Core"]
        direction TB
        subgraph L1_Backend ["Backend & Config"]
            direction LR
            SPI["📦 core-spi.jar"]
            Runtime["📦 core-runtime.jar"]
            Realms["⚙️ bdi-realm.json"]
        end
        subgraph L1_Frontend ["Frontend & Docs"]
            direction LR
            UILib["📦 @bdi/core-ui"]
            AdminBase["📦 @bdi/admin-portal"]
            PartBase["📦 @bdi/participant-portal"]
            CoreDocs["📄 arc42/ADRs"]
        end
        L1_Width["&nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp;"]
    end

    subgraph L2 ["Layer 2: BDI Marketplace &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp;"]
        direction LR
        VIES["📦 marketplace-vies.jar"]
        KVK["📦 marketplace-kvk.jar"]
        GLEIF["📦 marketplace-gleif.jar"]
        IIDE["📦 marketplace-iide.jar"]
        EBSI["📦 marketplace-ebsi.jar"]
        EIDAS["📦 marketplace-eidas.jar"]
        TL["📦 marketplace-trustlist.jar"]
        LOG["📦 marketplace-logistics.jar"]
        SCH["📦 marketplace-schema.jar"]
        BILL["📦 marketplace-billing.jar"]
        REP["📦 marketplace-reports.jar"]
        DASH["📦 marketplace-dashboard.jar"]
        SRCH["📦 marketplace-search.jar"]
        FILT["📦 marketplace-filtering.jar"]
        MarketDocs["📄 TDRs"]
        L2_Width["&nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp;"]
    end

    subgraph L3 ["Layer 3: Association ASRs"]
        direction TB
        subgraph ctn_asr ["ctn-asr"]
            direction TB
            CTN_Admin["🐳 ctn-admin-portal"]
            CTN_Part["🐳 ctn-participant-portal"]
            CTN_Back["🐳 ctn-asr-backend"]
            CTN_KC["🐳 ctn-keycloak"]
            CTNDocs["📄 Solution Strategy"]
        end

        subgraph mod_asr ["mod-asr"]
            direction TB
            MoD_Admin["🐳 mod-admin-portal"]
            MoD_Part["🐳 mod-participant-portal"]
            MoD_Back["🐳 mod-asr-backend"]
            MoD_KC["🐳 mod-keycloak"]
            MoDDocs["📄 Solution Strategy"]
        end

        subgraph bdi_demo ["bdi-demonstrator"]
            direction TB
            Demo_Admin["🐳 bdi-demo-admin"]
            Demo_Part["🐳 bdi-demo-participant"]
            Demo_Back["🐳 bdi-demo-backend"]
            Demo_KC["🐳 bdi-demo-keycloak"]
            DemoDocs["📄 Demo Guide"]
        end
        L3_Width["&nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp;"]
    end

    %% VERTICAL RANK ENFORCERS (HIDDEN)
    Realms ==> UILib
    AdminBase ==> VIES
    MarketDocs ==> CTN_Admin
    CTN_Back ==> MoD_Admin
    MoD_Back ==> Demo_Admin
    linkStyle 0,1,2,3,4 stroke:none,stroke-width:0;

    %% Dependencies (Dotted)
    SPI -.-> VIES
    SPI -.-> KVK
    SPI -.-> GLEIF
    SPI -.-> IIDE
    SPI -.-> EBSI
    SPI -.-> EIDAS
    SPI -.-> TL
    SPI -.-> LOG
    SPI -.-> SCH
    SPI -.-> CTN_Back
    SPI -.-> MoD_Back
    SPI -.-> Demo_Back
    Runtime -.-> CTN_Back
    Runtime -.-> MoD_Back
    Runtime -.-> Demo_Back
    VIES -.-> CTN_Back
    KVK -.-> CTN_Back
    GLEIF -.-> CTN_Back
    IIDE -.-> CTN_Back
    TL -.-> CTN_Back
    LOG -.-> CTN_Back
    SCH -.-> CTN_Back
    EBSI -.-> Demo_Back
    EIDAS -.-> MoD_Back
    UILib -.-> AdminBase
    UILib -.-> PartBase
    AdminBase -.-> CTN_Admin
    AdminBase -.-> MoD_Admin
    AdminBase -.-> Demo_Admin
    PartBase -.-> CTN_Part
    PartBase -.-> MoD_Part
    PartBase -.-> Demo_Part
    Realms -.-> CTN_KC
    SPI -.-> BILL
    SPI -.-> REP
    SPI -.-> DASH
    SPI -.-> SRCH
    SPI -.-> FILT
    BILL -.-> CTN_Back
    REP -.-> CTN_Back
    DASH -.-> CTN_Back
    SRCH -.-> MoD_Back
    FILT -.-> Demo_Back
    Realms -.-> CTN_KC
    Realms -.-> MoD_KC
    Realms -.-> Demo_KC
    CoreDocs -.-> MarketDocs
    CoreDocs -.-> CTNDocs
    CoreDocs -.-> MoDDocs

    %% Styling
    classDef blue fill:#d1e7ff,stroke:#007bff,font-size:22px;
    classDef orange fill:#fff3cd,stroke:#ffc107,font-size:22px;
    classDef purple fill:#e2d1f9,stroke:#6f42c1,font-size:22px;
    classDef green fill:#d4edda,stroke:#28a745,font-size:22px;
    classDef grey fill:#f5f5f5,stroke:#333,stroke-width:2px;
    classDef spacer fill:none,stroke:none,color:none,font-size:1px;

    class SPI,Runtime,Realms,UILib,AdminBase,PartBase,CoreDocs blue;
    class VIES,KVK,GLEIF,IIDE,EBSI,EIDAS,TL,LOG,SCH,BILL,REP,DASH,SRCH,FILT,MarketDocs blue;
    class CTN_Admin,CTN_Part,CTN_Back,CTN_KC,CTNDocs orange;
    class MoD_Admin,MoD_Part,MoD_Back,MoD_KC,MoDDocs purple;
    class Demo_Admin,Demo_Part,Demo_Back,Demo_KC,DemoDocs blue;
    class L1,L2,L3 grey;
    class L1_Width,L2_Width,L3_Width spacer;
```

---

**Reference**: [TDR-INLANDBASE-0100](../inlandbase/docs/arc42/09-decisions/tdr/TDR-INLANDBASE-0100-ontvlechting-package-mapping-and-module-boundaries.md), [TDR-CORE-0092](../bdi-core/docs/arc42/09-decisions/tdr/TDR-CORE-0092-versioning-and-artifact-contract-after-the-split.md), `docs/target-repository-plan.md`
*Note: To render this presentation with Mermaid diagrams (PDF/HTML), use the following script:*  
`./scripts/render-presentation.sh docs/target-repository-presentation.md`
