package org.bdinetwork.asrparticipantportal;

import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.PATCH;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;

import com.tngtech.archunit.lang.syntax.elements.GivenMethodsConjunction;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.methods;

/// Shared ArchUnit predicates and rules for REST endpoints in asr-participant-portal.
public class RestArchRules {

    public static GivenMethodsConjunction restEndpoints() {
        return methods().that().areAnnotatedWith(GET.class).or().areAnnotatedWith(POST.class).or()
                .areAnnotatedWith(PUT.class).or().areAnnotatedWith(DELETE.class).or().areAnnotatedWith(PATCH.class)
                .and().areDeclaredInClassesThat().areNotInterfaces().and()
                .areDeclaredInClassesThat().haveSimpleNameNotEndingWith("TestResource");
    }
}
