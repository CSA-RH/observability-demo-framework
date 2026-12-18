"use strict";

// POST/GET/DELETE /load: POST /work to this same agent over HTTP at a fixed rate.

const axios = require("axios");

const MAX_IN_FLIGHT = 100;

function createLoadGenerator({ url, logger }) {
    let run = null;  // the current or last run; in-flight answers update the run they belong to

    const status = () => (run === null
        ? { running: false, sent: 0, ok: 0, failed: 0 }
        : { running: run.running, rate: run.rate, durationSeconds: run.durationSeconds,
            startedAt: run.startedAt, sent: run.sent, ok: run.ok, failed: run.failed });

    function stop() {
        if (run !== null && run.running) {
            clearInterval(run.timer);
            run.running = false;
            logger.info({ sent: run.sent, ok: run.ok, failed: run.failed }, "load stopped");
        }
        return status();
    }

    function fire(current) {
        current.sent += 1;
        if (current.inFlight >= MAX_IN_FLIGHT) {
            current.failed += 1;
            return;
        }
        current.inFlight += 1;
        axios.post(url, { ttl: current.ttl, timeoutMs: current.timeoutMs },
                   { timeout: current.timeoutMs + 2000, validateStatus: () => true })
            .then((response) => { if (response.status === 200) current.ok += 1; else current.failed += 1; })
            .catch(() => { current.failed += 1; })
            .finally(() => { current.inFlight -= 1; });
    }

    function start({ rate, durationSeconds, ttl, timeoutMs }) {
        stop();
        const current = {
            running: true, rate, durationSeconds, ttl, timeoutMs, startedAt: new Date().toISOString(),
            sent: 0, ok: 0, failed: 0, inFlight: 0, began: Date.now(), timer: null,
        };
        current.timer = setInterval(() => {
            if (Date.now() - current.began >= durationSeconds * 1000) {
                if (run === current) stop();
                return;
            }
            fire(current);
        }, 1000 / rate);
        run = current;
        logger.info({ rate, durationSeconds }, "load started");
        return status();
    }

    return { start, stop, status };
}

module.exports = { createLoadGenerator };
