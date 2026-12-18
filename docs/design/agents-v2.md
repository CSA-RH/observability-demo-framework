# Design: generic, discoverable agents (v0.2.0)

Status: **accepted** (2026-12-18; decisions confirmed, see the end). Breaking: ships as `v0.2.0`,
with stored simulations recreated. The contract itself is `obs-clients/contract/agent-api.yaml`;
where this document and the spec differ, the spec wins.

## Why

Today's agents act out a restaurant: a customer orders from a waiter and the waiter asks a cook.
That was a good first demo, but it is now the main limit on what the lab can show:

- **Role decides the runtime.** `waiter` is .NET and anything else is Node
  (`AGENT_RUNTIMES` in `services/openshift/simulations.py`). Users can't choose either one.
- **Behaviour is hard-coded per role.** The routes are `/operations/order`, `/request` and `/cook`,
  peers are picked by name prefix (`cook*`, `waiter*`), and a cook fails 20% of the time with no way
  to tune it. An edge between two arbitrary nodes does nothing unless the roles happen to match.
- **Wiring is fixed when the pod is created.** It comes from the `TARGETS` env var. Changing the
  graph means redeploying.
- **The runtimes have drifted apart.** "Kick" always calls `/operations/order`, which only the Node
  agent implements, so kicking a .NET agent fails. Node ignores the kick `count`. Each runtime keeps
  its own copy of the logic.
- **A request returns nothing useful.** The console gets a 200 or a 400, and the path a request
  took is only visible in Tempo.

## Goals

1. Any node can call any other node; the user draws the graph.
2. The runtime (Node.js, .NET, later Go/Python/Java) is a property of the node, not of a role.
3. The graph and each node's behaviour (latency, errors, faults) can change **live**, without a
   redeploy.
4. A request returns a **compound result**: the tree of hops with node, runtime, duration, status
   and trace ID, so the console can draw it and link to the trace.
5. **One agent contract** (OpenAPI) that every runtime implements and that one contract-test
   suite checks. This revives the "common contract for obs-clients" item dropped on 2026-12-03.

Non-goals for v1: async messaging (Kafka/AMQP), Service Mesh routing, per-node scaling, auth
between agents.

## Model

- **Control plane: the orchestrator.** It owns the simulation (nodes, edges, behaviour), deploys
  agents, pushes configuration, and runs operations (send requests, generate load, inject faults).
- **Data plane: the agents.** One generic image per runtime with the same API. An agent knows
  nothing about restaurants; it does work, calls its downstream peers, and reports what happened.

```
console ──> orchestrator ──PUT /config──> agent A ──POST /work──> agent B ──> agent C
                        └──POST /work───> (entry node)        └──> agent D
```

## Agent contract v1

Port 8080 serves the API; port 8081 serves the Prometheus metrics, as today. The OpenAPI file lives
in `obs-clients/contract/agent-api.yaml`, and its `info.version` is the contract version.

| Endpoint | Purpose |
|---|---|
| `GET /` | Readiness (unchanged) |
| `GET /info` | Discovery: `name`, `runtime` (`nodejs`, `dotnet`), `runtimeVersion`, `contractVersion`, `capabilities` (e.g. `["work", "load", "faults.latency", "faults.errors", "faults.hang"]`), `configGeneration` |
| `GET /config`, `PUT /config` | Live wiring and behaviour (below). `PUT` replaces the whole config and is idempotent. |
| `POST /work` | Do one unit of work and call downstream peers. Returns the compound result. |
| `POST /load`, `GET /load`, `DELETE /load` | Generate load with this node as the entry point: `{rate, durationSeconds, concurrency}`. Self-limited (max rate, max duration). |
| `GET/POST/PUT /metrics[/{name}]` | Custom gauges, unchanged (the metric and alert exercises use them) |

### Config

```json
{
  "generation": 7,
  "downstream": [
    {"name": "node-b", "weight": 1},
    {"name": "node-c", "weight": 3}
  ],
  "routing": "all",
  "behavior": {
    "latencyMs": {"min": 20, "max": 120},
    "errorRate": 0.1,
    "fault": "none"
  }
}
```

- `downstream[].name` is a Service name in the agent's own namespace. The agent builds
  `http://<name>:8080` itself and never takes a URL or a namespace, so nobody can use it to reach
  cluster internals.
- `routing` is one of: `all` (fan out, in parallel), `random`, `round-robin`, `weighted`.
- `fault` is one of: `none`, `hang` (no response until the caller's timeout), or `error` (always
  500). `crash`, `cpu` and `memory-leak` come later and are announced through `capabilities`.
- `generation` is set by the orchestrator. The agent echoes it in `/info` so the orchestrator can
  tell when a pod restarted with an empty config.

### Work and the compound result

Request: `{"requestId": "...", "ttl": 5, "timeoutMs": 5000, "payload": {...}}`. Trace context travels in the W3C
`traceparent` header, which the existing auto-instrumentation already handles.

Response (the same shape at every level, nested by hop):

```json
{
  "requestId": "6f1c...", "traceId": "4bf92f35...",
  "node": "node-a", "runtime": "nodejs", "status": "ok", "durationMs": 182,
  "hops": [
    {"node": "node-b", "runtime": "dotnet", "status": "ok", "durationMs": 95, "hops": []},
    {"node": "node-c", "runtime": "nodejs", "status": "error", "durationMs": 40,
     "error": "injected error (errorRate 0.1)", "hops": []}
  ]
}
```

