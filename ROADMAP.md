# Roadmap

Plan for paying down technical debt and growing the Observability Lab. Phases are ordered by
dependency. Completed work is summarised at the end; details live in the linked PRs.

> Guiding principle: **no microservices before tests and clear module boundaries.** First a tested,
> modular monolith; then extract services along real seams (mainly RBAC / privilege boundaries).

## Status (2026-12-18)

Phases 0, 1 and 2 and the Maintenance list are done. The backend is a tested modular monolith with
a documented API contract (OpenAPI response models, 94% coverage, CI floor 85%); the console has 78
component and helper tests. The breaking release (fresh installs only) is complete: monitoring type
per simulation (#114), `obs-lab` / `obs-usr-<name>` (#115) and Keycloak in `obs-idp` (#116).
Dependencies are current and Dependabot keeps them so.

Releases: `v0.1.0` (2026-12-04, installed from Quay and validated on CRC) and `v0.1.1`
(2026-12-18: dependency updates, every official Application pinned to the release, GitHub Release
created by the tag). Official installs use these; `main` is now the `v0.2.0` work in progress.

Generic agents (`v0.2.0`): design accepted, agent contract and Node.js agent v2 merged.
**`main` is transitional:** a development install of `main` deploys Node agents the current
orchestrator can't wire or kick (gauges, metrics and alerts still work) until the orchestrator PR.

Last full validation on a fresh CRC: 2026-12-03, clean install of `main` with #117-#123 (install,
users, simulations, metrics, logs, traces, console).

**Next:** finish the generic agents (.NET agent, orchestrator, console, `v0.2.0`), then the rest
of **Phase 3** modular install (one chart per module, Applications per operator, app-of-apps,
Modules panel) and **Phase 4** capabilities and challenges.

---

## Target model (decided Nov 2026)

### Roles

| Role | Can do |
|---|---|
| **Administrator** | Create/delete users, install optional modules (Loki, Tempo, OTel, Service Mesh), set lab-wide profiles. Acts as any user by picking them in the user drop-down. |
| **User** | Runs simulations, metrics, alerts and logs in their own namespace. Never installs cluster components. |

Users no longer pick a monitoring stack (`user-workload` / `coo`) when created: each simulation
chooses it.

### Installation

1. **Bootstrap (GitOps):** one root Argo CD Application installs the core: Keycloak, COO,
   `obs-orchestrator`, `obs-console`. The platform (`crc | rosa | aro | odf`) is chosen here and
   published in a ConfigMap.
2. **The administrator** creates users and installs modules from the Admin panel. Each module is an
   Argo CD `Application` created by the orchestrator in a restricted `AppProject`; Argo CD installs,
   the orchestrator never installs operators or operands itself.
3. **Users** play in their namespace.

**Operators vs operands.** Operators are cluster-wide singletons a shared cluster may already have;
they live in their own Applications, one per operator, separate from the operands (MinIO, LokiStack,
TempoStack, collector, UIPlugins). The Argo CD controller is not cluster-admin: namespaces need the
`argocd.argoproj.io/managed-by` label and operand CRs an explicit ClusterRole.

### Capabilities and challenges

The lab detects what the cluster offers, whoever installed it, and lets the admin act on it.

| Capability | Detected from | Admin action |
|---|---|---|
| Loki / Tempo / OTel / COO operators | Subscription + CSV phase | Create that operator's Application |
| User workload monitoring (UWM) | `enableUserWorkload` in `openshift-monitoring/cluster-monitoring-config` | Patch only that key (never own the ConfigMap) |
| Shared operands | CR status conditions, not Argo CD health | Create the module Application |

- Something installed outside the lab shows as "managed externally", with no Install button.
- UWM may be enabled by the lab on self-managed OCP/CRC, ARO and ROSA HCP. On ROSA Classic/OSD the
  ConfigMap is SRE-managed: show status plus an OpenShift Cluster Manager hint, no action.
