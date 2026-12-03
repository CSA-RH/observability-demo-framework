import { getConfig } from './config';

export const MASTER_API_ADDRESS = getConfig().apiUrl;


function getClusterSuffix() {  
  const parsedUrl = new URL(MASTER_API_ADDRESS);
  const hostname = parsedUrl.hostname;
  const firstDotIndex = hostname.indexOf('.');
  if (firstDotIndex !== -1) {
    return hostname.substring(firstDotIndex);
  }
  return null; 
}

export function getInfoUrl() {
    return `${MASTER_API_ADDRESS}/api/v1/escotilla`
}

export function getSimulationUrl(userId) {
    return `${MASTER_API_ADDRESS}/api/v1/users/${userId}/simulation`
}

export function getKickUrl(userId, agentId) {
    return `${MASTER_API_ADDRESS}/api/v1/users/${userId}/simulation/kick/${agentId}`
}

export function getAgentsMetricsUrl(userId) {
    return `${MASTER_API_ADDRESS}/api/v1/users/${userId}/simulation/metrics`
}

export function getClusterAlertDefinitionUrl(userId, alertId) {
    return `${MASTER_API_ADDRESS}/api/v1/users/${userId}/simulation/alerts` + (alertId ? "/" + alertId: "")
}

export function getUserListUrl() {
    return `${MASTER_API_ADDRESS}/api/v1/users`
}

export function getOperationUrl(operationId) {
    return `${MASTER_API_ADDRESS}/api/v1/operations/${operationId}`
}

const OPERATION_STATUS_LABELS = {
    pending: 'Queued',
    running: 'In progress',
    succeeded: 'Completed',
    failed: 'Failed',
};

export function getOperationStatusLabel(status) {
    return OPERATION_STATUS_LABELS[status] || status;
}

export async function pollOperation(
    operationId,
    tokenOrKeycloak,
    { intervalMs = 2000, timeoutMs = 600000, onProgress } = {},
) {
    const startedAt = Date.now();

    const resolveAuthHeader = async () => {
        if (tokenOrKeycloak && typeof tokenOrKeycloak.updateToken === 'function') {
            await tokenOrKeycloak.updateToken(30);
            return `Bearer ${tokenOrKeycloak.token}`;
        }
        const token = typeof tokenOrKeycloak === 'string' ? tokenOrKeycloak : tokenOrKeycloak?.token;
        return `Bearer ${token}`;
    };

    while (Date.now() - startedAt < timeoutMs) {
        const response = await fetch(getOperationUrl(operationId), {
            headers: {
                Accept: 'application/json',
                Authorization: await resolveAuthHeader(),
            },
        });

        if (response.status === 404) {
            throw new Error('Operation not found');
        }
        if (!response.ok) {
            throw new Error(`Failed to fetch operation status (${response.status})`);
        }

        const operation = await response.json();
        if (onProgress) {
            onProgress(operation);
        }
        if (operation.status === 'succeeded') {
            return operation;
        }
        if (operation.status === 'failed') {
            throw new Error(operation.error || 'Operation failed');
        }

        await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }

    throw new Error('Operation timed out');
}

//Root console address
export let globalRootConsole = 'N/A';

export const setGlobalRootConsole = (newValue) => {
    globalRootConsole = newValue;
};

//Current namespace
export let globalCurrentNamespace = "N/A"

export const setglobalCurrentNamespace = (newValue) => {
    globalCurrentNamespace = newValue;
};

//User namespaces are `<prefix><username>`; the prefix comes from the API (/escotilla).
export let globalUserNamespacePrefix = "";

export const setGlobalUserNamespacePrefix = (newValue) => {
    globalUserNamespacePrefix = newValue ?? "";
};

export function getUserNamespace(userId) {
    return `${globalUserNamespacePrefix}${userId}`;
}

export function getPodAddress(podName, userId) {
    return `${globalRootConsole}/k8s/ns/${getUserNamespace(userId)}/pods/${podName}`;
}

export function getPodsFromDeployment(deploymentName, userId){
    return `${globalRootConsole}/k8s/ns/${getUserNamespace(userId)}/deployments/${deploymentName}/pods`;
}

