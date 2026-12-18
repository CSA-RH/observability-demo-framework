# Observability Demo Framework

A lab for showcasing Red Hat OpenShift observability (metrics, logs, traces, alerts). Users draw a
graph of agents (nodes) and communication paths (edges) in a web UI, and the framework deploys real
microservice pods into the user's namespace that talk to each other along those paths and emit
telemetry.

> Project status and planned work: see [ROADMAP.md](ROADMAP.md).

## Components

| Folder | Description |
|---|---|
| [`obs-console`](obs-console) | React + Vite UI. Graph editor (Cytoscape), simulation, metrics and alert management. Authenticates users against Keycloak. |
| [`obs-orchestrator`](obs-orchestrator) | Python FastAPI control plane. Validates Keycloak JWTs, manages users/namespaces and simulations on OpenShift through the Kubernetes Python client. |
| [`obs-clients`](obs-clients) | Agent microservices deployed as simulation pods: **Node.js** and **.NET** (Go and Java are stubs). Expose custom Prometheus metrics and forward "kick" requests to their next hops. |
| [`obs-sync-users`](obs-sync-users) | Ansible execution image used by the job that syncs app users to Keycloak. |
| [`install`](install) | Installation: Helm chart (`install/helm`) and Argo CD applications (`install/gitops`). |

### Backend bootstrap

The routers call domain services (`obs-orchestrator/app/services`), each with an OpenShift and a
mock implementation:

| Service | Owns |
|---|---|
| `TenantService` | User registry (ConfigMap) and the `sync-users` Job (Keycloak users, user namespaces) |
| `SimulationService` | Agent Deployments/Services and the stored simulation definition |
| `MonitoringService` | COO MonitoringStack, ServiceMonitors, PrometheusRules and alert definitions |
| `CapabilityService` | Cluster info for the console (Phase 4: operator and UWM detection) |
| `OperationStore` | Status of async operations |

`CLUSTER_CONNECTOR=mock` selects the mock services (JSON files, no cluster) and `AGENT_MANAGER=mock`
a fake for the calls to the agent pods.

Long-running operations (user and simulation creation/deletion) are asynchronous: the API returns
`202 Accepted` with an operation id that the UI polls at `/api/v1/operations/{id}`.

The API contract is the OpenAPI spec served by the orchestrator (`/docs`, `/openapi.json`): request
models in `app/models.py`, response models in `app/responses.py`, and every error as
`{"message": ...}`. `tests/api/test_openapi.py` keeps every endpoint's responses documented.

## Installation (OpenShift)

The supported installation is GitOps-based, as three Argo CD Applications. Validated end to end on
a fresh CRC (8 CPUs, 24 GB RAM, 120 GB disk, cluster monitoring enabled).

0. **Prerequisite: OpenShift GitOps operator.**

   ```bash
   cat <<EOF | oc apply -f -
   apiVersion: v1
   kind: Namespace
   metadata: {name: openshift-gitops-operator}
   ---
   apiVersion: operators.coreos.com/v1
   kind: OperatorGroup
   metadata: {name: openshift-gitops-operator, namespace: openshift-gitops-operator}
   spec: {upgradeStrategy: Default}
   ---
   apiVersion: operators.coreos.com/v1alpha1
   kind: Subscription
   metadata: {name: openshift-gitops-operator, namespace: openshift-gitops-operator}
   spec: {channel: latest, name: openshift-gitops-operator, source: redhat-operators, sourceNamespace: openshift-marketplace}
   EOF
   ```