- Simulation options unlock from capabilities (`user-workload` needs UWM, logs need Loki, traces
  need Tempo + OTel).
- **User challenges** are namespace-scoped resources users create (`OpenTelemetryCollector`,
  `Instrumentation`, later ServiceMonitor, PrometheusRule, AlertmanagerConfig), completed by
  **outcome**, not object existence: traces arrive in Tempo, logs in Loki, the alert fires.
  Per-user LokiStack/TempoStack is out of scope.

### Storage

- **Object storage:** MinIO on a PVC of the default StorageClass, on every platform.
- **Block storage:** `LokiStack.spec.storageClassName` is mandatory (`""` means no class) and Helm
  `lookup` does not work under Argo CD (the chart is rendered without cluster access), so the class
  is a chart value (`loki.storageClassName`, with a `required` check) set by the Application, not
  detected by the chart or by a Job (a Job can't feed values back without editing the Application
  or fighting `selfHeal`). One ready-to-apply Application per platform (CRC
  `crc-csi-hostpath-provisioner`, ROSA `gp3-csi`, ARO `managed-csi`, ODF
  `ocs-storagecluster-ceph-rbd`); a Sync hook fails early if the class does not exist. Detection
  belongs to whatever creates the Application: the orchestrator's `ModuleService` reads the default
  StorageClass when the admin installs a module.

### Namespaces

Split by ownership and privilege, not technology.

| Namespace | Contents |
|---|---|
| `obs-lab` | Orchestrator, console, state ConfigMaps/Secret, user-sync Job (it provisions tenants with cluster-wide privileges, so it stays with the app) |
| `obs-idp` | RHBK operator, Keycloak, PostgreSQL; publishes `idp-data` and the CA into `obs-lab` (consumers never read from `obs-idp`) |
| `obs-images` | BuildConfigs/ImageStreams; optional once images come from Quay |
| `obs-usr-<name>` | One per user, discovered by label (`observability-demo-framework=users`), never by prefix |
| `obs-minio`, `obs-loki`, `obs-tempo`, `obs-otel` | Modules (already split) |

Renaming `obs-demo` / `obs-demo-<name>` orphans existing user namespaces: fresh installs only.

---

## Open work

### Generic agents (v0.2.0, breaking)

