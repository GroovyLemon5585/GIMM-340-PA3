import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

test("dashboard displays temperature and humidity, including missing readings", async () => {
    const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
    const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
    const elements = new Map();
    const document = {
        getElementById(id) {
            if (!elements.has(id)) {
                elements.set(id, { textContent: "", innerHTML: "", addEventListener() {} });
            }
            return elements.get(id);
        }
    };
    let data = { distance: 25, angle: null, temperature: 0, humidity: 51.2, time: Date.now() };
    const context = {
        document,
        fetch: async (url) => ({
            ok: true,
            json: async () => url === "/api/readings" ? [] : data
        }),
        setInterval() {}
    };
    runInNewContext(script, context);
    await context.refresh();
    assert.equal(elements.get("temperature").textContent, "0.0");
    assert.equal(elements.get("humidity").textContent, "51.2");

    data = { distance: 25, angle: null, temperature: null, humidity: null, time: Date.now() };
    await context.refresh();
    assert.equal(elements.get("temperature").textContent, "--");
    assert.equal(elements.get("humidity").textContent, "--");
});