- `status` is one of: `ok`, `error`, `timeout`, `ttl-exceeded`, `unreachable`.
- HTTP status follows the outcome so traces and RED metrics show errors where they happen: 200 when
  the whole subtree is ok, 500 when this node failed, and 502 when this node was fine but a
  downstream call failed. The body is the tree in every case.
- **Cycles:** each hop decrements `ttl` (default 5, max 10). At 0 the node returns `ttl-exceeded`
  without calling anyone. Fan-out (`all`) multiplies calls, so the orchestrator rejects configs
  where the worst case (out-degree to the power of the ttl) is above a fixed cap (e.g. 256 calls).
- **Time budget:** `timeoutMs` (default 5 s) is the whole request's budget. Each hop passes the
  remaining budget minus 100 ms to its peers and uses it as the HTTP timeout, so a timeout is
  reported by the hop closest to it, not by every ancestor at once.

### Metrics and logs (every runtime, same names)

- `obs_lab_work_total{status}`, `obs_lab_work_duration_seconds{status}` (histogram) and
  `obs_lab_downstream_calls_total{peer, status}` (the edges), on 8081 beside the custom gauges. The
  ServiceMonitor already adds the pod and Service labels. These give the alerting exercises a real signal: error-rate and
  latency alerts.
- JSON logs with `requestId`, `TraceId` and `SpanId` (the Node agent already does this; .NET will
  match).

## Orchestrator

- **Simulation model:** `nodes: [{id, runtime, behavior}]`, `edges: [{from, to, weight}]`, and
  `routing` per node. The orchestrator turns this into each agent's config. `type` and `nextHop`
  go away.
- **Runtimes catalogue:** `GET /api/v1/agent-runtimes` lists the runtimes the orchestrator can
  deploy (image, label, logo, auto-instrumentation annotation). This replaces `AGENT_RUNTIMES`, and
  the console palette is built from it.
- **Live wiring:** editing an edge or a behaviour calls `PUT .../simulation/nodes/{id}/config`. The
  orchestrator stores the change in the simulation Secret, bumps `generation`, and pushes the new
  config to the affected agents. No pod restarts.
- **Reconcile:** on deploy, and whenever the console reads the simulation (it already polls), the
  orchestrator compares each agent's `/info.configGeneration` with the stored one and re-pushes when
  they differ, e.g. after a pod restart. The orchestrator stays the single source of truth; there's
  no ConfigMap and nothing for the agent to watch.
- **Operations** (these replace `/kick`):
  - `POST .../simulation/requests {entry, count ≤ 20}`: synchronous; returns the compound results.
  - `POST/DELETE .../simulation/load {entry, rate, durationSeconds}`: delegated to the entry agent's
    `/load`.
- **Templates:** topology files in `obs-orchestrator/app/templates/` (`restaurant`, `chain`,
  `fan-out`, `cycle`), listed through the API. The **restaurant becomes a template**:
  customer (Node) → waiter (.NET) → cook (Node, `errorRate: 0.2`). The current demo keeps working
  as plain data.

## Console

- The palette shows runtimes (Node.js, .NET) instead of roles. Node names are free text, and a
  template picker sits next to "Create".
- Edges and behaviour can be edited after creation: the graph stays editable and each change is
  pushed live. The node panel gets latency, error-rate and fault controls.
- "Send request" shows the result tree as a hop timeline (durations, statuses), with a link to the
  trace in Observe > Traces (`traceId`). "Generate load" has rate and duration fields and a stop
  button.

## Testing

- **Contract tests:** one black-box suite (pytest + httpx, in `obs-clients/contract/tests`) runs
  against a running agent. CI starts each runtime image with two or three peers on a Docker network
  and runs the suite: discovery, config round-trip, routing policies, TTL, error/latency injection,
  HTTP status rules, metrics names. A new runtime is done when the suite passes.
- Orchestrator unit tests: model → config translation, fan-out cap, reconcile against fake agents
  (reusing the fake-agent HTTP server from #119).
- Console component tests for the editor, the result tree and template loading.

## Delivery plan (one PR each, in order)

1. This design doc.
2. Contract: `agent-api.yaml` and the contract-test suite, wired into CI (expected to fail until
   the agents land, so it is added as non-blocking).
3. Node agent v2 (contract tests blocking for Node).
4. .NET agent v2 (blocking for .NET).
5. Orchestrator: model, runtimes catalogue, config push and reconcile, operations, templates.
   Old-format stored simulations are rejected with "recreate the simulation".
6. Console: runtime palette, live editing, result tree, load, templates.
7. README, ROADMAP, fresh-CRC validation, tag `v0.2.0`.

The Go and Java stubs stay out of scope; the contract makes them straightforward follow-ups.

## Decisions (confirmed 2026-12-18)

| Question | Decision |
|---|---|
| Transport for v1 | Synchronous HTTP only; async messaging is a later capability |
| Rewiring | Live (`PUT /config` + reconcile), no redeploy |
| Restaurant | Kept as a template, not as code |
| Old simulations | Not migrated: delete them before upgrading (v0.2.0 release notes) |
