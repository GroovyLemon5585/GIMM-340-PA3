const svgNamespace = "http://www.w3.org/2000/svg";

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
    for (const id of ["distanceGraph", "temperatureGraph"]) {
        const graph = document.getElementById(id);
        graph.replaceChildren(graphElement("text", {
            x: 300, y: 110, "text-anchor": "middle", class: "graph-message"
        }, message));
    }
}

function renderGraph(id, readings, field) {
    const graph = document.getElementById(id);
    const ordered = readings
        .filter((reading) => reading.id != null && Number.isFinite(Number(reading.id)))
        .slice()
        .sort((a, b) => Number(a.id) - Number(b.id));
    const points = ordered.map((reading) => {
        const raw = reading[field];
        const value = raw === null || raw === undefined || raw === "" ? null : Number(raw);
        return {
            id: Number(reading.id),
            value: value !== null && Number.isFinite(value) ? value : null
        };
    });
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
    renderGraph("distanceGraph", readings, "distance");
    renderGraph("temperatureGraph", readings, "temperature");
}
