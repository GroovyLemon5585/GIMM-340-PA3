import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

test("dashboard displays temperature, including missing readings", async () => {
    const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
    const graphScript = await readFile(new URL("../graphs.js", import.meta.url), "utf8");
    const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
    const elements = new Map();
    function element() {
        return {
            textContent: "", innerHTML: "", children: [], attributes: {},
            addEventListener() {},
            appendChild(child) { this.children.push(child); },
            replaceChildren(...children) { this.children = children; },
            setAttribute(name, value) { this.attributes[name] = String(value); }
        };
    }
    const document = {
        getElementById(id) {
            if (!elements.has(id)) {
                elements.set(id, element());
            }
            return elements.get(id);
        },
        createElement() { return element(); },
        createElementNS(_namespace, name) {
            const result = element();
            result.tagName = name;
            return result;
        }
    };
    let data = { distance: 25, temperature: 0 };
    let sensorOk = true;
    const context = {
        document,
        fetch: async (url) => ({
            ok: url === "/api/readings" || sensorOk,
            json: async () => url === "/api/readings" ? [] : data
        }),
        setInterval() {}
    };
    runInNewContext(graphScript, context);
    runInNewContext(script, context);
    await context.refresh();
    assert.equal(elements.get("distance").textContent, "25.00");
    assert.doesNotMatch(html, /angle/i);
    assert.doesNotMatch(html, /humidity/i);

    context.renderEntries([
        { id: 1, distance: 25, temperature: 0 },
        { id: 2, distance: 26, temperature: null }
    ]);
    const rows = elements.get("entries").children;
    assert.deepEqual(rows[0].children.map((cell) => cell.textContent), [1, 25, 0]);
    assert.deepEqual(rows[1].children.map((cell) => cell.textContent), [2, 26, "--"]);

    data = { distance: 25, temperature: null };
    await context.refresh();
    sensorOk = false;
    await context.refresh();
    assert.equal(elements.get("status").textContent, "Unable to load sensor data");
});

test("graphs order readings, preserve missing-value gaps and handle empty data", async () => {
    const script = await readFile(new URL("../graphs.js", import.meta.url), "utf8");
    const graphs = new Map();
    const document = {
        getElementById(id) {
            if (!graphs.has(id)) graphs.set(id, { children: [], replaceChildren(...children) { this.children = children; }, appendChild(child) { this.children.push(child); } });
            return graphs.get(id);
        },
        createElementNS(_namespace, name) {
            return {
                tagName: name, attributes: {}, textContent: "",
                setAttribute(key, value) { this.attributes[key] = String(value); }
            };
        }
    };
    const context = { document };
    runInNewContext(script, context);
    context.renderGraphs([
        { id: 4, distance: 30, temperature: 20 },
        { id: 3, distance: 20, temperature: null },
        { id: 2, distance: 10, temperature: 0 },
        { id: 1, distance: 0, temperature: -10 }
    ]);

    const distance = graphs.get("distanceGraph").children;
    const temperature = graphs.get("temperatureGraph").children;
    assert.equal(distance.find((item) => item.tagName === "path").attributes.d.match(/M/g).length, 1);
    assert.equal(temperature.find((item) => item.tagName === "path").attributes.d.match(/M/g).length, 2);
    assert.ok(temperature.some((item) => item.tagName === "circle"));
    assert.ok(distance.some((item) => item.textContent === "1"));
    assert.ok(distance.some((item) => item.textContent === "4"));

    context.renderGraphs([]);
    assert.equal(graphs.get("distanceGraph").children[0].textContent, "No readings available");
    context.renderGraphs([{ id: 1, distance: 0, temperature: null }]);
    assert.ok(graphs.get("distanceGraph").children.some((item) => item.tagName === "circle"));
    assert.equal(graphs.get("distanceGraph").children.find((item) => item.textContent === "1").attributes.x, "325");
    assert.equal(graphs.get("temperatureGraph").children[0].textContent, "No readings available");
});

test("table still displays readings when the graph script is unavailable", async () => {
    const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
    const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
    const elements = new Map();
    function element() {
        return {
            textContent: "", innerHTML: "", children: [], hidden: true,
            addEventListener() {},
            appendChild(child) { this.children.push(child); }
        };
    }
    const document = {
        getElementById(id) {
            if (!elements.has(id)) elements.set(id, element());
            return elements.get(id);
        },
        createElement() { return element(); }
    };
    const context = {
        document,
        console: { error() {} },
        fetch: async (url) => ({
            ok: true,
            json: async () => url === "/api/readings"
                ? [{ id: 1, distance: 25, temperature: 22 }]
                : { distance: 25, temperature: 22 }
        }),
        setInterval() {}
    };
    runInNewContext(script, context);
    await context.loadEntries();
    assert.equal(elements.get("count").textContent, 1);
    const row = elements.get("entries").children.at(-1);
    assert.deepEqual(row.children.map((cell) => cell.textContent), [1, 25, 22]);
    assert.equal(elements.get("graphStatus").hidden, false);
    assert.equal(elements.get("graphStatus").textContent, "Unable to display graphs");
});