1. **Foundations and application** (`observability-lab-base`). The Helm chart in `install/helm`
   installs the Red Hat build of Keycloak and Cluster Observability operators, Keycloak with its
   realm and generated secrets, and the app, in Argo CD sync waves 0-4. Apply one of the two
   files (see [Install modes](#install-modes-and-development-workflow)):

   ```bash
   # Official: a release with its published images from quay.io/observability-lab (a few minutes)
   oc apply -f install/gitops/base/observability-lab-base.yaml

   # Development: main (or your branch) with images built in the cluster (10-15 minutes)
   oc apply -f install/gitops/base/observability-lab-base-dev.yaml
   ```

   Log in at `https://obs-console-obs-lab.<apps-domain>` as `admin` (password in Secret
   `obs-lab-admin-creds`, namespace `obs-lab`). Each lab user gets the namespace `obs-usr-<name>`.

2. **Operators for logging and tracing** (`observability-lab-operators`, cluster admin). Loki, Tempo
   and Red Hat build of OpenTelemetry operators, plus the RBAC that lets the Argo CD controller
   manage their custom resources:

   ```bash
   oc apply -f install/gitops/operators/observability-lab-operators.yaml
   ```

3. **Logging and tracing stack** (`observability-lab-otel`). MinIO, LokiStack, TempoStack,
   OpenTelemetry Collector and Instrumentation, console UI plugins, from the Helm chart in
   `install/gitops/opentelemetry/chart`. Can be applied right after step 2; it retries until the
   operator CRDs exist. Apply the Application for your platform as-is:

   | Platform | Command | LokiStack StorageClass |
   |---|---|---|
   | CRC | `oc apply -f install/gitops/opentelemetry/observability-lab-otel-crc.yaml` | `crc-csi-hostpath-provisioner` |
   | ROSA | `oc apply -f install/gitops/opentelemetry/observability-lab-otel-rosa.yaml` | `gp3-csi` |
   | ARO | `oc apply -f install/gitops/opentelemetry/observability-lab-otel-aro.yaml` | `managed-csi` |
   | ODF | `oc apply -f install/gitops/opentelemetry/observability-lab-otel-odf.yaml` | `ocs-storagecluster-ceph-rbd` |

   LokiStack needs a block StorageClass by name; it does not fall back to the cluster default. On
   any other cluster, apply one of the files with your default StorageClass instead:

   ```bash
   SC=$(oc get storageclass -o jsonpath='{.items[?(@.metadata.annotations.storageclass\.kubernetes\.io/is-default-class=="true")].metadata.name}')
   sed "s/crc-csi-hostpath-provisioner/$SC/" install/gitops/opentelemetry/observability-lab-otel-crc.yaml | oc apply -f -
   ```

   If the class does not exist, the sync stops before the LokiStack is created and
   `oc -n obs-loki logs job/loki-storageclass-check` lists the available ones. Fix
   `loki.storageClassName` (Argo CD UI, App Details > Parameters, or re-apply the file), then
   **Terminate** the running sync and **Sync** again: until its retries run out (about an hour),
   Argo CD keeps retrying with the old value. Choose it at install time: changing it later recreates
   the LokiStack PVCs (stored logs are lost).

   Argo CD has no health check for LokiStack, so check its `Ready` condition directly:
   `oc get lokistack loki -n obs-loki -o jsonpath='{.status.conditions[?(@.type=="Ready")].status}'`.

   Existing installs (the former `observability-lab-otel.yaml`): apply the file for your platform;
   the Application keeps its name and takes over the same resources.

> **Known limitations.** User workload monitoring is not enabled by the installation, so
> `user-workload` simulations show no metrics unless it is enabled in `cluster-monitoring-config`.

Main chart values (`install/helm/values.yaml`):

| Value | Default | Purpose |
|---|---|---|
| `applicationNamespace` | `obs-lab` | Namespace for the lab core: orchestrator, console, state, user-sync Job |
| `imagesNamespace` | `obs-images` | In-cluster builds: BuildConfigs, ImageStreams and the bootstrap build Jobs; consumers may only pull from it |
| `userNamespacePrefix` | `obs-usr-` | User namespaces are `<prefix><username>`, found by the label `observability-demo-framework=users` |
| `idpNamespace` | `obs-idp` | Namespace for the identity provider: RHBK operator, Keycloak (`https://oauth-obs-idp.<apps-domain>`), PostgreSQL. Its bootstrap Jobs publish `idp-data` and the CA bundle into `applicationNamespace` |
| `images.registry` | _(empty)_ | Install mode. Empty: development, images built in the cluster (`obs-images`). Set, e.g. `quay.io/<org>`: official, images pulled from that registry, no in-cluster builds |
| `images.tag` | _(empty)_ | Tag of every lab image (console, orchestrator, agents, user-sync). Empty means `latest` in development; required with a registry (the release, e.g. `v1.2.0`) |

> The console image is cluster-independent: it reads the API and Keycloak URLs at runtime from
> `/config.js`, written at container start from the Deployment's environment (`OBS_API_URL`,
> `KEYCLOAK_URL`, `KEYCLOAK_REALM`, `KEYCLOAK_CLIENT_ID`, filled from `keycloak-route-ca-secret`).
> Local development (`npm start`) keeps using the `VITE_*` variables of the `.env` files.

## Install modes and development workflow

The chart has two modes, chosen by `images.registry`, each with its own base Application file
(same Application name: a cluster runs one of them):

| | Official | Development |
|---|---|---|
| Application | `observability-lab-base.yaml` | `observability-lab-base-dev.yaml` |
| `targetRevision` | a release tag, e.g. `v1.2.0` | `main` or your branch |
| Images | `images.registry=quay.io/<org>`, `images.tag=v1.2.0` | built in `obs-images`, `latest` |
| Rollout | Argo CD enforces the exact image of the release | image triggers roll out each finished build (Argo CD ignores the `image` field) |

The path of a change:

1. **Code and unit tests** locally (see below; the console and the orchestrator run against mock
   backends or a local Keycloak).
2. **Integration on CRC:** point the development Application at your branch and build what you
   changed from your checkout (`oc start-build <name> -n obs-images --from-repo=. --commit=HEAD`).
3. **Pull request:** CI runs the tests and renders the chart in both modes.
4. **Merge to `main`:** the `Images` workflow publishes all five images to
   `quay.io/observability-lab` as `<commit>` and `main` (amd64 and arm64).
5. **Release:** a pull request sets the new version in every official Application:
   `targetRevision` of `observability-lab-base.yaml`, `observability-lab-operators.yaml` and the
   `observability-lab-otel-<platform>.yaml` files, plus `images.tag` of the base (CI checks they
   all match). Once it is merged, tag that commit and push the tag
   (`git tag vX.Y.Z && git push origin vX.Y.Z`): the `Images` workflow publishes the images as
   `vX.Y.Z` and `latest` and creates the GitHub Release.

The operators and logging/tracing Applications are pinned to the release too. To try a change to
them, point their `targetRevision` at `main` or your branch, as with the development base.

Publishing needs no stored credentials: the workflow runs in the `quay-publish` GitHub
environment (allowed for `main` and `v*` tags only) and exchanges its OIDC token for a one-hour
token of the Quay robot `observability-lab+github-builder`, whose federation trusts only that
environment of this repository (see `.github/workflows/images.yaml`).

## Upgrading a release

Releases are listed on the [GitHub Releases](https://github.com/CSA-RH/observability-demo-framework/releases)
page; read the notes first, a release that needs a fresh install says so. To upgrade, check out
the new tag and re-apply the same files as at install time:

```bash
git fetch --tags && git checkout vX.Y.Z
oc apply -f install/gitops/base/observability-lab-base.yaml
oc apply -f install/gitops/operators/observability-lab-operators.yaml
oc apply -f install/gitops/opentelemetry/observability-lab-otel-<platform>.yaml
```

Argo CD syncs the new manifests and rolls out the release's images; users, simulations and the
Keycloak realm are kept. If you changed an Application (another StorageClass, for instance), set
`targetRevision` (and `images.tag` for the base) in the Argo CD UI instead of re-applying.

## Local development

See [`obs-orchestrator/scripts/DEVELOPMENT.md`](obs-orchestrator/scripts/DEVELOPMENT.md) to run the UI and API
locally against a CRC cluster with a local Keycloak.

Tests:

```bash
# Backend (Python 3.12+): unit + API tests against the mock connectors, no cluster needed
cd obs-orchestrator && pip install -r requirements-dev.txt && python -m pytest --cov=app

# Frontend (Vitest + React Testing Library)
cd obs-console && npm ci && npm test

# Node.js client
cd obs-clients/obs-client-api-node && npm install && npm test
```

CI (`.github/workflows/ci.yaml`) lints and renders the Helm chart, runs the tests above (with a
backend coverage floor), builds the frontend and builds the .NET client. Open work is tracked in
[ROADMAP.md](ROADMAP.md).

### Upgrading images on a cluster (development mode)

Images come from the chart's BuildConfigs in `obs-images` (`obs-orchestrator`, `obs-console`,
`obs-sync-users`, `obs-client-node`, `obs-client-dotnet`). They build `<name>:latest` from this
repository's `main` branch, once at install time and then only when you start a build (no build
triggers). `obs-lab` and each user's namespace may only pull from `obs-images` (a RoleBinding per
consumer; the user-sync Job manages the users' bindings).

