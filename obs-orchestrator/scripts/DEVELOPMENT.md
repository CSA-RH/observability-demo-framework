# Local development with CRC

This guide covers running the React UI and FastAPI control plane on your Mac while using a local CRC cluster for OpenShift resources.

## Prerequisites

- CRC running and logged in (`oc login`)
- `obs-lab` namespace deployed on the cluster (GitOps/Helm install, see the root README)
- `podman`, `openssl`, `python3`, `oc`
- Node.js for the frontend

Trust the local development CA once:

```bash
sudo security add-trusted-cert -d -r trustRoot \
  -k /Library/Keychains/System.keychain \
  obs-orchestrator/scripts/certs/rootCA.crt
```

## Backend (local API + local Keycloak)

From the repository root:

```bash
obs-orchestrator/scripts/dev-start.sh --mode local
```

What the script does:

1. Verifies `oc` login and switches to `obs-lab`
2. Generates TLS certs for `localhost` (idempotent)
3. Starts Keycloak in Podman on `https://localhost:8443`, importing `import/realm-definition.json`.
   The export holds no secrets: Keycloak generates the realm keys, and the automation client secret
   and the realm `admin` password come from `scripts/.local/dev-secrets.env` (gitignored, generated
   on first run; the password is printed at startup). Delete that file and run
   `podman rm -f keycloak-local` to start over with new ones.
4. Creates a Python venv and launches Uvicorn on `https://localhost:8000`

Useful flags:

- `--mode cluster` — only checks OpenShift context (for frontend-only work against cluster routes)
- `--force-certs` — regenerate certificates

All settings are environment variables read once at startup by `app/settings.py` (every one is
optional). Defaults in local mode:

| Variable | Value |
|----------|--------|
| `KEYCLOAK_ISSUER` | `https://localhost:8443/realms/csa` |
| `AGENT_MANAGER` | `mock` |
| `CLUSTER_CONNECTOR` | unset (uses real cluster via kubeconfig) |
| `CORS_ALLOWED_ORIGINS` | unset (any origin; on the cluster it is the obs-console URL) |
| `APP_NAMESPACE` | unset (namespace of the current kube context; in-cluster, the pod's namespace) |
| `USER_NAMESPACE_PREFIX` | `obs-usr-` (user namespaces `obs-usr-<user>`) |
| `IMAGE_REGISTRY` | `image-registry.openshift-image-registry.svc:5000` |
| `IMAGE_NAMESPACE` | unset (`APP_NAMESPACE`); registry namespace of the agent and sync-users images (the chart sets `obs-images`) |
| `IMAGE_TAG` | `latest`; tag of the agent and sync-users images (a release such as `v1.2.0` with registry images) |
| `RECONCILE_USERS_ON_START` | `true`: at startup, run the user sync once if users exist (applies upgrades to existing users) |
| `LOG_FORMAT` | `text` (`dev-start.sh`); the default, used on the cluster, is `json` (one object per line) |
| `LOG_LEVEL` | `INFO` (`DEBUG` adds payload dumps) |

## Frontend

### Against local API + local Keycloak

```bash
cd obs-console
npm install
npm run start:local
```

Uses `.env.local`:

```
VITE_OBSERVABILITY_DEMO_API=https://localhost:8000
VITE_KEYCLOAK_URL=https://localhost:8443
```

### Against CRC routes (cluster API + cluster Keycloak)

```bash
cd obs-console
npm run start:crc
```

Update `.env.crc` with your CRC app hostnames if they differ.

## Async operations

Long-running actions return HTTP `202` with an `operationId`. The UI polls `GET /api/v1/operations/{operationId}` and shows live status in the loading overlay.

User sync jobs acquire a Kubernetes `Lease` (`user-sync-lock` in `obs-lab`) to serialize concurrent Keycloak sync operations on the cluster.

In **local mode** (`KEYCLOAK_ISSUER` points to `localhost`), user records are stored in the cluster ConfigMap only. The Ansible sync Job is skipped because the local Podman Keycloak is separate from the cluster IdP.

On **cluster-deployed API**, user sync uses a Kubernetes `Lease` (`user-sync-lock`). If you see `403 Forbidden` on leases, run:

```bash
obs-orchestrator/scripts/patch-rbac-leases.sh obs-lab
oc rollout restart deployment/obs-orchestrator -n obs-lab
```

## Troubleshooting

| Issue | Check |
|-------|--------|
| Keycloak login fails | Trust `rootCA.crt`; confirm Podman container `keycloak-local` is running |
| API 401 | `KEYCLOAK_ISSUER` must match Keycloak realm URL |
| User sync hangs | `oc get lease user-sync-lock -n obs-lab`; delete stale lease if needed |
| Simulation create timeout in UI | Ensure API is reachable; check operation status endpoint |
