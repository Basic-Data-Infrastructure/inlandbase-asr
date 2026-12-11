package org.bdinetwork.asr.onboarding;

import java.lang.reflect.GenericArrayType;
import java.lang.reflect.ParameterizedType;
import java.lang.reflect.Type;
import java.lang.reflect.TypeVariable;
import java.lang.reflect.WildcardType;
import java.util.LinkedHashSet;
import java.util.Set;

import jakarta.persistence.Embeddable;
import jakarta.persistence.Entity;
import jakarta.persistence.MappedSuperclass;

import org.bdinetwork.asr.attribute.IdentifierView;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Pins that no persistence type crosses the onboarding SPI through the check view (TDR-CORE-0099): a check that could
/// reach an entity could mutate it, and a check test would need a JPA graph again.
class CheckViewEntityFreeTest {

    @Test
    @DisplayName("no type reachable through CheckView's components is a persistence type")
    void checkView_reachesNoPersistenceType() {
        assertThat(persistenceTypesReachableFrom(CheckView.class)).isEmpty();
    }

    @Test
    @DisplayName("no type reachable through GuardView's components is a persistence type")
    void guardView_reachesNoPersistenceType() {
        assertThat(persistenceTypesReachableFrom(GuardView.class)).isEmpty();
    }

    @Test
    @DisplayName("no type reachable through IdentifierView's components is a persistence type")
    void identifierView_reachesNoPersistenceType() {
        assertThat(persistenceTypesReachableFrom(IdentifierView.class)).isEmpty();
    }

    /// Walks the record components of `root`, through generic type arguments, collections, maps, optionals, arrays and
    /// nested records, and returns every type annotated as an entity, a mapped superclass or an embeddable.
    private static Set<Class<?>> persistenceTypesReachableFrom(Class<?> root) {
        var found = new LinkedHashSet<Class<?>>();
        walk(root, new LinkedHashSet<>(), found);
        return found;
    }

    private static void walk(Type type, Set<Type> visited, Set<Class<?>> found) {
        if (!visited.add(type)) {
            return;
        }
        switch (type) {
        case Class<?> clazz when clazz.isArray() -> walk(clazz.getComponentType(), visited, found);
        case Class<?> clazz -> {
            if (isPersistenceType(clazz)) {
                found.add(clazz);
            }
            if (clazz.isRecord()) {
                for (var component : clazz.getRecordComponents()) {
                    walk(component.getGenericType(), visited, found);
                }
            }
        }
        case ParameterizedType parameterized -> {
            walk(parameterized.getRawType(), visited, found);
            for (var argument : parameterized.getActualTypeArguments()) {
                walk(argument, visited, found);
            }
        }
        case WildcardType wildcard -> {
            for (var bound : wildcard.getUpperBounds()) {
                walk(bound, visited, found);
            }
            for (var bound : wildcard.getLowerBounds()) {
                walk(bound, visited, found);
            }
        }
        case GenericArrayType array -> walk(array.getGenericComponentType(), visited, found);
        case TypeVariable<?> variable -> {
            for (var bound : variable.getBounds()) {
                walk(bound, visited, found);
            }
        }
        default -> throw new IllegalStateException("unexpected type " + type);
        }
    }

    private static boolean isPersistenceType(Class<?> type) {
        return type.isAnnotationPresent(Entity.class) || type.isAnnotationPresent(MappedSuperclass.class)
                || type.isAnnotationPresent(Embeddable.class);
    }
}
