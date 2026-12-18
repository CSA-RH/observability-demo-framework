"""Black-box contract tests for an agent runtime (agent-api.yaml).

The suite talks to three running agents of the same image, named node-a, node-b and node-c, which
reach each other by name on port 8080 (run.sh starts them on a container network):

    CONTRACT_AGENTS="node-a=http://localhost:18080,node-b=http://localhost:18081,node-c=http://localhost:18082"
    CONTRACT_METRICS="http://localhost:19080/metrics"   # node-a's Prometheus endpoint (port 8081)

Every response body is validated against the schemas of agent-api.yaml.
"""
import os
import time
from pathlib import Path

import httpx
import jsonschema
import pytest
import yaml

SPEC = yaml.safe_load((Path(__file__).parent.parent / "agent-api.yaml").read_text())
NAMES = ("node-a", "node-b", "node-c")


def validate(schema: str, body) -> None:
    """Validate `body` against components.schemas[schema] (refs resolve inside the spec)."""
    root = {"$ref": f"#/components/schemas/{schema}", "components": SPEC["components"]}
    jsonschema.Draft202012Validator(root).validate(body)


class Agent:
    def __init__(self, name: str, url: str):
        self.name = name
        self.http = httpx.Client(base_url=url, timeout=40)

    def info(self) -> dict:
        r = self.http.get("/info")
        assert r.status_code == 200, r.text
        validate("AgentInfo", r.json())
        return r.json()

    def config(self) -> dict:
        r = self.http.get("/config")
        assert r.status_code == 200, r.text
        validate("AgentConfig", r.json())
        return r.json()

    def put_config(self, **config) -> dict:
        r = self.http.put("/config", json=config)
        assert r.status_code == 200, r.text
        validate("AgentConfig", r.json())
        return r.json()

    def wire(self, *peers: str, routing: str = "all", **extra) -> dict:
        return self.put_config(downstream=[{"name": p} for p in peers], routing=routing, **extra)

    def work(self, headers: dict | None = None, **request) -> tuple[int, dict]:
        r = self.http.post("/work", json=request, headers=headers or {})
        assert r.status_code in (200, 500, 502), f"{r.status_code}: {r.text}"
        body = r.json()
        validate("WorkResult", body)
        return r.status_code, body


def _agents() -> dict[str, Agent]:
    raw = os.environ.get("CONTRACT_AGENTS")
    if not raw:
        pytest.exit("CONTRACT_AGENTS is not set (see conftest.py or run.sh)", returncode=2)
    urls = dict(item.split("=", 1) for item in raw.split(","))
    missing = set(NAMES) - urls.keys()
    if missing:
        pytest.exit(f"CONTRACT_AGENTS lacks {sorted(missing)}", returncode=2)
    return {name: Agent(name, urls[name]) for name in NAMES}


@pytest.fixture(scope="session")
def all_agents() -> dict[str, Agent]:
    agents = _agents()
    deadline = time.monotonic() + 90
    for agent in agents.values():
        while True:
            try:
                if agent.http.get("/").status_code == 200:
                    break
            except httpx.TransportError:
                pass
            if time.monotonic() > deadline:
                pytest.exit(f"{agent.name} is not ready", returncode=2)
            time.sleep(1)
    return agents


@pytest.fixture(autouse=True)
def agents(all_agents) -> dict[str, Agent]:
    """Every test starts from a clean, unwired configuration and no load."""
    for agent in all_agents.values():
        agent.http.delete("/load")
        agent.put_config(generation=0)
    return all_agents


@pytest.fixture
def a(agents) -> Agent:
    return agents["node-a"]


@pytest.fixture
def b(agents) -> Agent:
    return agents["node-b"]


@pytest.fixture
def c(agents) -> Agent:
    return agents["node-c"]


@pytest.fixture(scope="session")
def metrics_url() -> str:
    url = os.environ.get("CONTRACT_METRICS")
    if not url:
        pytest.skip("CONTRACT_METRICS is not set")
    return url