1. **Build** the new image (from the repository root):

   ```bash
   # Change merged to main, or a pushed commit
   oc start-build obs-client-dotnet -n obs-images --follow
   oc start-build obs-client-dotnet -n obs-images --commit=<sha> --follow

   # Change committed locally only (no push needed): uploads that commit instead of the Git source
   oc start-build obs-client-dotnet -n obs-images --from-repo=. --commit=HEAD --follow
   ```

2. **Rollout is automatic.** The Deployments carry `image.openshift.io/triggers` annotations on
   their ImageStreamTag, so a finished build rolls out the new digest: `obs-orchestrator` and
   `obs-console` (chart), and every agent of every user (`obs-client-node` / `obs-client-dotnet`,
   set by the orchestrator). Recreating a simulation also lands on the current image.

   The base Argo CD Application ignores the container `image` of the two chart Deployments
   (`ignoreDifferences` + `RespectIgnoreDifferences`), so self-heal does not revert the digest.
   Existing installs: re-apply `install/gitops/base/observability-lab-base.yaml` once; agents
   created before the upgrade get their trigger when their simulation is recreated.

   With an external registry (`images.registry` / `IMAGE_REGISTRY` set) there are no triggers;
   restart by hand:

   ```bash
   oc rollout restart deployment/obs-console -n obs-lab
   for ns in $(oc get ns -l observability-demo-framework=users -o name | cut -d/ -f2); do
     oc rollout restart deployment -n "$ns" -l observability-demo-framework=agent
   done
   ```

