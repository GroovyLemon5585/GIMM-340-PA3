import { mock, test } from "node:test";
import assert from "node:assert/strict";

const routes = new Map();
const queries = [];
const readings = [];
const messages = [];
let databaseError = false;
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
            execute: async (...args) => {
                queries.push(args);
                if (databaseError) {
                    throw Object.assign(new Error("Database unavailable"), { code: "TEST_DB_ERROR" });
                }
                const [sql, values] = args;
                if (sql.startsWith("INSERT INTO final_readings")) {
                    readings.push({ id: readings.length + 1, distance: values[0], temp: values[1], humidity: values[2] });
                    return [{}];
                }
                if (sql.includes("FROM final_readings")) {
                    return [sql.includes("LIMIT 1000") ? [...readings].reverse() : readings.slice(-1)];
                }
                throw new Error(`Unexpected query: ${sql}`);
            }
        })
    }
});
mock.module(new URL("../twilio.js", import.meta.url), {
    namedExports: {
        sendSMS: async (message) => { messages.push(message); return { sid: "test-sid" }; }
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

test("sensor endpoint stores readings and reads the latest from final_readings", async () => {
    const initial = await request("GET", "/api/sensor");
    assert.deepEqual(initial.body, {
        distance: null, temperature: null, humidity: null
    });

    let response = await request("POST", "/api/sensor", {
        distance: 25, temperature: 23.5, humidity: 51.2
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(queries.at(-1), [
        "INSERT INTO final_readings (distance, temp, humidity) VALUES (?, ?, ?)",
        [25, 23.5, 51.2]
    ]);
    let latest = (await request("GET", "/api/sensor")).body;
    assert.equal(latest.distance, 25);
    assert.equal(latest.temperature, 23.5);
    assert.equal(latest.humidity, 51.2);
    assert.equal(queries.at(-1)[0], "SELECT distance, temp, humidity FROM final_readings ORDER BY id DESC LIMIT 1");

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

    readings.push({ id: 4, distance: "30", temp: "21", humidity: "60" });
    latest = (await request("GET", "/api/sensor")).body;
    assert.deepEqual(latest, { distance: 30, temperature: 21, humidity: 60 });
    const history = await request("GET", "/api/readings");
    assert.deepEqual(history.body[0], { id: 4, distance: "30", temperature: "21", humidity: "60" });
    assert.deepEqual(history.body[2], { id: 2, distance: 25, temperature: null, humidity: null });
    assert.equal(queries.at(-1)[0], "SELECT id, distance, temp, humidity FROM final_readings ORDER BY id DESC LIMIT 1000");

    const testDb = await request("GET", "/api/test-db");
    assert.equal(testDb.statusCode, 200);
    assert.equal(queries.at(-1)[0], "SELECT distance, temp, humidity FROM final_readings ORDER BY id DESC LIMIT 1");
});

test("sensor endpoint reports database failures", async () => {
    databaseError = true;
    try {
        const get = await request("GET", "/api/sensor");
        assert.equal(get.statusCode, 500);
        const post = await request("POST", "/api/sensor", { distance: 25 });
        assert.equal(post.statusCode, 500);
    } finally {
        databaseError = false;
    }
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

test("distance alerts and test messages work without angle handling", async () => {
    const previousPhone = process.env.MY_PHONE_NUMBER;
    process.env.MY_PHONE_NUMBER = "test-recipient";
    try {
        let response = await request("POST", "/api/sensor", { distance: 124, angle: "invalid" });
        assert.equal(response.statusCode, 200);
        assert.equal(messages.length, 0);

        response = await request("POST", "/api/sensor", { distance: 125 });
        assert.equal(response.statusCode, 200);
        assert.equal(messages.length, 1);
        assert.equal(messages[0].body, "Sensor alert: distance increased by 1 m.");

        response = await request("POST", "/api/sms", { to: "test-recipient", distance: 225 });
        assert.equal(response.statusCode, 200);
        assert.equal(response.body.body, "Sensor alert: distance increased by 100 cm.");

        response = await request("POST", "/api/sms/test", { distance: 25 });
        assert.equal(response.statusCode, 200);
        assert.match(response.body.body, /^Test SMS: distance: 25\b/);
        assert.doesNotMatch(response.body.body, /angle/i);
    } finally {
        if (previousPhone === undefined) {
            delete process.env.MY_PHONE_NUMBER;
        } else {
            process.env.MY_PHONE_NUMBER = previousPhone;
        }
    }
});
