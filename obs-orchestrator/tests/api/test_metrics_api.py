import pytest

import dependencies as deps
from agent_manager.OpenShiftAgentManager import AgentRequestError
from conftest import TEST_USER

URL = f"/api/v1/users/{TEST_USER}/simulation/metrics"
METRIC = {"id": "cook-1", "dns": "cook-1.obs-usr-tester.svc", "metric": {"name": "orders", "value": 5}}


def test_create_and_update_metric(client):
    response = client.post(URL, json=METRIC)
    assert response.status_code == 200
    assert response.json() == {"message": "Metric created"}

    updated = {**METRIC, "metric": {"name": "orders", "value": 9}}
    response = client.put(URL, json=updated)
    assert response.status_code == 200
    assert response.json() == {"message": "Metric updated"}

    metrics = deps.agent_manager.get_agent_metrics(TEST_USER, "cook-1.ns.svc")
    assert metrics == [{"name": "orders", "value": 9}]


def test_method_is_passed_to_agent_manager(client, monkeypatch):
    calls = []
    monkeypatch.setattr(deps.agent_manager, "set_agent_metrics", lambda method, user, payload: calls.append(method))
    client.post(URL, json=METRIC)
    client.put(URL, json=METRIC)
    assert calls == ["POST", "PUT"]


def test_async_agent_manager_message_is_returned(client, monkeypatch):
    async def set_metrics(method, user, payload):
        return "agent says ok"

    monkeypatch.setattr(deps.agent_manager, "set_agent_metrics", set_metrics)
    assert client.post(URL, json=METRIC).json() == {"message": "agent says ok"}


def test_agent_errors_are_mapped_to_http_status(client, monkeypatch):
    def fail(method, user, payload):
        raise AgentRequestError(409, "Metric already exists")

    monkeypatch.setattr(deps.agent_manager, "set_agent_metrics", fail)
    response = client.post(URL, json=METRIC)
    assert response.status_code == 409
    assert response.json() == {"message": "Metric already exists"}


@pytest.mark.parametrize("method", ["post", "put"])
@pytest.mark.parametrize("payload", [{"dns": "cook-1.ns.svc", "metric": {}}, {"id": "cook-1"}, {"id": "cook-1", "metric": "x"},
                                     {"id": "cook-1", "ip": "1.2.3.4", "metric": {"name": "m", "value": 1}}])
def test_metric_with_missing_or_mistyped_fields_is_422(client, method, payload):
    response = getattr(client, method)(URL, json=payload)
    assert response.status_code == 422