## Using the UI

A simulation is a small restaurant: **customers**, **waiters** and **cooks** are agent pods
connected on the canvas.

- **Monitoring**: each simulation picks where its metrics go when it is created: **COO** (a
  `MonitoringStack` in the user namespace, with its own Prometheus and Alertmanager routes) or
  **user workload monitoring** (the platform Prometheus, in **Observe > Metrics**). Reset the
  simulation to change it.
- **Model** communication paths between agents on the canvas.
- **Metrics**: create and update custom Prometheus gauges per agent.
- **Alerts**: define PrometheusRule alerts on those metrics.
- **Order**: a customer orders a tasting menu. The order goes to an available waiter, who passes
  it to a cook. Cooks sometimes "go crazy" (about 1 in 5 orders fail), so a few orders give you
  errors to find in logs and traces. Each order is one distributed trace across the three agents.

Agents are named after historic players of **Málaga CF** and **CD Málaga**, a very important
requirement of the system.

![Communication model](img/obs-console-main.png)

### Metrics

Agent metrics in the UI, and the same metrics queried in the cluster:

![Frontend metrics](img/obs-console-metrics.png)
![Cluster metrics](img/cluster-metrics.png)

### Logs

Each agent writes structured logs. Every line carries the order's request id plus the `TraceId`
and `SpanId`, so a log line can be matched to its trace. Raw pod logs of a customer after a few
orders, including a failed one:

![Order logs in the pod](img/order-cluster-pod.png)

All the simulation's logs in **Observe > Logs** in the OpenShift console, stored in Loki and
filtered by the user's namespace. The OpenTelemetry collector adds Kubernetes and service
attributes (namespace, pod, deployment, `service_name`); below, a .NET waiter's log line expanded:

![Logs in Loki from the OpenShift console](img/logs-loki.png)

### Traces

The trace of one order in **Observe > Traces** (Tempo): the customer's `POST /operations/order`,
then the waiter, then the cook:

![Order trace in the OpenShift console](img/order-console.png)
