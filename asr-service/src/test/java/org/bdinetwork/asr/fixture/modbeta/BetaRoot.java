package org.bdinetwork.asr.fixture.modbeta;

import org.bdinetwork.asr.fixture.modalpha.AlphaRoot;

/// Negative-test fixture: a seam-level (root) type of synthetic module `modbeta` that references `modalpha`'s root
/// type, forming the return leg of a behavior-graph cycle (modbeta -> modalpha). Together with
/// [org.bdinetwork.asr.fixture.modalpha.AlphaRoot] this closes a single-graph cycle.
public class BetaRoot {

    @SuppressWarnings("unused")
    private AlphaRoot alpha;
}