export function getPodLogsAddress(podName, userId) {
    return getPodAddress(podName, userId) + "/logs"
}

export function getAlertRulesAddress() {
    return globalRootConsole + "/monitoring/alertrules?rowFilter-alerting-rule-source=user"
}

// Monitoring types a simulation can use. `user-workload` needs user workload monitoring enabled
// in openshift-monitoring/cluster-monitoring-config.
export const MONITORING_TYPES = [
    { value: "coo", label: "COO (MonitoringStack in the user namespace)" },
    { value: "user-workload", label: "User workload monitoring (platform Prometheus)" },
];
export const DEFAULT_MONITORING_TYPE = "coo";

export function getObserveLinkForMetric(metric, job, username, monitoringType) {
    if (monitoringType == "user-workload"){
        return `${globalRootConsole}/monitoring/query-browser?query0=${metric}%7Bjob%3D"${job}"%7D`
    }
    if (monitoringType == "coo") {
        const prometheus = getPrometheusRoute(username);
        return prometheus === "#" ? "#" : `${prometheus}/query?g0.expr=${metric}%7Bjob%3D"${job}"%7D&g0.tab=graph`
    }
    return "#"
}

export function getRoleMappings() {
    return [
        {
            role: "customer",
            image: "obs-client-node:latest",
            drawing: "logo-customer.svg"
        },
        {
            role: "waiter",
            image: "obs-client-dotnet:latest",
            drawing: "logo-waiter.svg"
        },
        {
            role: "cook",
            image: "obs-client-node:latest",
            drawing: "logo-cook.svg"
        }
    ];
}

// The per-user COO Prometheus route lives on the cluster's apps domain, taken from the API URL.
// Unknown (API on localhost in local development): no link.
export function getPrometheusRoute(username) {
    const clusterSuffix = getClusterSuffix();
    if (!clusterSuffix) {
        return "#";
    }
    return `https://prometheus-${username}-${getUserNamespace(username)}${clusterSuffix}`
}

export function getNamesPool() {
    return [
        "duda",
        "sandro",
        "isco",
        "santa-cruz",
        "salva",
        "roteta",
        "koke",
        "weligton",
        "cazorla",
        "nacho",
        "fornals",
        "van-nistelrooy",
        "musampa",
        "rufete",
        "apono",
        "rosales",
        "valcarce",
        "gamez",
        "maresca",
        "baptista",
        "amrabat",
        "charles",
        "joaquin",
        "samuel-garcia",
        "eliseu",
        "kameni",
        "camacho",
        "willy-caballero",
        "migueli",
        "antonio-hidalgo",
        "pepillo",
        "basti",
        "josemi",
        "monreal",
        "quino",
        "juanmi",
        "nacho-perez",            
        "manolo-reina",
        "pellicer",
        "jaro",
        "makanaky",
        "toulalan",
        "antonio-benitez",
        "adrian",
        "dario-silva",
        "movilla",
        "antonito", 
        "fleitas", 
        "guerini",
        "castronovo",
        "usuriaga",
        "paquito",
        "alvarez",
        "bernardi",
        "americo",
        "montero",
        "arias",
        "arles",
        "aido",
        "viberti",
        "vilanova",
        "varela",
        "rodriguez",
        "cantaruti",
        "cabral",
        "roldan",
        "canabal",
        "bazan",
        "deusto",
        "goroechea",
        "peribaldo",
        "pineda",
        "husillos",
        "jantunen",
        "bonacic",
        "lauridsen",
        "pons",
        "martinez",
        "borreda",
        "munoz-perez",
        "soriano", 
        "contreras",
        "elder", 
        "goitia",
        "conejo"
    ];
}

export const USERNAME_MIN_LENGTH = 3;
const USERNAME_MAX_LENGTH = 63;
const USERNAME_LABEL_REGEX = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;

