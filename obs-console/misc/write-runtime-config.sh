#!/bin/sh
# Writes the console's runtime configuration (/config.js) from the container environment, then
# starts nginx. Set by the Deployment (from keycloak-route-ca-secret): OBS_API_URL, KEYCLOAK_URL;
# optional KEYCLOAK_REALM (default csa) and KEYCLOAK_CLIENT_ID (default webauth).
set -eu

: "${OBS_API_URL:?OBS_API_URL is required (orchestrator URL)}"
: "${KEYCLOAK_URL:?KEYCLOAK_URL is required (Keycloak base URL)}"
KEYCLOAK_REALM="${KEYCLOAK_REALM:-csa}"
KEYCLOAK_CLIENT_ID="${KEYCLOAK_CLIENT_ID:-webauth}"

# JSON string escaping for the characters that can break the literal.
json() { printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'; }

TARGET="${CONFIG_TARGET:-/opt/app-root/src/config.js}"
cat > "${TARGET}.tmp" <<CONFIG
window.__OBS_CONFIG__ = {
  "apiUrl": "$(json "$OBS_API_URL")",
  "keycloakUrl": "$(json "$KEYCLOAK_URL")",
  "keycloakRealm": "$(json "$KEYCLOAK_REALM")",
  "keycloakClientId": "$(json "$KEYCLOAK_CLIENT_ID")"
};
CONFIG
mv "${TARGET}.tmp" "$TARGET"
echo "Runtime configuration written to $TARGET (API ${OBS_API_URL}, Keycloak ${KEYCLOAK_URL}/realms/${KEYCLOAK_REALM})"

[ "$#" -gt 0 ] && exec "$@"
exit 0
