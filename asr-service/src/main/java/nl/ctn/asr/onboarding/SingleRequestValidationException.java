package nl.ctn.asr.onboarding;

import java.util.List;

import org.bdinetwork.asr.error.ValidationProblemException;
import org.bdinetwork.asr.error.ViolationError;

/// A single-request create that failed the intake-grade gate, its `errors[]` addressed by bare field name
/// (`applicantEmail`) rather than the `row[N].` prefix the bulk gate it runs through puts on them.
final class SingleRequestValidationException extends ValidationProblemException {

    SingleRequestValidationException(List<ViolationError> errors) {
        super("Validation failed", errors);
    }
}
