"""OpenShiftAgentManager against a real HTTP server standing in for an agent pod."""
import json
import socket
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

import pytest

from agent_manager.OpenShiftAgentManager import AgentRequestError, OpenShiftAgentManager

USER = "abc"
AGENT = "127.0.0.1"  # the agent's DNS name in the cluster; here the fake agent's address


class FakeAgent:
    """Records requests; answers each (method, path) with a configured (status, body)."""

    def __init__(self):
        self.requests = []
        self.responses = {}
        agent = self

        class Handler(BaseHTTPRequestHandler):
            def _handle(self):
                length = int(self.headers.get("Content-Length") or 0)
                body = self.rfile.read(length).decode() if length else ""
                url = urlsplit(self.path)
                agent.requests.append({
                    "method": self.command,
                    "path": url.path,
                    "query": {k: v[0] for k, v in parse_qs(url.query).items()},
                    "body": body,
                    "content_type": self.headers.get("Content-Type"),
                })
                status, payload = agent.responses.get((self.command, url.path), (200, "ok"))
                data = payload if isinstance(payload, bytes) else payload.encode()
                self.send_response(status)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            do_GET = do_POST = do_PUT = do_DELETE = _handle

            def log_message(self, *args):
                pass

        self.server = ThreadingHTTPServer((AGENT, 0), Handler)
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)

    def __enter__(self):
        self.thread.start()
        return self

    def __exit__(self, *exc):
        self.server.shutdown()
        self.server.server_close()


@pytest.fixture
def agent():
    with FakeAgent() as fake:
        yield fake


@pytest.fixture
def manager(agent):
    return OpenShiftAgentManager(port=agent.port)


def free_port():
    with socket.socket() as s:
        s.bind((AGENT, 0))
        return s.getsockname()[1]


def metric_payload(name="orders", value=5):
    return {"id": "customer-1", "dns": AGENT, "metric": {"name": name, "value": value}}


# --- metrics --------------------------------------------------------------------------------------

def test_default_port_is_the_agent_port():
    assert OpenShiftAgentManager()._port == 8080


def test_get_agent_metrics_parses_the_agent_json(agent, manager):
    agent.responses[("GET", "/metrics")] = (200, json.dumps([{"name": "orders", "value": 3}]))
    assert manager.get_agent_metrics(USER, AGENT) == [{"name": "orders", "value": 3}]
    assert agent.requests[0]["method"] == "GET"


def test_get_agent_metrics_rejects_invalid_json(agent, manager):
    agent.responses[("GET", "/metrics")] = (200, "not json")
    with pytest.raises(json.JSONDecodeError):
        manager.get_agent_metrics(USER, AGENT)


def test_get_agent_metrics_rejects_undecodable_bodies(agent, manager):
    agent.responses[("GET", "/metrics")] = (200, b"\xff\xfe")
    with pytest.raises(Exception, match="decode"):
        manager.get_agent_metrics(USER, AGENT)


def test_get_agent_metrics_raises_when_the_agent_is_down():
    with pytest.raises(ConnectionError):
        OpenShiftAgentManager(port=free_port()).get_agent_metrics(USER, AGENT)


def test_create_metric_posts_name_and_value(agent, manager):
    agent.responses[("POST", "/metrics/orders")] = (201, "created")
    assert manager.set_agent_metrics("POST", USER, metric_payload()) == "created"
    (request,) = agent.requests
    assert (request["method"], request["path"]) == ("POST", "/metrics/orders")
    assert request["query"] == {"name": "orders", "value": "5"}


def test_update_metric_puts(agent, manager):
    assert manager.set_agent_metrics("PUT", USER, metric_payload(value=7)) == "ok"
    assert [(r["method"], r["query"]["value"]) for r in agent.requests] == [("PUT", "7")]


def test_update_of_a_missing_metric_falls_back_to_create(agent, manager):
    agent.responses[("PUT", "/metrics/orders")] = (404, "no such metric")
    agent.responses[("POST", "/metrics/orders")] = (201, "created")
    assert manager.set_agent_metrics("PUT", USER, metric_payload()) == "created"
    assert [r["method"] for r in agent.requests] == ["PUT", "POST"]


def test_agent_errors_carry_status_and_body(agent, manager):
    agent.responses[("POST", "/metrics/orders")] = (409, "metric already exists")
    with pytest.raises(AgentRequestError) as error:
        manager.set_agent_metrics("POST", USER, metric_payload())
    assert (error.value.status, error.value.message) == (409, "metric already exists")


def test_metric_payload_without_dns_is_rejected_before_calling_the_agent(agent, manager):
    with pytest.raises(KeyError):
        manager.set_agent_metrics("POST", USER, {"id": "customer-1", "metric": {"name": "orders", "value": 1}})
    assert agent.requests == []


def test_set_metric_raises_when_the_agent_is_down():
    with pytest.raises(ConnectionError):
        OpenShiftAgentManager(port=free_port()).set_agent_metrics("POST", USER, metric_payload())


# --- orders ---------------------------------------------------------------------------------------

def test_kick_posts_an_order_with_the_count(agent, manager):
    assert manager.kick(USER, "customer-1", AGENT, 4) is True
    (request,) = agent.requests
    assert (request["method"], request["path"]) == ("POST", "/operations/order")
    assert json.loads(request["body"]) == {"count": 4}
    assert request["content_type"] == "application/json"


def test_kick_raises_when_the_agent_is_down():
    with pytest.raises(ConnectionError):
        OpenShiftAgentManager(port=free_port()).kick(USER, "customer-1", AGENT, 1)


# --- simulation cleanup ---------------------------------------------------------------------------

def test_metrics_live_in_the_agents_so_there_is_nothing_to_delete(manager):
    import asyncio
    assert asyncio.run(manager.delete_metrics_definitions(USER)) is None
