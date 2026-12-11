package org.bdinetwork.asr.fixture.modalpha;

import org.bdinetwork.asr.fixture.modbeta.BetaRoot;

/// Negative-test fixture: a seam-level (root) type of synthetic module `modalpha` that references `modbeta`'s root
/// type, forming one leg of a behavior-graph cycle (modalpha -> modbeta). Together with [BetaRoot] it lets the cycle
/// rule be shown to bite on a single graph.
public class AlphaRoot {

    @SuppressWarnings("unused")
    private BetaRoot beta;
}
