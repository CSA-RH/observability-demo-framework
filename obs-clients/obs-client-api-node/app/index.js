"use strict";

// Observability Lab agent, Node.js runtime. Implements obs-clients/contract/agent-api.yaml.

const express = require("express");
const http = require("http");
const client = require("prom-client");

const { ValidationError, parseConfig, parseWorkRequest, parseLoadRequest } = require("./config");
const { createSelector } = require("./routing");
const { createWorker, httpStatus, AGENT_PORT } = require("./work");
const { createLoadGenerator } = require("./load");

// Pino with TraceId/SpanId in PascalCase (as the .NET agent logs them); the OpenTelemetry pino
// instrumentation injects trace_id/span_id when the agent is auto-instrumented.
const logger = require("pino")({
    formatters: {
        log(object) {
            if (object.trace_id) {
                object.TraceId = object.trace_id;
                delete object.trace_id;
            }
            if (object.span_id) {
                object.SpanId = object.span_id;
                delete object.span_id;
            }
            delete object.trace_flags;
            return object;
        },
    },
});

const CONTRACT_VERSION = "1.0.0";
const RUNTIME = "nodejs";
const CAPABILITIES = ["work", "load", "metrics", "faults.latency", "faults.errors", "faults.hang", "faults.error"];
const PROMETHEUS_PORT = 8081;
const METRIC_ORIGIN = "src";
const METRIC_NAME = /^[a-zA-Z_:][a-zA-Z0-9_:]*$/;
const INTEGER = /^-?\d+$/;

function createApp({ name = process.env.AGENT_NAME || process.env.HOSTNAME || "agent", register = new client.Registry() } = {}) {
    // --- Prometheus metrics (port 8081) ---
    const workTotal = new client.Counter({
        name: "obs_lab_work_total", help: "POST /work handled by this agent, by own status",
        labelNames: ["status"], registers: [register],
    });
    const workDuration = new client.Histogram({
        name: "obs_lab_work_duration_seconds", help: "Duration of POST /work, downstream calls included",
        labelNames: ["status"], registers: [register],
    });
    const downstreamCalls = new client.Counter({
        name: "obs_lab_downstream_calls_total", help: "Calls to downstream peers, by peer and hop status",
        labelNames: ["peer", "status"], registers: [register],
    });
    const gauges = new Map();  // custom gauges: name -> {gauge, value}

    // --- configuration (live) ---
    let config = parseConfig({});
    let select = createSelector(config);

    const work = createWorker({
        name, runtime: RUNTIME, logger,
        state: () => ({ config, select }),
        metrics: {
            work: (status, seconds) => { workTotal.inc({ status }); workDuration.observe({ status }, seconds); },
            downstream: (peer, status) => downstreamCalls.inc({ peer, status }),
        },
    });
    const load = createLoadGenerator({ url: `http://127.0.0.1:${AGENT_PORT}/work`, logger });

    const app = express();
    app.use(express.json());

    app.get("/", (req, res) => res.status(200).send("Observability Lab agent"));

    app.get("/info", (req, res) => res.json({
        name, runtime: RUNTIME, runtimeVersion: process.versions.node, contractVersion: CONTRACT_VERSION,
        capabilities: CAPABILITIES, configGeneration: config.generation,
    }));

    app.get("/config", (req, res) => res.json(config));
    app.put("/config", (req, res) => {
        config = parseConfig(req.body);
        select = createSelector(config);
        logger.info({ config }, "configuration applied");
        res.json(config);
    });

    app.post("/work", async (req, res) => {
        const result = await work(parseWorkRequest(req.body), req.get("traceparent"));
        res.status(httpStatus(result)).json(result);
    });

    app.get("/load", (req, res) => res.json(load.status()));
    app.post("/load", (req, res) => res.status(202).json(load.start(parseLoadRequest(req.body))));
    app.delete("/load", (req, res) => res.json(load.stop()));

    // --- custom gauges ---
    const metricName = (req) => {
        if (!METRIC_NAME.test(req.params.metricName)) throw new ValidationError("invalid metric name");
        return req.params.metricName;
    };
    const metricValue = (req) => {
        if (typeof req.query.value !== "string" || !INTEGER.test(req.query.value)) {
            throw new ValidationError("value must be an integer");
        }
        return Number.parseInt(req.query.value, 10);
    };

    app.get("/metrics", (req, res) =>
        res.json([...gauges].map(([gaugeName, { value }]) => ({ name: gaugeName, value: String(value) }))));
    app.get("/metrics/:metricName", (req, res) => {
        const entry = gauges.get(metricName(req));
        if (!entry) return res.status(404).json({ message: "metric not found" });
        return res.type("text/plain").send(String(entry.value));
    });
    app.post("/metrics/:metricName", (req, res) => {
        const gaugeName = metricName(req);
        const value = metricValue(req);
        if (gauges.has(gaugeName)) return res.status(409).json({ message: `metric ${gaugeName} already exists` });
        if (register.getSingleMetric(gaugeName)) throw new ValidationError(`${gaugeName} is a reserved metric name`);
        const gauge = new client.Gauge({ name: gaugeName, help: `Metric ${gaugeName}`, labelNames: ["metricOrigin"], registers: [register] });
        gauge.set({ metricOrigin: METRIC_ORIGIN }, value);
        gauges.set(gaugeName, { gauge, value });
        return res.type("text/plain").send(`Created metric ${gaugeName} with value ${value}`);
    });
    app.put("/metrics/:metricName", (req, res) => {
        const gaugeName = metricName(req);
        const value = metricValue(req);
        const entry = gauges.get(gaugeName);
        if (!entry) return res.status(404).json({ message: `metric ${gaugeName} not found` });
        entry.gauge.set({ metricOrigin: METRIC_ORIGIN }, value);
        entry.value = value;
        return res.type("text/plain").send(`Modified metric ${gaugeName} with value ${value}`);
    });

    // Errors as {"message": ...}: validation and malformed JSON are 400, anything else 500.
    // eslint-disable-next-line no-unused-vars
    app.use((error, req, res, next) => {
        if (error instanceof ValidationError || error.type === "entity.parse.failed") {
            return res.status(400).json({ message: error.message });
        }
        logger.error({ err: error }, "unexpected error");
        return res.status(500).json({ message: "internal error" });
    });

    const prometheus = http.createServer(async (req, res) => {
        res.setHeader("Content-Type", register.contentType);
        res.end(await register.metrics());
    });

    return { app, prometheus, register };
}

// Only bind the ports when run directly (node app/index.js), not when required by tests.
if (require.main === module) {
    const { app, prometheus } = createApp();
    prometheus.listen(PROMETHEUS_PORT, () => logger.info(`Prometheus metrics on :${PROMETHEUS_PORT}/metrics`));
    app.listen(AGENT_PORT, () => logger.info(`Observability Lab agent (contract ${CONTRACT_VERSION}) on :${AGENT_PORT}`));
}

module.exports = { createApp, CONTRACT_VERSION };
