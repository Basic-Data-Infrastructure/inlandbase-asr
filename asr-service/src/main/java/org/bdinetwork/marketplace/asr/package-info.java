/// The marketplace plugin layer: implementations of the core SPIs that a deployment ships alongside core, discovered as
/// CDI beans. Plugins here depend on core alone, and the ArchitectureTest keeps core from depending on this package and
/// this package from depending on a consortium's own (`nl.ctn`). Non-null by default (JSpecify `@NullMarked`).
@NullMarked
package org.bdinetwork.marketplace.asr;

import org.jspecify.annotations.NullMarked;
