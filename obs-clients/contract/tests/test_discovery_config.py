"""GET /info and GET/PUT /config."""
import pytest

from conftest import SPEC


def test_ready(a):
    assert a.http.get("/").status_code == 200


def test_info(a):
    info = a.info()
    assert info["name"] == "node-a"
    assert info["contractVersion"] == SPEC["info"]["version"]
    assert {"work", "load", "metrics"} <= set(info["capabilities"])


def test_defaults_after_reset(a):
    config = a.config()
    assert config["generation"] == 0
    assert config["downstream"] == []
    assert config["routing"] == "all"
    behavior = config["behavior"]
    assert behavior["latencyMs"] == {"min": 0, "max": 0}
    assert behavior["errorRate"] == 0
    assert behavior["fault"] == "none"


def test_put_returns_and_keeps_config(a):
    wanted = {
        "generation": 7,
        "downstream": [{"name": "node-b", "weight": 2}, {"name": "node-c", "weight": 1}],
        "routing": "weighted",
        "behavior": {"latencyMs": {"min": 10, "max": 20}, "errorRate": 0.25, "fault": "none"},
    }
    assert a.put_config(**wanted) == wanted
    assert a.config() == wanted


def test_put_fills_defaults(a):
    config = a.put_config(downstream=[{"name": "node-b"}])
    assert config["downstream"] == [{"name": "node-b", "weight": 1}]
    assert config["routing"] == "all"
    assert config["behavior"]["fault"] == "none"


def test_put_replaces_whole_config(a):
    a.put_config(routing="random", behavior={"errorRate": 0.5})
    config = a.put_config(generation=3)
    assert config["routing"] == "all"
    assert config["behavior"]["errorRate"] == 0


def test_generation_in_info(a):
    a.put_config(generation=42)
    assert a.info()["configGeneration"] == 42


@pytest.mark.parametrize("config", [
    {"downstream": [{"name": "http://evil.example"}]},
    {"downstream": [{"name": "kubernetes.default.svc"}]},
    {"downstream": [{"name": "Node-B"}]},
    {"downstream": [{"name": "node-b", "weight": 0}]},
    {"downstream": [{"weight": 1}]},
    {"routing": "broadcast"},
    {"behavior": {"errorRate": 1.5}},
    {"behavior": {"fault": "explode"}},
    {"behavior": {"latencyMs": {"min": 50, "max": 10}}},
    {"behavior": {"latencyMs": {"min": 0, "max": 20000}}},
    {"generation": -1},
    {"unknownField": True},
], ids=lambda c: str(c))
def test_invalid_config_rejected(a, config):
    before = a.put_config(generation=5, downstream=[{"name": "node-c"}])
    r = a.http.put("/config", json=config)
    assert r.status_code == 400, r.text
    assert isinstance(r.json().get("message"), str)
    assert a.config() == before, "a rejected config must not change anything"
