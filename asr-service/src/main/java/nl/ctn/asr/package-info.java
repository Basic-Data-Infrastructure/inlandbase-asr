/// CTN-specific plugin layer: implementations of the core SPIs particular to the Connected Trade Network association.
/// They sit under their own package root so they can be extracted into a separate artifact later. Non-null by default
/// (JSpecify `@NullMarked`), with genuinely optional fields marked `@Nullable`.
@NullMarked
package nl.ctn.asr;

import org.jspecify.annotations.NullMarked;
