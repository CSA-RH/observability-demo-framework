"use strict";

// Validation and defaults for PUT /config and POST /work (obs-clients/contract/agent-api.yaml).

const AGENT_NAME = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;
const ROUTING = ["all", "random", "round-robin", "weighted"];
const FAULTS = ["none", "hang", "error"];

class ValidationError extends Error {}

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function onlyKeys(object, allowed, where) {
    const extra = Object.keys(object).filter((key) => !allowed.includes(key));
    if (extra.length > 0) {
        throw new ValidationError(`${where}: unknown field(s) ${extra.join(", ")}`);
    }
}

function integer(value, fallback, min, max, where) {
    if (value === undefined) return fallback;
    if (!Number.isInteger(value) || value < min || value > max) {
        throw new ValidationError(`${where} must be an integer between ${min} and ${max}`);
    }
    return value;
}

function oneOf(value, fallback, allowed, where) {
    if (value === undefined) return fallback;
    if (!allowed.includes(value)) {
        throw new ValidationError(`${where} must be one of ${allowed.join(", ")}`);
    }
    return value;
}

function parseDownstream(value) {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.length > 20) {
        throw new ValidationError("downstream must be a list of at most 20 peers");
    }
    return value.map((peer, index) => {
        const where = `downstream[${index}]`;
        if (!isObject(peer)) throw new ValidationError(`${where} must be an object`);
        onlyKeys(peer, ["name", "weight"], where);
        if (typeof peer.name !== "string" || peer.name.length > 63 || !AGENT_NAME.test(peer.name)) {
            throw new ValidationError(`${where}.name must be a Service name of this namespace (RFC 1123 label)`);
        }
        return { name: peer.name, weight: integer(peer.weight, 1, 1, 100, `${where}.weight`) };
    });
}

function parseBehavior(value) {
    const behavior = value === undefined ? {} : value;
    if (!isObject(behavior)) throw new ValidationError("behavior must be an object");
    onlyKeys(behavior, ["latencyMs", "errorRate", "fault"], "behavior");

    const latency = behavior.latencyMs === undefined ? {} : behavior.latencyMs;
    if (!isObject(latency)) throw new ValidationError("behavior.latencyMs must be an object");
    onlyKeys(latency, ["min", "max"], "behavior.latencyMs");
    const min = integer(latency.min, 0, 0, 10000, "behavior.latencyMs.min");
    const max = integer(latency.max, 0, 0, 10000, "behavior.latencyMs.max");
    if (max < min) throw new ValidationError("behavior.latencyMs.max must be >= min");

    let errorRate = 0;
    if (behavior.errorRate !== undefined) {
        errorRate = behavior.errorRate;
        if (typeof errorRate !== "number" || !(errorRate >= 0 && errorRate <= 1)) {
            throw new ValidationError("behavior.errorRate must be a number between 0 and 1");
        }
    }

    return {
        latencyMs: { min, max },
        errorRate,
        fault: oneOf(behavior.fault, "none", FAULTS, "behavior.fault"),
    };
}

/** A complete AgentConfig, defaults filled in. Throws ValidationError. */
function parseConfig(body) {
    if (!isObject(body)) throw new ValidationError("the configuration must be a JSON object");
    onlyKeys(body, ["generation", "downstream", "routing", "behavior"], "config");
    return {
        generation: integer(body.generation, 0, 0, Number.MAX_SAFE_INTEGER, "generation"),
        downstream: parseDownstream(body.downstream),
        routing: oneOf(body.routing, "all", ROUTING, "routing"),
        behavior: parseBehavior(body.behavior),
    };
}

/** A WorkRequest with defaults (requestId stays undefined when missing). Throws ValidationError. */
function parseWorkRequest(body) {
    const request = body === undefined ? {} : body;
    if (!isObject(request)) throw new ValidationError("the work request must be a JSON object");
    if (request.requestId !== undefined && typeof request.requestId !== "string") {
        throw new ValidationError("requestId must be a string");
    }
    return {
        requestId: request.requestId,
        ttl: integer(request.ttl, 5, 0, 10, "ttl"),
        timeoutMs: integer(request.timeoutMs, 5000, 100, 30000, "timeoutMs"),
        payload: request.payload,
    };
}

/** A LoadRequest with defaults. Throws ValidationError. */
function parseLoadRequest(body) {
    if (!isObject(body)) throw new ValidationError("the load request must be a JSON object");
    const { rate } = body;
    if (typeof rate !== "number" || !(rate > 0 && rate <= 50)) {
        throw new ValidationError("rate must be a number of requests per second, above 0 and at most 50");
    }
    if (body.durationSeconds === undefined) throw new ValidationError("durationSeconds is required");
    return {
        rate,
        durationSeconds: integer(body.durationSeconds, undefined, 1, 600, "durationSeconds"),
        ttl: integer(body.ttl, 5, 0, 10, "ttl"),
        timeoutMs: integer(body.timeoutMs, 5000, 100, 30000, "timeoutMs"),
    };
}

module.exports = { ValidationError, parseConfig, parseWorkRequest, parseLoadRequest };
