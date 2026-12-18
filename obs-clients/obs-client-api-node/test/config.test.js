const { ValidationError, parseConfig, parseWorkRequest, parseLoadRequest } = require("../app/config");

describe("parseConfig", () => {
    test("fills every default", () => {
        expect(parseConfig({})).toEqual({
            generation: 0, downstream: [], routing: "all",
            behavior: { latencyMs: { min: 0, max: 0 }, errorRate: 0, fault: "none" },
        });
    });

    test("keeps a complete config", () => {
        const config = {
            generation: 3, downstream: [{ name: "node-b", weight: 2 }], routing: "weighted",
            behavior: { latencyMs: { min: 5, max: 10 }, errorRate: 0.5, fault: "hang" },
        };
        expect(parseConfig(config)).toEqual(config);
    });

    test.each([
        [null], [[]], ["text"],
        [{ downstream: [{ name: "http://evil.example" }] }],
        [{ downstream: [{ name: "kubernetes.default.svc" }] }],
        [{ downstream: [{ name: "a".repeat(64) }] }],
        [{ downstream: [{ name: "node-b", weight: 0 }] }],
        [{ downstream: [{ name: "node-b", port: 80 }] }],
        [{ downstream: Array.from({ length: 21 }, (_, i) => ({ name: `n${i}` })) }],
        [{ routing: "broadcast" }],
        [{ behavior: { errorRate: -0.1 } }],
        [{ behavior: { errorRate: "0.5" } }],
        [{ behavior: { latencyMs: { min: 10, max: 5 } } }],
        [{ behavior: { fault: null } }],
        [{ generation: 1.5 }],
        [{ extra: 1 }],
    ])("rejects %j", (config) => {
        expect(() => parseConfig(config)).toThrow(ValidationError);
    });
});

describe("parseWorkRequest", () => {
    test("defaults for an empty body", () => {
        expect(parseWorkRequest(undefined)).toEqual({ requestId: undefined, ttl: 5, timeoutMs: 5000, payload: undefined });
    });

    test.each([[{ ttl: 11 }], [{ ttl: -1 }], [{ timeoutMs: 99 }], [{ requestId: 1 }], [[]]])("rejects %j", (body) => {
        expect(() => parseWorkRequest(body)).toThrow(ValidationError);
    });
});

describe("parseLoadRequest", () => {
    test("defaults", () => {
        expect(parseLoadRequest({ rate: 2, durationSeconds: 10 })).toEqual({ rate: 2, durationSeconds: 10, ttl: 5, timeoutMs: 5000 });
    });

    test.each([[{ rate: 0, durationSeconds: 1 }], [{ rate: 51, durationSeconds: 1 }], [{ rate: 1 }], [{ rate: 1, durationSeconds: 601 }]])(
        "rejects %j", (body) => {
            expect(() => parseLoadRequest(body)).toThrow(ValidationError);
        });
});
