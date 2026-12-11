package org.bdinetwork.asr.attribute;

import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.util.Set;
import java.util.TreeSet;

import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaField;
import com.tngtech.archunit.core.domain.JavaModifier;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;

/// The evidence types this code base publishes, derived reflectively rather than copied from a ticket or a TDR: every
/// [EvidenceTypes] public static `String` constant, plus every `EVIDENCE_TYPE` constant a class under
/// `org.bdinetwork.marketplace` publishes — the rule [EvidenceTypes]' own Javadoc states for where a type's constant
/// lives. A marketplace module writing several types publishes them together on a class named `…EvidenceTypes`, and
/// every public static `String` constant on such a class counts too.
public final class DeclaredEvidenceTypes {

    private static final String EVIDENCE_TYPES_CLASS_SUFFIX = "EvidenceTypes";

    private DeclaredEvidenceTypes() {
    }

    /// Returns every published evidence type, sorted.
    public static Set<String> all() {
        var types = new TreeSet<String>();
        for (Field field : EvidenceTypes.class.getDeclaredFields()) {
            if (isPublicStaticStringConstant(field)) {
                types.add(readConstant(field));
            }
        }
        var marketplaceClasses = new ClassFileImporter().withImportOption(ImportOption.Predefined.DO_NOT_INCLUDE_TESTS)
                .importPackages("org.bdinetwork.marketplace");
        for (JavaClass javaClass : marketplaceClasses) {
            if (javaClass.getSimpleName().endsWith(EVIDENCE_TYPES_CLASS_SUFFIX)) {
                for (Field field : javaClass.reflect().getDeclaredFields()) {
                    if (isPublicStaticStringConstant(field)) {
                        types.add(readConstant(field));
                    }
                }
            }
            for (JavaField javaField : javaClass.getFields()) {
                if ("EVIDENCE_TYPE".equals(javaField.getName())
                        && javaField.getModifiers().contains(JavaModifier.STATIC)) {
                    try {
                        var reflected = javaClass.reflect().getDeclaredField("EVIDENCE_TYPE");
                        if (isPublicStaticStringConstant(reflected)) {
                            types.add(readConstant(reflected));
                        }
                    } catch (NoSuchFieldException e) {
                        throw new IllegalStateException(e);
                    }
                }
            }
        }
        return types;
    }

    private static boolean isPublicStaticStringConstant(Field field) {
        return field.getType() == String.class && Modifier.isPublic(field.getModifiers())
                && Modifier.isStatic(field.getModifiers());
    }

    private static String readConstant(Field field) {
        try {
            return (String) field.get(null);
        } catch (IllegalAccessException e) {
            throw new IllegalStateException(e);
        }
    }
}
