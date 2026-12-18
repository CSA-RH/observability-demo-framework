const { createSelector } = require("../app/routing");
const { parseConfig } = require("../app/config");

const config = (routing, downstream) => parseConfig({ routing, downstream });
const names = (peers) => peers.map((peer) => peer.name);

test("no peers, no calls", () => {
    expect(createSelector(config("random", []))()).toEqual([]);
});

test("all calls every peer", () => {
    expect(names(createSelector(config("all", [{ name: "b" }, { name: "c" }]))())).toEqual(["b", "c"]);
});

test("random picks one peer from the random number", () => {
    const select = createSelector(config("random", [{ name: "b" }, { name: "c" }]), () => 0.75);
    expect(names(select())).toEqual(["c"]);
});

test("round-robin cycles and starts over with a new config", () => {
    const peers = [{ name: "b" }, { name: "c" }, { name: "d" }];
    const select = createSelector(config("round-robin", peers));
    expect([select(), select(), select(), select()].map((p) => p[0].name)).toEqual(["b", "c", "d", "b"]);
    expect(names(createSelector(config("round-robin", peers))())).toEqual(["b"]);
});

test("weighted follows the weights", () => {
    const peers = [{ name: "b", weight: 1 }, { name: "c", weight: 3 }];
    expect(names(createSelector(config("weighted", peers), () => 0.2)())).toEqual(["b"]);
    expect(names(createSelector(config("weighted", peers), () => 0.3)())).toEqual(["c"]);
    expect(names(createSelector(config("weighted", peers), () => 0.999)())).toEqual(["c"]);
});
