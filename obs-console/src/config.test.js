import { afterEach, describe, expect, it } from 'vitest';
import { getConfig } from './config';

describe('runtime configuration', () => {
    afterEach(() => {
        delete window.__OBS_CONFIG__;
    });

    it('uses /config.js values when the container wrote them', () => {
        window.__OBS_CONFIG__ = {
            apiUrl: 'https://obs-orchestrator-obs-lab.apps.cluster.example',
            keycloakUrl: 'https://oauth-obs-idp.apps.cluster.example',
            keycloakRealm: 'lab',
            keycloakClientId: 'console',
        };
        expect(getConfig()).toEqual({
            apiUrl: 'https://obs-orchestrator-obs-lab.apps.cluster.example',
            keycloakUrl: 'https://oauth-obs-idp.apps.cluster.example',
            keycloakRealm: 'lab',
            keycloakClientId: 'console',
        });
    });

    it('falls back to the Vite variables in local development (empty /config.js)', () => {
        window.__OBS_CONFIG__ = {};
        // vite.config test.env
        expect(getConfig()).toEqual({
            apiUrl: 'https://obs-orchestrator.apps.example.com',
            keycloakUrl: 'https://keycloak.apps.example.com',
            keycloakRealm: 'csa',
            keycloakClientId: 'webauth',
        });
    });

    it('falls back per key and when /config.js is missing', () => {
        window.__OBS_CONFIG__ = { apiUrl: 'https://api.runtime.example', keycloakUrl: '' };
        expect(getConfig().apiUrl).toBe('https://api.runtime.example');
        expect(getConfig().keycloakUrl).toBe('https://keycloak.apps.example.com');
        delete window.__OBS_CONFIG__;
        expect(getConfig().apiUrl).toBe('https://obs-orchestrator.apps.example.com');
    });
});
