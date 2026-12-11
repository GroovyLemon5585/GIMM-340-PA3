import { mock, test } from "node:test";
import assert from "node:assert/strict";

const routes = new Map();
const queries = [];
const app = {
    use() {},
    post(path, handler) { routes.set(`POST ${path}`, handler); },
    get(path, handler) { routes.set(`GET ${path}`, handler); },
    listen() {}
};
function express() { return app; }
express.json = () => () => {};
express.static = () => () => {};

mock.module("express", { defaultExport: express });
mock.module("mysql2/promise", {
    defaultExport: {
        createPool: () => ({
            execute: async (...args) => { queries.push(args); return [[]]; }
        })
    }
});

await import("../index.js");

async function request(method, path, body) {
    const response = {
        statusCode: 200,
        status(code) { this.statusCode = code; return this; },
        json(data) { this.body = data; return this; }
    };
    await routes.get(`${method} ${path}`)({ body }, response);
    return response;
}

test("sensor endpoint exposes DHT readings and accepts older senders", async () => {
    const initial = await request("GET", "/api/sensor");
    assert.deepEqual(initial.body, {
        distance: null, angle: null, temperature: null, humidity: null, time: null
    });

    let response = await request("POST", "/api/sensor", {
        distance: 25, temperature: 23.5, humidity: 51.2
    });
    assert.equal(response.statusCode, 200);
    let latest = (await request("GET", "/api/sensor")).body;
    assert.equal(latest.distance, 25);
    assert.equal(latest.angle, null);
    assert.equal(latest.temperature, 23.5);
    assert.equal(latest.humidity, 51.2);
    assert.equal(typeof latest.time, "number");
    assert.deepEqual(queries.at(-1)[1], [25, null]);

    response = await request("POST", "/api/sensor", { distance: 25 });
    assert.equal(response.statusCode, 200);
    latest = (await request("GET", "/api/sensor")).body;
    assert.equal(latest.temperature, null);
    assert.equal(latest.humidity, null);

    response = await request("POST", "/api/sensor", {
        distance: 25, temperature: 0, humidity: 0
    });
    assert.equal(response.statusCode, 200);
    latest = (await request("GET", "/api/sensor")).body;
    assert.equal(latest.temperature, 0);
    assert.equal(latest.humidity, 0);
});

test("sensor endpoint rejects invalid DHT readings without updating state", async () => {
    const previous = (await request("GET", "/api/sensor")).body;
    const queryCount = queries.length;
    for (const body of [
        { distance: 25, temperature: "23" },
        { distance: 25, temperature: Infinity },
        { distance: 25, humidity: -1 },
        { distance: 25, humidity: 101 },
        { distance: 25, humidity: "50" }
    ]) {
        const response = await request("POST", "/api/sensor", body);
        assert.equal(response.statusCode, 400);
        assert.ok(response.body.message);
    }
    assert.equal(queries.length, queryCount);
    assert.deepEqual((await request("GET", "/api/sensor")).body, previous);
});
