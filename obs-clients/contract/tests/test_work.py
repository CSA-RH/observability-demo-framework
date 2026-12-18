"""POST /work: the compound result, routing, TTL, faults and HTTP status roll-up."""
import time
from collections import Counter


def test_leaf(a):
    status, body = a.work(requestId="req-1")
    assert status == 200
    assert body["requestId"] == "req-1"
    assert body["node"] == "node-a"
    assert body["runtime"] == a.info()["runtime"]
    assert body["status"] == "ok"
    assert body["hops"] == []
    assert body["durationMs"] >= 0


def test_request_id_generated(a):
    _, first = a.work()
    _, second = a.work()
    assert first["requestId"] and first["requestId"] != second["requestId"]


def test_empty_body_is_a_valid_request(a):
    r = a.http.post("/work")
    assert r.status_code == 200, r.text


def test_chain(a, b):
    a.wire("node-b")
    b.wire("node-c")
    status, body = a.work(requestId="chain")
    assert status == 200
    [hop_b] = body["hops"]
    assert hop_b["node"] == "node-b" and hop_b["status"] == "ok"
    assert hop_b["requestId"] == "chain"
    [hop_c] = hop_b["hops"]
    assert hop_c["node"] == "node-c" and hop_c["hops"] == []


def test_routing_all_fans_out(a):
    a.wire("node-b", "node-c", routing="all")
    _, body = a.work()
    assert sorted(h["node"] for h in body["hops"]) == ["node-b", "node-c"]


def test_routing_random_calls_one(a):
    a.wire("node-b", "node-c", routing="random")
    seen = Counter()
    for _ in range(30):
        _, body = a.work()
        assert len(body["hops"]) == 1
        seen[body["hops"][0]["node"]] += 1
    assert set(seen) == {"node-b", "node-c"}


def test_routing_round_robin_alternates(a):
    a.wire("node-b", "node-c", routing="round-robin")
    order = [a.work()[1]["hops"][0]["node"] for _ in range(6)]
    assert all(x != y for x, y in zip(order, order[1:])), order


def test_routing_weighted(a):
    a.put_config(downstream=[{"name": "node-b", "weight": 1}, {"name": "node-c", "weight": 9}],
                 routing="weighted")
    seen = Counter(a.work()[1]["hops"][0]["node"] for _ in range(60))
    assert seen["node-c"] > 40, seen


def test_ttl_stops_cycles(a, b):
    a.wire("node-b")
    b.wire("node-a")
    status, body = a.work(ttl=3)
    assert status == 200
    depth, hop = 0, body
    while hop["hops"]:
        [hop] = hop["hops"]
        depth += 1
    assert depth == 3
    assert hop["status"] == "ttl-exceeded"
    assert hop["node"] == "node-b"


def test_ttl_zero_on_a_leaf_is_ok(a):
    status, body = a.work(ttl=0)
    assert status == 200 and body["status"] == "ok"


def test_own_error_is_500_without_downstream_calls(a):
    a.wire("node-b", behavior={"errorRate": 1})
    status, body = a.work()
    assert status == 500
    assert body["status"] == "error" and body["error"]
    assert body["hops"] == []


def test_fault_error(a):
    a.put_config(behavior={"fault": "error"})
    status, body = a.work()
    assert status == 500 and body["status"] == "error"


def test_downstream_error_is_502(a, b):
    a.wire("node-b")
    b.put_config(behavior={"errorRate": 1})
    status, body = a.work()
    assert status == 502
    assert body["status"] == "ok"
    assert body["hops"][0]["status"] == "error"


def test_deep_error_rolls_up_as_502(a, b, c):
    a.wire("node-b")
    b.wire("node-c")
    c.put_config(behavior={"fault": "error"})
    status, body = a.work()
    assert status == 502
    assert body["hops"][0]["status"] == "ok"
    assert body["hops"][0]["hops"][0]["status"] == "error"


def test_latency(a):
    a.put_config(behavior={"latencyMs": {"min": 300, "max": 300}})
    started = time.monotonic()
    _, body = a.work()
    assert body["durationMs"] >= 300
    assert time.monotonic() - started >= 0.3


def test_hang_reported_as_timeout_by_the_caller(a, b):
    a.wire("node-b")
    b.put_config(behavior={"fault": "hang"})
    started = time.monotonic()
    status, body = a.work(timeoutMs=1500)
    elapsed = time.monotonic() - started
    assert status == 502
    [hop] = body["hops"]
    assert hop["node"] == "node-b" and hop["status"] == "timeout"
    assert elapsed < 3, f"the caller must give up within its budget, took {elapsed:.1f}s"


def test_timeout_reported_closest_to_the_failure(a, b, c):
    a.wire("node-b")
    b.wire("node-c")
    c.put_config(behavior={"fault": "hang"})
    status, body = a.work(timeoutMs=2000)
    assert status == 502
    hop_b = body["hops"][0]
    assert hop_b["status"] == "ok", "node-b answered; node-c timed out"
    assert hop_b["hops"][0]["status"] == "timeout"


def test_unreachable_peer(a):
    a.wire("node-does-not-exist")
    status, body = a.work(timeoutMs=3000)
    assert status == 502
    [hop] = body["hops"]
    assert hop["node"] == "node-does-not-exist"
    assert hop["status"] in ("unreachable", "timeout")


def test_trace_id_from_traceparent(a, b):
    a.wire("node-b")
    trace_id = "4bf92f3577b34da6a3ce929d0e0e4736"
    _, body = a.work(headers={"traceparent": f"00-{trace_id}-00f067aa0ba902b7-01"})
    assert body["traceId"] == trace_id


def test_payload_passes_through(a, b):
    a.wire("node-b")
    status, _ = a.work(payload={"anything": [1, 2, 3]})
    assert status == 200


def test_invalid_work_request(a):
    for request in ({"ttl": 11}, {"ttl": -1}, {"timeoutMs": 50}):
        r = a.http.post("/work", json=request)
        assert r.status_code == 400, f"{request}: {r.status_code}"
        assert isinstance(r.json().get("message"), str)


def test_live_rewiring(a):
    a.wire("node-b")
    assert [h["node"] for h in a.work()[1]["hops"]] == ["node-b"]
    a.wire("node-c")
    assert [h["node"] for h in a.work()[1]["hops"]] == ["node-c"]
    a.wire()
    assert a.work()[1]["hops"] == []
