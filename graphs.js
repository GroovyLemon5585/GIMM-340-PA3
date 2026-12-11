const svgNamespace = "http://www.w3.org/2000/svg";
const temperatureRangeButton = document.getElementById("temperatureRangeButton");
const temperatureRangeControls = document.getElementById("temperatureRangeControls");
const temperatureRangeStart = document.getElementById("temperatureRangeStart");
const temperatureRangeEnd = document.getElementById("temperatureRangeEnd");
const temperatureRangeLabel = document.getElementById("temperatureRangeLabel");
let temperatureReadings = [];
let temperatureRangeEnabled = false;
let followLatestTemperature = true;
let temperatureStartId = null;
let temperatureEndId = null;

function graphElement(name, attributes, text) {
    const element = document.createElementNS(svgNamespace, name);
    for (const [key, value] of Object.entries(attributes)) {
        element.setAttribute(key, value);
    }
    if (text !== undefined) {
        element.textContent = text;
    }
    return element;
}

function showGraphMessage(message) {
    temperatureReadings = [];
    temperatureRangeStart.disabled = true;
    temperatureRangeEnd.disabled = true;
    temperatureRangeLabel.textContent = message;
    for (const id of ["distanceGraph", "temperatureGraph"]) {
        const graph = document.getElementById(id);
        graph.replaceChildren(graphElement("text", {
            x: 300, y: 110, "text-anchor": "middle", class: "graph-message"
        }, message));
    }
}

function updateTemperatureGraph() {
    if (!temperatureRangeEnabled) {
        renderGraph("temperatureGraph", temperatureReadings, "temperature");
        return;
    }

    const count = temperatureReadings.length;
    temperatureRangeStart.disabled = count === 0;
    temperatureRangeEnd.disabled = count === 0;
    const maximumIndex = String(Math.max(0, count - 1));
    if (temperatureRangeStart.max !== maximumIndex) temperatureRangeStart.max = maximumIndex;
    if (temperatureRangeEnd.max !== maximumIndex) temperatureRangeEnd.max = maximumIndex;
    if (count === 0) {
        temperatureRangeLabel.textContent = "No readings available";
        renderGraph("temperatureGraph", [], "temperature");
        return;
    }

    let start;
    let end;
    if (followLatestTemperature) {
        start = Math.max(0, count - 100);
        end = count - 1;
    } else {
        start = temperatureReadings.findIndex((reading) => Number(reading.id) >= temperatureStartId);
        if (start === -1) start = count - 1;
        end = count - 1;
        while (end > 0 && Number(temperatureReadings[end].id) > temperatureEndId) end--;
        if (end < start) end = start;
    }

    temperatureStartId = Number(temperatureReadings[start].id);
    temperatureEndId = Number(temperatureReadings[end].id);
    if (temperatureRangeStart.value !== String(start)) temperatureRangeStart.value = start;
    if (temperatureRangeEnd.value !== String(end)) temperatureRangeEnd.value = end;
    temperatureRangeStart.setAttribute("aria-valuetext", `Reading ${temperatureStartId}`);
    temperatureRangeEnd.setAttribute("aria-valuetext", `Reading ${temperatureEndId}`);
    const pointCount = end - start + 1;
    const label = `Readings ${temperatureStartId}–${temperatureEndId} (${pointCount} ${pointCount === 1 ? "point" : "points"})`;
    if (temperatureRangeLabel.textContent !== label) temperatureRangeLabel.textContent = label;
    renderGraph("temperatureGraph", temperatureReadings.slice(start, end + 1), "temperature");
}

temperatureRangeButton.addEventListener("click", () => {
    temperatureRangeEnabled = !temperatureRangeEnabled;
    temperatureRangeControls.hidden = !temperatureRangeEnabled;
    temperatureRangeButton.setAttribute("aria-pressed", String(temperatureRangeEnabled));
    temperatureRangeButton.textContent = temperatureRangeEnabled ? "Close range" : "Select range";
    if (temperatureRangeEnabled) followLatestTemperature = true;
    updateTemperatureGraph();
});

function changeTemperatureRange(changedStart) {
    if (temperatureReadings.length === 0) return;
    let start = Number(temperatureRangeStart.value);
    let end = Number(temperatureRangeEnd.value);
    if (start > end) {
        if (changedStart) start = end;
        else end = start;
    }
    followLatestTemperature = false;
    temperatureStartId = Number(temperatureReadings[start].id);
    temperatureEndId = Number(temperatureReadings[end].id);
    updateTemperatureGraph();
}

temperatureRangeStart.addEventListener("input", () => changeTemperatureRange(true));
temperatureRangeEnd.addEventListener("input", () => changeTemperatureRange(false));

