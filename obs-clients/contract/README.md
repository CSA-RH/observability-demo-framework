# Agent contract

`agent-api.yaml` is the API every agent runtime implements (design:
[docs/design/agents-v2.md](../../docs/design/agents-v2.md)). `tests/` is a black-box suite that
checks a runtime against it: discovery, live configuration, `/work` results, routing, TTL, fault
injection, HTTP status roll-up, load generation, custom gauges and Prometheus metric names. Every
response body is validated against the schemas in the spec.

Run it against an image (docker, or podman when docker is missing):

```bash
python3 -m venv /tmp/contract-venv && /tmp/contract-venv/bin/pip install -r obs-clients/contract/requirements.txt
podman build -t agent-node obs-clients/obs-client-api-node
PYTHON=/tmp/contract-venv/bin/python obs-clients/contract/run.sh agent-node          # extra args go to pytest, e.g. -k routing
```

A runtime is done when the suite passes. CI runs it for every runtime (`Agent contract` job).
Changing the contract: edit `agent-api.yaml`, bump `info.version` (agents report it as
`contractVersion`), update the tests and every runtime in the same pull request.
