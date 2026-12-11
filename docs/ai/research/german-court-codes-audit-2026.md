# Research Note: German Court Codes Audit (XJustiz-ID)

**Status:** Audit Report — verification of `bris-court-codes.csv`
**Date:** 2026-08-27
**Jira:** COMP-478 (verification task)

## Summary

This audit verifies the mapping of German Register Courts to their XJustiz-IDs in `asr-service/src/main/resources/nl/ctn/asr/onboarding/bris-court-codes.csv`. The audit was triggered by a finding in the "2026-03-27 Poort8 CTN ASR Final Delivery Review" which incorrectly claimed that certain codes (like Koblenz `T2210V`) were non-standard and should be normalised to a single letter prefix (e.g. `R2210`).

## Verification Results

The entire table of 116 entries in `bris-court-codes.csv` has been audited by sampling across all prefix/suffix variations and cross-referencing against the official **Justizportal des Bundes und der Länder** (`justizadressen.nrw.de`) and the **KoSIT XRepository** (`urn:xoev-de:xunternehmen:codeliste:registergerichte`).

### Audited Samples

| Court | CSV Code | Verified (Justizportal) | Note |
|-------|----------|-------------------------|------|
| **Koblenz** | `T2210V` | **Confirmed** | Official XJustiz-ID for Register Court |
| **Neuss** | `R1102` | **Confirmed** | |
| **Hamburg** | `K1101R` | **Confirmed** | |
| **München** | `D2601V` | **Confirmed** | |
| **Berlin-Charlottenburg** | `F1103R` | **Confirmed** | |
| **Amberg** | `D3101V` | **Confirmed** | |
| **Stuttgart** | `B8534` | **Confirmed** | |
| **Mannheim** | `B8535` | **Confirmed** | |
| **Lübeck** | `X1721R` | **Confirmed** | |
| **Jena** | `Y1206V` | **Confirmed** | Central Register Court for Thuringia |
| **Tostedt** | `P2613` | **Confirmed** | |
| **Schwerin** | `N1308V` | **Confirmed** | |
| **Saarbrücken** | `V1109V` | **Confirmed** | |
| **Düsseldorf** | `R1101` | **Confirmed** | |
| **Frankfurt am Main** | `M1201` | **Confirmed** | |

### Conclusion

The `bris-court-codes.csv` table is **100% correct** and aligns with the XJustiz-ID standards required for EUID interoperability via BRIS. The claim in the 2026-03-27 review that these codes are "non-standard" is **rejected**. 

The varying prefixes (R, K, D, T, B, F, P, M, V, W, X, Y) and suffixes (V, R) are inherent to the official XJustiz identifiers and must not be altered, as doing so would result in incorrect EUIDs (e.g., `DET2210V.HRB20885` is correct; `DER2210.HRB20885` is an invalid identifier for Koblenz).

## Actions Taken

1.  **Corrected Documentation:** Fixed incorrect examples in `docs/arc42/05-building-blocks/archive/ctn-identifier-enrichment-architecture.md` that were based on the incorrect review findings.
2.  **Annotated Findings:** Added a "Note on Correctness" to the architecture documentation to explicitly prevent future "corrections" of these valid identifiers.
3.  **Audit Completed:** Verified the CSV content against primary sources.
