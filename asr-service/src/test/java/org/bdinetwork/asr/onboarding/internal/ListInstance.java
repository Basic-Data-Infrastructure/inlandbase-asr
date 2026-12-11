package org.bdinetwork.asr.onboarding.internal;

import java.lang.annotation.Annotation;
import java.util.Iterator;
import java.util.List;

import jakarta.enterprise.inject.Instance;
import jakarta.enterprise.util.TypeLiteral;

/// A test stand-in for a CDI [Instance] that resolves to a fixed list of beans, so an enricher's gated steps can be
/// composed present or absent without a container.
final class ListInstance<T> implements Instance<T> {

    private final List<T> beans;

    private ListInstance(List<T> beans) {
        this.beans = List.copyOf(beans);
    }

    /// Returns an instance resolving to no bean, as for a step whose credential is not configured.
    static <T> ListInstance<T> absent() {
        return new ListInstance<>(List.of());
    }

    /// Returns an instance resolving to `bean`.
    static <T> ListInstance<T> of(T bean) {
        return new ListInstance<>(List.of(bean));
    }

    @Override
    public T get() {
        return beans.getFirst();
    }

    @Override
    public Iterator<T> iterator() {
        return beans.iterator();
    }

    @Override
    public Instance<T> select(Annotation... qualifiers) {
        throw new UnsupportedOperationException("select");
    }

    @Override
    public <U extends T> Instance<U> select(Class<U> subtype, Annotation... qualifiers) {
        throw new UnsupportedOperationException("select");
    }

    @Override
    public <U extends T> Instance<U> select(TypeLiteral<U> subtype, Annotation... qualifiers) {
        throw new UnsupportedOperationException("select");
    }

    @Override
    public boolean isUnsatisfied() {
        return beans.isEmpty();
    }

    @Override
    public boolean isAmbiguous() {
        return beans.size() > 1;
    }

    @Override
    public void destroy(T instance) {
        // Nothing to destroy: the beans are plain objects.
    }

    @Override
    public Handle<T> getHandle() {
        throw new UnsupportedOperationException("getHandle");
    }

    @Override
    public Iterable<? extends Handle<T>> handles() {
        throw new UnsupportedOperationException("handles");
    }
}
