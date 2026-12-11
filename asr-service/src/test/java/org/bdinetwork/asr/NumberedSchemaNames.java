package org.bdinetwork.asr;

import java.util.Set;
import java.util.TreeSet;

/// Finds the schema names a generator invented to keep two same-named types apart: a published name that is another
/// published name followed by digits (`Status` and `Status1`), and that no type asks for.
///
/// @apiNote Such a number is assigned by scan order, so an unrelated type appearing or disappearing silently renames the
///          schema every client generates its types from. A name that merely ends in digits (`Sha256`) is not reported,
///          because no shorter published name it extends exists. Every split of the trailing digits is tried, so
///          `Sha2561` is reported when `Sha256` is published. A name some type declares (a class called `OAuth2` next to
///          one called `OAuth`) is the type's own name, not a number, and is never reported.
final class NumberedSchemaNames {

    private NumberedSchemaNames() {
    }

    /// @param published the component schema names in the spec
    /// @param declared  the names types ask for, by simple name or explicit pin ([DeclaredSchemaNames#names()])
    /// @return every name in `published` that is another published name plus a digit suffix and that no type
    ///         declares, sorted
    static Set<String> in(Set<String> published, Set<String> declared) {
        Set<String> numbered = new TreeSet<>();
        for (String name : published) {
            if (!declared.contains(name) && extendsAnotherPublishedName(name, published)) {
                numbered.add(name);
            }
        }
        return numbered;
    }

    private static boolean extendsAnotherPublishedName(String name, Set<String> published) {
        int end = name.length();
        while (end > 1 && Character.isDigit(name.charAt(end - 1))) {
            end--;
            if (published.contains(name.substring(0, end))) {
                return true;
            }
        }
        return false;
    }
}