export function isValidK8sName(name) {
    const DNS_SUBDOMAIN_NAME_REGEX = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?(\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*$/;
    const MAX_LENGTH = 253; // Maximum length for DNS Subdomain Names

    if (!name || name.length > MAX_LENGTH) {
        return false;
    }

    return DNS_SUBDOMAIN_NAME_REGEX.test(name);
}

// Realm role of lab administrators; the orchestrator enforces the same one (`ADMIN_ROLE`).
export const ADMIN_ROLE = "obs-admin";

export function hasRealmRole(keycloak, role) {
    return keycloak?.realmAccess?.roles?.includes(role) ?? false;
}

export function isAdmin(keycloak) {
    return hasRealmRole(keycloak, ADMIN_ROLE);
}

// Same list as the orchestrator (`validators.RESERVED_USERNAMES`).
export const RESERVED_USERNAMES = ["admin", "cluster-admin"];

export function isValidUsername(name) {
    return getUsernameValidationError(name) === null;
}

export function getUsernameValidationError(name) {
    if (!name || name.trim() === "") {
        return "Username cannot be empty.";
    }

    if (name.length < USERNAME_MIN_LENGTH) {
        return `Username must be at least ${USERNAME_MIN_LENGTH} characters.`;
    }

    if (name.length > USERNAME_MAX_LENGTH) {
        return `Username must be at most ${USERNAME_MAX_LENGTH} characters.`;
    }

    if (!USERNAME_LABEL_REGEX.test(name)) {
        return "Username must be a valid DNS label (lowercase letters, numbers, hyphens; cannot start or end with a hyphen).";
    }

    if (RESERVED_USERNAMES.includes(name)) {
        return `Username ${name} is reserved.`;
    }

    return null;
}

// src/utils/PasswordGeneratorUtil.js

/**
 * Generates a cryptographically secure random password.
 * @param {number} length - The desired password length.
 * @param {Object} options - Character set options.
 * @param {boolean} [options.upper=true] - Include uppercase letters.
 * @param {boolean} [options.lower=true] - Include lowercase letters.
 * @param {boolean} [options.numbers=true] - Include numbers.
 * @param {boolean} [options.symbols=false] - Include special symbols.
 * @returns {string} The generated password.
 */
export function generateRandomPassword(length = 16, options = {}) {
  const {
    upper = true,
    lower = true,
    numbers = true,
    symbols = false,
  } = options;

  const lowerChars = 'abcdefghijklmnopqrstuvwxyz';
  const upperChars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const numberChars = '0123456789';
  const symbolChars = '!@#$%^&*()_+=-[]{}|;:,.<>?';

  let allChars = '';
  const requiredChars = [];

  // 1. Build the character pool and ensure at least one of each selected type is included
  if (lower) {
    allChars += lowerChars;
    requiredChars.push(lowerChars[Math.floor(Math.random() * lowerChars.length)]);
  }
  if (upper) {
    allChars += upperChars;
    requiredChars.push(upperChars[Math.floor(Math.random() * upperChars.length)]);
  }
  if (numbers) {
    allChars += numberChars;
    requiredChars.push(numberChars[Math.floor(Math.random() * numberChars.length)]);
  }
  if (symbols) {
    allChars += symbolChars;
    requiredChars.push(symbolChars[Math.floor(Math.random() * symbolChars.length)]);
  }

  // Handle case where no options are selected
  if (allChars.length === 0) {
    return ''; 
  }

  // 2. Fill the remaining length randomly from the full character pool
  const remainingLength = length - requiredChars.length;
  let randomChars = '';

  // Use crypto API for secure randomness
  const randomArray = new Uint32Array(remainingLength);
  window.crypto.getRandomValues(randomArray);

  for (let i = 0; i < remainingLength; i++) {
    const randomIndex = randomArray[i] % allChars.length;
    randomChars += allChars[randomIndex];
  }

  // 3. Combine required and random characters
  let passwordArray = [...requiredChars, ...randomChars.split('')];

  // 4. Securely shuffle the password array to prevent predictable patterns
  for (let i = passwordArray.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [passwordArray[i], passwordArray[j]] = [passwordArray[j], passwordArray[i]];
  }

  return passwordArray.join('');
}