Design: [docs/design/agents-v2.md](docs/design/agents-v2.md) (#146). Decided 2026-12-18:
synchronous HTTP only, live rewiring, restaurant kept as a template, old simulations not migrated.

- [x] Agent contract (`obs-clients/contract/agent-api.yaml`) and black-box contract tests in CI (#151).
- [x] Node.js agent v2 (contract tests blocking) (#152, re-landed on `main` in this PR).
- [ ] .NET agent v2 (contract tests blocking).
- [ ] Orchestrator: nodes/edges model, runtimes catalogue, config push and reconcile, requests and
      load operations, templates.
- [ ] Console: runtime palette, live editing, result tree with trace link, load, templates.
- [ ] README, fresh-CRC validation, tag `v0.2.0`.

### Phase 3 - Installation experience

- [ ] One Helm chart per module (`minio`, `loki`, `tempo`, `otel`, later `service-mesh`), operands
      only; split from the `install/gitops/opentelemetry/chart` chart.
- [ ] One Argo CD Application per operator, each with the RBAC for its operand CRs.
- [ ] Root app-of-apps for the core, with the `platform` value.
- [ ] Restricted `AppProject` (`obs-lab-modules`): this repo only, whitelisted destinations and kinds.
- [ ] Orchestrator `ModuleService` (create/delete module Applications, report status) and an Admin
      panel "Modules" section.
- [ ] Generated MinIO credentials instead of hardcoded ones.
- [ ] Consolidate duplicated wave hooks (operator-check Jobs).
- [ ] Document install / uninstall / upgrade; uninstall cleanup Job.

### Maintenance

- [ ] Tag ruleset restricting who may create, move or delete `v*` tags (repository setting).
- [ ] `ansible-core` is held below 2.22 (#145): 2.22 needs Python 3.13 and no Python 3.13 UBI image
      exists yet. Move the sync-users image when one does and drop the Dependabot ignore.

Dependabot proposes dependency and base image updates.

### Phase 4 - Capabilities and gamification (first extracted service)

- [ ] `obs-capabilities`: operator/CSV and UWM detection, real operand health, who manages each module.
- [ ] Admin actions: install an operator/module, enable UWM where allowed (needs `platform` to tell
      ROSA Classic from HCP).
- [ ] User challenges verified by outcome; achievements per user.
- [ ] Simulation options enabled by detected capabilities.
- [ ] Template for future services: shared auth library, Helm sub-chart, CI, least-privilege SA.
- [ ] Next extraction candidates by RBAC boundary: tenant management vs simulation.

### Phase 5 - Features

- [ ] Service Mesh: per-simulation sidecar injection, Kiali link.
- [ ] Multitenancy: OpenShift IdP <-> Keycloak ([article](https://access.redhat.com/articles/7062788));
      admin-managed profiles (pod naming themes, dashboards).
- [ ] Grafana / Perses dashboards; better LogQL for the logs view.
- [ ] Alerting receivers from the UI (AlertmanagerConfig).
- [ ] Exemplars (metrics <-> traces), korrel8r.
- [ ] More clients: Go, Python, Java (Go and Java are stubs).
- [ ] cert-manager for internal certificates (replaces the openssl-based generation).

---

## Done

**Phase 0 - Hygiene.** Pre-cleanup state tagged `legacy-before-phase-0`; `lab/` experiments and
legacy `install/bash` removed; image references parametrised (`images.*`); CI (Helm, backend,
console, Node and .NET clients); README rewritten. Per-component `deploy.sh` scripts removed: the
chart's BuildConfigs build local commits with `oc start-build --from-repo` (README, "Upgrading
images on a cluster"). The local dev realm export holds no secrets: Keycloak generates its keys
and `dev-start.sh` generates the client secret and admin password (#118).

**Phase 1 - Safety net.** API characterisation and auth tests against mock backends, unit tests,
Vitest for the console, pinned dependencies, coverage ratchet in CI (now 85%). The known gaps
recorded as expected-failure tests are all fixed (409/404/422, JWKS cache, reserved usernames in the
UI validator). `OpenShiftAgentManager` tested against a fake agent over HTTP (#119); console tests
for `AdminPage`, `AgentInfo` and `LayoutCanvas`, which also fixed three error-path bugs (#122).

**Phase 2 - Modular monolith** (PRs #67, #73, #75-#79, #100, #112, #114, #120).
- Components renamed: `obs-main-api` -> `obs-orchestrator`, `obs-front` -> `obs-console`.
- `main.py` split into routers; request models (422s with the `{"message": ...}` shape).
- Auth module: PyJWT (RS256 only, `exp`/`iss`/`aud` required), JWKS cache with rotation handling;
  CORS limited to the console.
- `pydantic-settings`; namespaces and images from `NamespaceLayout` (`APP_NAMESPACE`,
  `USER_NAMESPACE_PREFIX`, `IMAGE_REGISTRY`, `IMAGE_NAMESPACE`); JSON structured logging; no
  `--reload` in the image.
- `OpenShiftClusterConnector` split into `TenantService`, `SimulationService`, `MonitoringService`,
  `CapabilityService`, `OperationStore` (`app/services`), tested against an in-memory Kubernetes
  API (`tests/fake_kube.py`).
- Roles: administrators have the `obs-admin` realm role (`ADMIN_ROLE`, read from
  `realm_access.roles`); every other authenticated user is a user, with no role needed. User
  management is admin-only, `/users/{user_id}/...` is that user or an admin (403), operations are
  visible to their owner or an admin (404), and admin views no longer depend on the username.
- Monitoring type (`coo` / `user-workload`) chosen per simulation and stored with it, not per user;
  alerts use the simulation's stack and deletes clean both API groups (no namespace label).
  Part of the breaking release (PR #114).
- API contract (#120): response models (`app/responses.py`) and the real error body
  (`ErrorResponse`) on every endpoint in the OpenAPI spec, kept by `tests/api/test_openapi.py`;
  agents addressed by `dns` everywhere; unused `set_agent_communication_path` removed. The
  `obs-clients` part of the original item (a common agent API with discovery) was dropped
  (decided 2026-12-03); the agent runtimes still differ, see Phase 5 "More clients".

**Phase 3 so far** (PRs #68, #69, #72, #80).
- `observability-lab-operators` Application (Subscriptions + Argo CD RBAC) makes the OTel stack
  work on fresh clusters.
- Images published by CI to `quay.io/observability-lab` (public, amd64 + arm64) on `main` and `v*`
  tags with keyless Quay robot federation (GitHub OIDC, `quay-publish` environment); no
  `registry.redhat.io` base images any more. The official Application installs a release from Quay;
  in-cluster builds only in development mode.
- Install modes: `images.registry` empty = development (in-cluster builds in `obs-images`, image
  triggers, `observability-lab-base-dev.yaml`), set = official (registry images, `images.tag`
  required, no build objects); the orchestrator starts agents and the sync Job with the same
  registry and tag (`IMAGE_TAG`).
- Namespace split step 3: builds (BuildConfigs, ImageStreams, bootstrap build Jobs) in
  `obs-images`; `obs-lab` and each user's default ServiceAccount get pull access there through
  RoleBindings (replacing a cluster-wide image-puller ClusterRoleBinding per user).
- Console runtime configuration: `/config.js` written at container start from the Deployment's
  environment instead of Vite build args, so the console image is cluster-independent.
- Logging and tracing stack as a Helm chart (`install/gitops/opentelemetry/chart`, PR #113) with one
  Application per platform for the LokiStack StorageClass, checked by a Sync hook.
- Bootstrap Jobs are Argo CD Sync hooks; `bootstrap-keycloak-idp` keeps a valid CA and re-applies
  `keycloak-route-ca-secret`.
- RHBK 26.6+: `kc-admin-api` scope attached to `automation-client`.
- Image triggers: a finished in-cluster build rolls out the orchestrator, the console and every
  user's agents (Argo CD ignores the triggered image field).
- Namespace split step 2 (breaking): the lab core in `obs-lab` (`applicationNamespace`), users in
  `obs-usr-<name>` (`userNamespacePrefix`, no longer derived from the app namespace), Keycloak
  group `obs-lab-users`, admin Secret `obs-lab-admin-creds` (PR #115).
- Namespace split step 1 (breaking): RHBK operator, Keycloak and PostgreSQL in `obs-idp`; the
  bootstrap Jobs run there and publish `keycloak-route-ca-secret` and `idp-data` (and the admin
  Secret) into `obs-lab`, so nothing in `obs-lab` reads from `obs-idp`. Keycloak route
  `oauth-obs-idp.<apps domain>` (PR #116).
- Releases: the operators and logging/tracing Applications are pinned to the release like the
  base, CI checks every official Application points at the same tag, a `v*` tag creates the GitHub
  Release with its image list; README documents the release procedure and upgrades.

**Maintenance (Dec 2026)** (PRs #117, #121). Deleting the last user cleans up its namespace and
Keycloak account; `cross-spawn` 7.1.2 (both Dependabot alerts); console image built with `npm ci`
on a pinned `ubi9/nginx-124`; the `deepmerge` alert no longer exists upstream.

**Security and dependencies (Nov 2026)** (PRs #86-#89, #101, #102).
- `python-jose` -> PyJWT; Node client `axios` fixed, lockfile committed, CI audits runtime deps.
- Node 24 LTS with pinned UBI images; React 19.
- Unused packages removed (.NET OpenAPI/Swagger, Node OTel logs, `web-vitals`).
- `.github/dependabot.yml` for every ecosystem, with grouped minor/patch updates and a `react` group.
