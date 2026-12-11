package org.bdinetwork.asr;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;

import org.jboss.logging.Logger;

import io.quarkus.runtime.StartupEvent;

/// Logs the local development endpoints once the service has started.
@ApplicationScoped
public class LifecycleListener {

    private static final Logger LOGGER = Logger.getLogger(LifecycleListener.class);

    void onStart(@Observes StartupEvent ev) {
        LOGGER.info("=================================================================================");
        LOGGER.info("ASR SERVICE IS UP AND RUNNING");
        LOGGER.info("=================================================================================");
        LOGGER.info("Local API:             http://localhost:8181");
        LOGGER.info("Management/Swagger:    http://localhost:9191/q/swagger-ui");
        LOGGER.info("Keycloak:              http://localhost:8888");
        LOGGER.info("Mailpit UI:            http://localhost:8025");
        LOGGER.info("Database:              Connect via Quarkus Dev UI (http://localhost:8181/q/dev)");
        LOGGER.info("");
        LOGGER.info("NOTE: The portals are served by their own modules, each started separately:");
        LOGGER.info("      cd asr-participant-portal && ./mvnw quarkus:dev  ->  http://localhost:8081");
        LOGGER.info("      cd asr-admin-portal && ./mvnw quarkus:dev        ->  http://localhost:8082");
        LOGGER.info("=================================================================================");
    }
}
