/// CTN onboarding wizard for Germany: the provider and its own intake DTO, behind the
/// [org.bdinetwork.asr.onboarding.OnboardingProvider] SPI. This package owns the German intake contract, so its
/// business-number field evolves independently. Non-null by default (JSpecify `@NullMarked`), with genuinely optional
/// fields marked `@Nullable`.
@NullMarked
package nl.ctn.asr.onboarding.de;

import org.jspecify.annotations.NullMarked;
