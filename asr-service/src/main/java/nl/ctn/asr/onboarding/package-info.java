/// CTN onboarding: the shared [CtnCountryOnboardingProvider] skeleton for the per-country intake wizards behind the
/// [org.bdinetwork.asr.onboarding.OnboardingProvider] SPI. Each concrete wizard lives in its own
/// `nl.ctn.asr.onboarding.<cc>` subpackage (`nl`, `de`, `be`) with its own intake DTO, so a country's contract can
/// evolve in isolation. The core selects among them by country at runtime. Non-null by default (JSpecify `@NullMarked`),
/// with genuinely optional fields marked `@Nullable`.
@NullMarked
package nl.ctn.asr.onboarding;

import org.jspecify.annotations.NullMarked;
