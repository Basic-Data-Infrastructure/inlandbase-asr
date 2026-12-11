// A test source that builds a Keycloak path by concatenation; no table row covers it.
class ConcatRead {
    static String file(String env) {
        return "../infrastructure/azure-cluster/envs/" + env + "/keycloak/new.json";
    }
}