function renderGraph(id, readings, field, scatter = false) {
    const graph = document.getElementById(id);
    const ordered = readings
        .filter((reading) => reading.id != null && Number.isFinite(Number(reading.id)))
        .slice()
        .sort((a, b) => Number(a.id) - Number(b.id));
    let points = ordered.map((reading) => {
        const raw = reading[field];
        const value = raw === null || raw === undefined || raw === "" ? null : Number(raw);
        return {
            id: Number(reading.id),
            value: value !== null && Number.isFinite(value) ? value : null
        };
    });
    if (scatter) {
        const averaged = [];
        for (let i = 0; i < points.length; i += 100) {
            const group = points.slice(i, i + 100);
            const valid = group.filter((point) => point.value !== null);
            if (valid.length === 0) continue;
            averaged.push({
                id: group.reduce((sum, point) => sum + point.id, 0) / group.length,
                value: valid.reduce((sum, point) => sum + point.value, 0) / valid.length
            });
        }
        points = averaged;
    }
    const values = points.filter((point) => point.value !== null).map((point) => point.value);
    graph.replaceChildren();

    if (values.length === 0) {
        graph.appendChild(graphElement("text", {
            x: 300, y: 110, "text-anchor": "middle", class: "graph-message"
        }, "No readings available"));
        return;
    }

    const left = 70;
    const right = 580;
    const top = 20;
    const bottom = 175;
    const minimum = Math.min(...values);
    const maximum = Math.max(...values);
    const padding = minimum === maximum ? Math.max(Math.abs(minimum) * 0.1, 1) : (maximum - minimum) * 0.1;
    const low = minimum - padding;
    const high = maximum + padding;
    const firstId = points[0].id;
    const lastId = points[points.length - 1].id;
    const x = (point) => firstId === lastId
        ? (left + right) / 2
        : left + (point.id - firstId) / (lastId - firstId) * (right - left);
    const y = (point) => bottom - (point.value - low) / (high - low) * (bottom - top);

    for (let tick = 0; tick <= 2; tick++) {
        const position = top + (bottom - top) * tick / 2;
        const value = high - (high - low) * tick / 2;
        graph.appendChild(graphElement("line", {
            x1: left, y1: position, x2: right, y2: position, class: "graph-grid"
        }));
        graph.appendChild(graphElement("text", {
            x: left - 8, y: position + 4, "text-anchor": "end", class: "graph-label"
        }, value.toFixed(1)));
    }

    graph.appendChild(graphElement("text", {
        x: firstId === lastId ? (left + right) / 2 : left,
        y: 196, "text-anchor": "middle", class: "graph-label"
    }, String(firstId)));
    if (lastId !== firstId) {
        graph.appendChild(graphElement("text", {
            x: right, y: 196, "text-anchor": "middle", class: "graph-label"
        }, String(lastId)));
    }
    graph.appendChild(graphElement("text", {
        x: (left + right) / 2, y: 218, "text-anchor": "middle", class: "graph-label"
    }, "Reading ID"));

    if (scatter) {
        if (points.length > 1) {
            const n = points.length;
            const meanX = points.reduce((sum, point) => sum + point.id, 0) / n;
            const meanY = points.reduce((sum, point) => sum + point.value, 0) / n;
            const spread = points.reduce((sum, point) => sum + (point.id - meanX) ** 2, 0);
            const slope = spread === 0 ? 0 : points.reduce((sum, point) => sum + (point.id - meanX) * (point.value - meanY), 0) / spread;
            const fit = (id) => meanY + slope * (id - meanX);
            graph.appendChild(graphElement("line", {
                x1: left, y1: y({ value: fit(firstId) }),
                x2: right, y2: y({ value: fit(lastId) }),
                class: "graph-trend"
            }));
        }
        for (const point of points) {
            graph.appendChild(graphElement("circle", {
                cx: x(point), cy: y(point), r: 3, class: "graph-point"
            }));
        }
        return;
    }

    let path = "";
    let previousValue = false;
    for (let i = 0; i < points.length; i++) {
        const point = points[i];
        if (point.value === null) {
            previousValue = false;
            continue;
        }
        path += `${previousValue ? "L" : "M"} ${x(point)} ${y(point)} `;
        if (!previousValue && (i === points.length - 1 || points[i + 1].value === null)) {
            graph.appendChild(graphElement("circle", {
                cx: x(point), cy: y(point), r: 3, class: "graph-point"
            }));
        }
        previousValue = true;
    }
    graph.appendChild(graphElement("path", { d: path, class: "graph-line" }));
}

function renderGraphs(readings) {
    renderGraph("distanceGraph", readings, "distance", true);
    temperatureReadings = readings
        .filter((reading) => reading.id != null && Number.isFinite(Number(reading.id)))
        .slice()
        .sort((a, b) => Number(a.id) - Number(b.id))
        .slice(-1000);
    updateTemperatureGraph();
}
