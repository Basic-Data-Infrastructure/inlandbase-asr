package org.bdinetwork.asr;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.stream.Collectors;

import org.eclipse.microprofile.openapi.annotations.media.Schema;

import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;

/// The schema names production types ask for, read from the types rather than from the published spec.
///
/// @apiNote The spec cannot show the two cases this exists for. A type that is really called `OAuth2` looks the same
///          there as a generator-numbered copy of `OAuth`. Two types pinned to one name leave a single entry behind,
///          because the generator keeps one definition and silently drops the other.
/// @param pinByType   the explicit class-level `@Schema(name = ...)` of each type that has one, keyed by type name
/// @param simpleNames the simple name of every type, which is the name the generator uses when nothing is pinned
record DeclaredSchemaNames(Map<String, String> pinByType, Set<String> simpleNames) {

    /// Sorted copies, so that every report this produces lists its types in a stable order.
    DeclaredSchemaNames {
        pinByType = new TreeMap<>(pinByType);
        simpleNames = new TreeSet<>(simpleNames);
    }

    /// Every production type in the packages the architecture tests analyse, tests excluded.
    static DeclaredSchemaNames ofProductionCode() {
        return of(new ClassFileImporter().withImportOption(ImportOption.Predefined.DO_NOT_INCLUDE_TESTS)
                .importPackages("org.bdinetwork", "nl.ctn"));
    }

    static DeclaredSchemaNames of(JavaClasses classes) {
        Map<String, String> pinByType = new TreeMap<>();
        Set<String> simpleNames = new TreeSet<>();
        for (JavaClass type : classes) {
            if (type.isAnonymousClass() || type.isLocalClass()) {
                continue;
            }
            simpleNames.add(type.getSimpleName());
            type.tryGetAnnotationOfType(Schema.class)
                    .map(Schema::name)
                    .filter(name -> !name.isBlank())
                    .ifPresent(name -> pinByType.put(type.getName(), name));
        }
        return new DeclaredSchemaNames(pinByType, simpleNames);
    }

    /// @return every name some type asks for; a published name in this set is a real name, not a generator's number
    Set<String> names() {
        Set<String> names = new TreeSet<>(simpleNames);
        names.addAll(pinByType.values());
        return names;
    }

    /// @return each pinned name that more than one type is pinned to, with those types, sorted
    Map<String, List<String>> sharedPins() {
        return pinByType.entrySet().stream()
                .collect(Collectors.groupingBy(Map.Entry::getValue, TreeMap::new,
                        Collectors.mapping(Map.Entry::getKey, Collectors.toList())))
                .entrySet().stream()
                .filter(entry -> entry.getValue().size() > 1)
                .collect(Collectors.toMap(Map.Entry::getKey, Map.Entry::getValue, (first, second) -> first,
                        TreeMap::new));
    }
}
