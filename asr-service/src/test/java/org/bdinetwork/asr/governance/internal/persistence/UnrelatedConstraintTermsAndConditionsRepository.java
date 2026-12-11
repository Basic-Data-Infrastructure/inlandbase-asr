package org.bdinetwork.asr.governance.internal.persistence;

import java.sql.SQLException;

import jakarta.persistence.PersistenceException;

import org.bdinetwork.asr.governance.entity.TermsAndConditions;
import org.hibernate.exception.ConstraintViolationException;

/// A repository whose flush always fails with a constraint violation on a DIFFERENT index than the (version, locale)
/// uniqueness one, installed per test with `QuarkusMock`. Stands in for any other flush-time fault
/// [TermsAndConditionsService.create] must let surface unmapped, so a later widening of
/// `violatesVersionLocaleUniqueIndex`'s match can't silently turn an unrelated failure into a 409.
public class UnrelatedConstraintTermsAndConditionsRepository extends TermsAndConditionsRepository {

    static final String UNRELATED_CONSTRAINT_NAME = "some_other_unrelated_constraint";

    @Override
    public void persistAndFlush(TermsAndConditions entity) {
        throw new PersistenceException(
                new ConstraintViolationException("simulated unrelated constraint violation",
                        new SQLException("simulated"), UNRELATED_CONSTRAINT_NAME));
    }
}
