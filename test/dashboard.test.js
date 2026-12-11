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
        querySelector() { return element(); },
        createDocumentFragment() { return element(); },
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
    const rows = elements.get("entries").children[0].children;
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
            if (!graphs.has(id)) graphs.set(id, {
                children: [], attributes: {}, listeners: {},
                replaceChildren(...children) { this.children = children; },
                appendChild(child) { this.children.push(child); },
                setAttribute(key, value) { this.attributes[key] = String(value); },
                addEventListener(name, callback) { this.listeners[name] = callback; }
            });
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
        { id: 3, distance: null, temperature: null },
        { id: 2, distance: 10, temperature: 0 },
        { id: 1, distance: 0, temperature: -10 }
    ]);

    const distance = graphs.get("distanceGraph").children;
    const temperature = graphs.get("temperatureGraph").children;
    assert.equal(distance.filter((item) => item.tagName === "circle").length, 1);
    assert.equal(distance.filter((item) => item.tagName === "line" && item.attributes.class === "graph-trend").length, 0);
    context.renderGraphs(Array.from({ length: 250 }, (_, i) => ({ id: i + 1, distance: 10, temperature: 1 })));
    assert.equal(graphs.get("distanceGraph").children.filter((item) => item.tagName === "circle").length, 3);
    const trendChildren = graphs.get("distanceGraph").children;
    assert.ok(trendChildren.findIndex((item) => item.attributes.class === "graph-trend") <
        trendChildren.findIndex((item) => item.tagName === "circle"));
    context.renderGraphs([
        { id: 4, distance: 30, temperature: 20 },
        { id: 3, distance: null, temperature: null },
        { id: 2, distance: 10, temperature: 0 },
        { id: 1, distance: 0, temperature: -10 }
    ]);
    assert.equal(temperature.find((item) => item.tagName === "path").attributes.d.match(/M/g).length, 2);
    assert.ok(temperature.some((item) => item.tagName === "circle"));

    context.renderGraphs([]);
    assert.equal(graphs.get("distanceGraph").children[0].textContent, "No readings available");
    context.renderGraphs([{ id: 1, distance: 0, temperature: null }]);
    assert.ok(graphs.get("distanceGraph").children.some((item) => item.tagName === "circle"));
    assert.equal(graphs.get("distanceGraph").children.find((item) => item.textContent === "1").attributes.x, "325");
    assert.equal(graphs.get("temperatureGraph").children[0].textContent, "No readings available");
});

test("temperature range starts with 100 and lets both endpoints select up to 1000 readings", async () => {
    const script = await readFile(new URL("../graphs.js", import.meta.url), "utf8");
    const elements = new Map();
    const document = {
        getElementById(id) {
            if (!elements.has(id)) elements.set(id, {
                children: [], attributes: {}, listeners: {},
                replaceChildren(...children) { this.children = children; },
                appendChild(child) { this.children.push(child); },
                setAttribute(key, value) { this.attributes[key] = String(value); },
                addEventListener(name, callback) { this.listeners[name] = callback; }
            });
            return elements.get(id);
        },
        createElementNS() {
            return { setAttribute() {}, textContent: "" };
        }
    };
    const context = { document };
    runInNewContext(script, context);
    const readings = Array.from({ length: 1000 }, (_, index) => ({
        id: index + 1, distance: index, temperature: index
    })).reverse();
    context.renderGraphs(readings);
    const button = elements.get("temperatureRangeButton");
    const start = elements.get("temperatureRangeStart");
    const end = elements.get("temperatureRangeEnd");
    const label = elements.get("temperatureRangeLabel");

    button.listeners.click();
    assert.equal(button.attributes["aria-pressed"], "true");
    assert.equal(elements.get("temperatureRangeControls").hidden, false);
    assert.equal(label.textContent, "Readings 901–1000 (100 points)");

    start.value = 0;
    start.listeners.input();
    assert.equal(label.textContent, "Readings 1–1000 (1000 points)");
    end.value = 99;
    end.listeners.input();
    assert.equal(label.textContent, "Readings 1–100 (100 points)");

    context.renderGraphs([{ id: 1001, distance: 0, temperature: 0 }, ...readings.slice(0, 999)]);
    assert.equal(label.textContent, "Readings 2–100 (99 points)");

    button.listeners.click();
    assert.equal(elements.get("temperatureRangeControls").hidden, true);
    button.listeners.click();
    assert.equal(label.textContent, "Readings 902–1001 (100 points)");

    context.renderGraphs([]);
    assert.equal(start.disabled, true);
    assert.equal(end.disabled, true);
    assert.equal(label.textContent, "No readings available");
    context.renderGraphs(readings.slice(-10));
    assert.equal(start.disabled, false);
    assert.equal(label.textContent, "Readings 1–10 (10 points)");
    end.value = 2;
    end.listeners.input();
    start.value = 7;
    start.listeners.input();
    assert.equal(label.textContent, "Readings 3–3 (1 point)");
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
    const log = { scrollTop: 0, clientHeight: 300, scrollHeight: 1000, listeners: {},
        addEventListener(name, callback) { this.listeners[name] = callback; } };
    const document = {
        querySelector() { return log; },
        createDocumentFragment() { return element(); },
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
    const row = elements.get("entries").children.at(-1).children[0];
    assert.deepEqual(row.children.map((cell) => cell.textContent), [1, 25, 22]);
    assert.equal(elements.get("graphStatus").hidden, false);
    assert.equal(elements.get("graphStatus").textContent, "Unable to display graphs");

    const body = elements.get("entries");
    body.children = [];
    context.renderEntries(Array.from({ length: 1200 }, (_, i) => ({ id: 1200 - i, distance: 1, temperature: 1 })));
    const loaded = () => body.children.reduce((sum, child) => sum + (child.children.length > 3 ? child.children.length : 1), 0);
    assert.equal(loaded(), 500);
    log.scrollTop = 0;
    log.listeners.scroll();
    assert.equal(loaded(), 500);
    log.scrollTop = 700;
    log.listeners.scroll();
    assert.equal(loaded(), 1000);
    log.listeners.scroll();
    log.listeners.scroll();
    assert.equal(loaded(), 1200);
});
