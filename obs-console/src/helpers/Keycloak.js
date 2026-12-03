import Keycloak from "keycloak-js";
import { getConfig } from "../config";

const config = getConfig();
const keycloakInstance = new Keycloak({
      url: config.keycloakUrl,
      realm: config.keycloakRealm,
      clientId: config.keycloakClientId,
    });

export default keycloakInstance;