// Runtime configuration of the console.
//
// In the container image, /config.js is written at start-up from the Deployment's environment
// (misc/write-runtime-config.sh) and sets window.__OBS_CONFIG__, so one image works on any
// cluster. In local development (`npm start`) public/config.js leaves it empty and the Vite
// variables from the .env files are used instead.

function runtime() {
    return (typeof window !== 'undefined' && window.__OBS_CONFIG__) || {};
}

function pick(runtimeValue, buildValue) {
    return runtimeValue ? runtimeValue : buildValue;
}

export function getConfig() {
    const rt = runtime();
    const env = import.meta.env;
    return {
        apiUrl: pick(rt.apiUrl, env.VITE_OBSERVABILITY_DEMO_API),
        keycloakUrl: pick(rt.keycloakUrl, env.VITE_KEYCLOAK_URL),
        keycloakRealm: pick(rt.keycloakRealm, env.VITE_KEYCLOAK_REALM) || 'csa',
        keycloakClientId: pick(rt.keycloakClientId, env.VITE_KEYCLOAK_CLIENT_ID) || 'webauth',
    };
}
