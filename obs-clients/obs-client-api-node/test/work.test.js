const { createWorker, httpStatus, traceIdOf } = require("../app/work");
const { parseConfig } = require("../app/config");
const { createSelector } = require("../app/routing");

const logger = { info: () => {} };

function worker(configInput, call = jest.fn(async (peer) => ({ node: peer.name, status: "ok", hops: [] })), random = () => 0) {
    const config = parseConfig(configInput);
    const metrics = { work: jest.fn(), downstream: jest.fn() };
    const work = createWorker({
        name: "node-a", runtime: "nodejs", logger, random, call, metrics,
        state: () => ({ config, select: createSelector(config, random) }),
    });
    return { work, call, metrics };
}

const request = (extra = {}) => ({ ttl: 5, timeoutMs: 5000, ...extra });

test("leaf: ok, no hops, request id generated", async () => {
    const { work, metrics } = worker({});
    const result = await work(request());
    expect(result).toMatchObject({ node: "node-a", runtime: "nodejs", status: "ok", hops: [] });
    expect(result.requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(metrics.work).toHaveBeenCalledWith("ok", expect.any(Number));
});

test("calls peers with ttl - 1 and a smaller budget", async () => {
    const { work, call, metrics } = worker({ downstream: [{ name: "node-b" }] });
    const result = await work(request({ requestId: "r1", ttl: 3, timeoutMs: 1000 }));
    expect(result.hops).toEqual([{ node: "node-b", status: "ok", hops: [] }]);
    const [peer, downstream, timeout] = call.mock.calls[0];
    expect(peer.name).toBe("node-b");
    expect(downstream).toMatchObject({ requestId: "r1", ttl: 2 });
    expect(timeout).toBeLessThanOrEqual(900);
    expect(metrics.downstream).toHaveBeenCalledWith("node-b", "ok");
});

test("ttl 0 with peers: ttl-exceeded, nobody called", async () => {
    const { work, call } = worker({ downstream: [{ name: "node-b" }] });
    const result = await work(request({ ttl: 0 }));
    expect(result.status).toBe("ttl-exceeded");
    expect(call).not.toHaveBeenCalled();
});

test("injected error: no downstream calls", async () => {
    const { work, call } = worker({ downstream: [{ name: "node-b" }], behavior: { errorRate: 1 } });
    const result = await work(request());
    expect(result.status).toBe("error");
    expect(result.error).toMatch(/errorRate/);
    expect(call).not.toHaveBeenCalled();
});

test("fault error", async () => {
    const { work } = worker({ behavior: { fault: "error" } });
    expect((await work(request())).status).toBe("error");
});

test("trace id from traceparent", () => {
    expect(traceIdOf("00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01")).toBe("4bf92f3577b34da6a3ce929d0e0e4736");
    expect(traceIdOf("garbage")).toBe("");
    expect(traceIdOf(undefined)).toBe("");
});

describe("httpStatus", () => {
    const leaf = (status) => ({ status, hops: [] });
    test("200 when everything is ok or ttl-exceeded", () => {
        expect(httpStatus({ status: "ok", hops: [leaf("ok"), { status: "ok", hops: [leaf("ttl-exceeded")] }] })).toBe(200);
        expect(httpStatus(leaf("ttl-exceeded"))).toBe(200);
    });
    test("500 when this agent failed", () => {
        expect(httpStatus(leaf("error"))).toBe(500);
        expect(httpStatus(leaf("timeout"))).toBe(500);
    });
    test("502 when something below failed, at any depth", () => {
        expect(httpStatus({ status: "ok", hops: [leaf("unreachable")] })).toBe(502);
        expect(httpStatus({ status: "ok", hops: [{ status: "ok", hops: [leaf("timeout")] }] })).toBe(502);
    });
});
