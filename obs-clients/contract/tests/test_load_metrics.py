"""POST/GET/DELETE /load, custom gauges and Prometheus metrics."""
import re
import time
import uuid

import httpx

from conftest import validate


def load_status(agent) -> dict:
    r = agent.http.get("/load")
    assert r.status_code == 200, r.text
    validate("LoadStatus", r.json())
    return r.json()


def test_load_runs_and_finishes(a):
    r = a.http.post("/load", json={"rate": 5, "durationSeconds": 2})
    assert r.status_code == 202, r.text
    validate("LoadStatus", r.json())
    assert r.json()["running"] is True
    time.sleep(3.5)
    status = load_status(a)
    assert status["running"] is False
    assert 7 <= status["sent"] <= 12, status
    assert status["ok"] + status["failed"] == status["sent"]
    assert status["ok"] >= 7


def test_load_can_be_stopped(a):
    a.http.post("/load", json={"rate": 2, "durationSeconds": 60})
    r = a.http.delete("/load")
    assert r.status_code == 200
    validate("LoadStatus", r.json())
    assert r.json()["running"] is False
    sent = load_status(a)["sent"]
    time.sleep(1.5)
    assert load_status(a)["sent"] == sent


def test_load_counts_failures(a):
    a.put_config(behavior={"fault": "error"})
    a.http.post("/load", json={"rate": 5, "durationSeconds": 1})
    time.sleep(2.5)
    status = load_status(a)
    assert status["failed"] >= 4 and status["ok"] == 0, status


def test_invalid_load(a):
    for request in ({"rate": 0, "durationSeconds": 5}, {"rate": 100, "durationSeconds": 5},
                    {"rate": 1, "durationSeconds": 0}, {"rate": 1}):
        r = a.http.post("/load", json=request)
        assert r.status_code == 400, f"{request}: {r.status_code}"


def test_custom_gauge_lifecycle(a):
    name = f"contract_{uuid.uuid4().hex[:8]}"
    assert a.http.post(f"/metrics/{name}", params={"value": 3}).status_code == 200
    assert a.http.post(f"/metrics/{name}", params={"value": 4}).status_code == 409
    assert a.http.get(f"/metrics/{name}").text == "3"
    assert a.http.put(f"/metrics/{name}", params={"value": 9}).status_code == 200
    listed = a.http.get("/metrics").json()
    for item in listed:
        validate("CustomMetric", item)
    assert {"name": name, "value": "9"} in listed


def test_custom_gauge_errors(a):
    assert a.http.put("/metrics/contract_missing_gauge", params={"value": 1}).status_code == 404
    assert a.http.get("/metrics/contract_missing_gauge").status_code == 404
    assert a.http.post("/metrics/contract_bad_value", params={"value": "abc"}).status_code == 400


def test_prometheus_metrics(a, metrics_url):
    gauge = f"contract_{uuid.uuid4().hex[:8]}"
    a.http.post(f"/metrics/{gauge}", params={"value": 5})
    a.wire("node-b")
    a.work()
    text = httpx.get(metrics_url, timeout=10).text
    assert re.search(r'^obs_lab_work_total\{[^}]*status="ok"[^}]*\} \d', text, re.M), "obs_lab_work_total"
    assert re.search(r"^obs_lab_work_duration_seconds_bucket\{", text, re.M), "work duration histogram"
    assert re.search(r'^obs_lab_downstream_calls_total\{(?=[^}]*peer="node-b")(?=[^}]*status="ok")', text, re.M), \
        "obs_lab_downstream_calls_total"
    assert re.search(rf'^{gauge}\{{[^}}]*metricOrigin="src"[^}}]*\}} 5', text, re.M), "custom gauge"
