"use strict";

// Which downstream peers a /work call goes to, per routing policy.

/** Returns a selector for one config: () => peers to call. Round-robin state lives in the closure,
 *  so a new config starts over. `random` defaults to Math.random (tests inject their own). */
function createSelector(config, random = Math.random) {
    const peers = config.downstream;
    let next = 0;

    return function select() {
        if (peers.length === 0) return [];
        switch (config.routing) {
            case "all":
                return peers;
            case "random":
                return [peers[Math.floor(random() * peers.length)]];
            case "round-robin": {
                const peer = peers[next % peers.length];
                next += 1;
                return [peer];
            }
            case "weighted": {
                const total = peers.reduce((sum, peer) => sum + peer.weight, 0);
                let ticket = random() * total;
                for (const peer of peers) {
                    ticket -= peer.weight;
                    if (ticket < 0) return [peer];
                }
                return [peers[peers.length - 1]];
            }
            default:
                throw new Error(`unknown routing ${config.routing}`);
        }
    };
}

module.exports = { createSelector };
