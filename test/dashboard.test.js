import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

test("dashboard displays temperature and humidity, including missing readings", async () => {
    const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
    const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
    const elements = new Map();
    function element() {
        return {
            textContent: "", innerHTML: "", children: [],
            addEventListener() {},
            appendChild(child) { this.children.push(child); }
        };
    }
    const document = {
        getElementById(id) {
            if (!elements.has(id)) {
                elements.set(id, element());
            }
            return elements.get(id);
        },
        createElement() { return element(); }
    };
    let data = { distance: 25, angle: null, temperature: 0, humidity: 51.2, time: Date.now() };
    let sensorOk = true;
    const context = {
        document,
        fetch: async (url) => ({
            ok: url === "/api/readings" || sensorOk,
            json: async () => url === "/api/readings" ? [] : data
        }),
        setInterval() {}
    };
    runInNewContext(script, context);
    await context.refresh();
    assert.equal(elements.get("distance").textContent, "25.00");
    assert.doesNotMatch(html, /angle/i);

    context.renderEntries([
        { id: 1, distance: 25, temperature: 0, humidity: 51.2 },
        { id: 2, distance: 26, temperature: null, humidity: null }
    ]);
    const rows = elements.get("entries").children;
    assert.deepEqual(rows[0].children.map((cell) => cell.textContent), [1, 25, 0, 51.2]);
    assert.deepEqual(rows[1].children.map((cell) => cell.textContent), [2, 26, "--", "--"]);

    data = { distance: 25, angle: null, temperature: null, humidity: null, time: Date.now() };
    await context.refresh();
    sensorOk = false;
    await context.refresh();
    assert.equal(elements.get("status").textContent, "Unable to load sensor data");
});
