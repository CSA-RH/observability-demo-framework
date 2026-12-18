"use strict";

// POST /work: latency, faults, error rate, downstream calls and the compound result.

const crypto = require("crypto");
const axios = require("axios");
const { trace } = require("@opentelemetry/api");

const AGENT_PORT = 8080;
const BUDGET_MARGIN_MS = 100;  // kept back from the remaining budget for each downstream call
const MIN_DOWNSTREAM_TIMEOUT_MS = 100;  // smallest timeoutMs a WorkRequest accepts
const TRACEPARENT = /^[\da-f]{2}-([\da-f]{32})-[\da-f]{16}-[\da-f]{2}$/;
const ZERO_TRACE = "0".repeat(32);
const OK_STATUSES = new Set(["ok", "ttl-exceeded"]);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function traceIdOf(traceparent) {
    const match = typeof traceparent === "string" && TRACEPARENT.exec(traceparent.trim());
    if (match && match[1] !== ZERO_TRACE) return match[1];
    const active = trace.getActiveSpan()?.spanContext().traceId;
    return active && active !== ZERO_TRACE ? active : "";
}

/** HTTP status for a result tree: 500 own failure, 502 failure below, 200 otherwise. */
function httpStatus(result) {
    if (!OK_STATUSES.has(result.status)) return 500;
    const healthy = (hop) => OK_STATUSES.has(hop.status) && hop.hops.every(healthy);
    return result.hops.every(healthy) ? 200 : 502;
}

const looksLikeResult = (body) =>
    body !== null && typeof body === "object" && typeof body.node === "string"
    && typeof body.status === "string" && Array.isArray(body.hops);

/** Calls one peer's /work; always resolves to a WorkResult (filled in by the caller on failure). */
async function callPeer(peer, request, timeoutMs) {
    const started = performance.now();
    const failed = (status, error) => ({
        requestId: request.requestId, traceId: request.traceId, node: peer.name, status,
        durationMs: Math.round(performance.now() - started), error, hops: [],
    });
    try {
        const response = await axios.post(
            `http://${peer.name}:${AGENT_PORT}/work`,
            { requestId: request.requestId, ttl: request.ttl, timeoutMs, payload: request.payload },
            { timeout: timeoutMs, validateStatus: () => true },
        );
        if (looksLikeResult(response.data)) return response.data;
        return failed("error", `HTTP ${response.status} without a work result`);
    } catch (error) {
        if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT") {
            return failed("timeout", `no answer within ${timeoutMs} ms`);
        }
        return failed("unreachable", error.code || error.message);
    }
}

/**
 * Creates the /work handler logic. `state()` returns the current {config, select}; `metrics` has
 * work(status, seconds) and downstream(peer, status). Returns async (request, traceparent) =>
 * WorkResult.
 */
function createWorker({ name, runtime, state, metrics, logger, random = Math.random, call = callPeer }) {
    return async function work(input, traceparent) {
        const started = performance.now();
        const deadline = started + input.timeoutMs;
        const { config, select } = state();  // a config change mid-request applies to the next one
        const request = { ...input, requestId: input.requestId || crypto.randomUUID(), traceId: traceIdOf(traceparent) };
        const result = { requestId: request.requestId, traceId: request.traceId, node: name, runtime, status: "ok", hops: [] };
        const { latencyMs, errorRate, fault } = config.behavior;

        const latency = latencyMs.min + Math.floor(random() * (latencyMs.max - latencyMs.min + 1));
        if (latency > 0) await sleep(latency);

        if (fault === "hang") {
            await sleep(input.timeoutMs + 1000);
            result.status = "timeout";
            result.error = "injected fault: hang";
        } else if (fault === "error") {
            result.status = "error";
            result.error = "injected fault: error";
        } else if (errorRate > 0 && random() < errorRate) {
            result.status = "error";
            result.error = `injected error (errorRate ${errorRate})`;
        } else if (config.downstream.length > 0) {
            if (request.ttl === 0) {
                result.status = "ttl-exceeded";
            } else {
                const remaining = Math.floor(deadline - performance.now() - BUDGET_MARGIN_MS);
                const downstream = { ...request, ttl: request.ttl - 1 };
                result.hops = await Promise.all(select().map((peer) =>
                    remaining < MIN_DOWNSTREAM_TIMEOUT_MS
                        ? { requestId: request.requestId, traceId: request.traceId, node: peer.name,
                            status: "timeout", durationMs: 0, error: "no time budget left", hops: [] }
                        : call(peer, downstream, remaining)));
                for (const hop of result.hops) metrics.downstream(hop.node, hop.status);
            }
        }

        result.durationMs = Math.round(performance.now() - started);
        metrics.work(result.status, result.durationMs / 1000);
        logger.info({ requestId: result.requestId, node: name, status: result.status,
                      durationMs: result.durationMs, hops: result.hops.map((h) => `${h.node}:${h.status}`) },
                    `work ${result.status}`);
        return result;
    };
}

module.exports = { createWorker, callPeer, httpStatus, traceIdOf, AGENT_PORT };
