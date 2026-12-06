(() => {
    "use strict";

    const SAMPLE_INPUT = [
        "10",
        "10 57 79 46",
        "12 32 95 19",
        "44 8 14 70",
        "97 74 68 17",
        "43 25 14 65",
        "61 11 16 6",
        "26 94 53 31",
        "100 53 25 21",
        "81 99 16 98",
        "35 78 70 93",
    ].join("\n");

    const COLORS = {
        background: "#ffffff",
        grid: "#eaeef2",
        frame: "#d0d7de",
        axisText: "#656d76",
        segment: "#afb8c1",
        label: "#656d76",
        active: "#0969da",
        sweep: "#cf222e",
        intersection: "#fa4549",
        intersectionEdge: "#1f2328",
        event: "#f0883e",
        focus: "#f0883e",
        pair: "#8250df",
        passed: "#8c959f",
    };

    const $ = (id) => document.getElementById(id);
    const els = {
        input: $("segments-input"),
        file: $("segments-file"),
        upload: $("upload-btn"),
        saveInput: $("save-input-btn"),
        run: $("run-btn"),
        sample: $("sample-btn"),
        download: $("download-btn"),
        title: $("viz-title"),
        note: $("step-note"),
        canvas: $("plane-canvas"),
        pseudoPanel: $("pseudo-panel"),
        statusPanel: $("status-panel"),
        queuePanel: $("queue-panel"),
        first: $("first-btn"),
        prevEvent: $("prev-event-btn"),
        prev: $("prev-btn"),
        play: $("play-btn"),
        next: $("next-btn"),
        nextEvent: $("next-event-btn"),
        last: $("last-btn"),
        scrubber: $("scrubber"),
        speed: $("speed"),
        speedLabel: $("speed-label"),
        consoleBox: $("console-box"),
        consoleLines: $("console-lines"),
        genForm: $("gen-form"),
        genMessage: $("gen-message"),
        genIntegers: $("gen-integers"),
        statSegments: $("stat-segments"),
        statEvents: $("stat-events"),
        statIntersections: $("stat-intersections"),
        outRows: $("out-rows"),
        outWrap: $("out-table-wrap"),
        logDetails: $("log-details"),
        logCount: $("log-count"),
    };

    // Generator settings -> their number inputs.
    const GEN_FIELDS = {
        count: $("gen-count"),
        minLength: $("gen-min-len"),
        maxLength: $("gen-max-len"),
        coordMin: $("gen-coord-min"),
        coordMax: $("gen-coord-max"),
    };
    const ctx = els.canvas.getContext("2d");
    const pseudoLines = [...els.pseudoPanel.querySelectorAll(".pc-line")];

    let state = null;
    let index = 0;
    let timer = null;
    let inputStem = "datapoints";
    let inputLabel = "sample (datapoints.txt)";

    // ---------- Labels ----------

    function compareSegments(a, b) {
        const fa = a.flat();
        const fb = b.flat();
        for (let i = 0; i < 4; i++) {
            if (fa[i] !== fb[i]) return fa[i] - fb[i];
        }
        return 0;
    }

    // Stable S1..Sn labels for each segment (sorted for determinism).
    function buildSegmentIds(segs) {
        return new Map([...segs].sort(compareSegments).map((seg, i) => [seg, i + 1]));
    }

    const name = (seg) => `S${state.segIds.get(seg)}`;
    const num = (v) => String(Number(v.toFixed(2)));
    const pt = ([x, y]) => `(${num(x)}, ${num(y)})`;

    function crossNames(segs) {
        return segs.map((s) => state.segIds.get(s)).sort((a, b) => a - b).map((i) => `S${i}`);
    }

    function eventLabel(event) {
        const x = event.point[0].toFixed(1);
        if (event.etype === EventType.INTERSECTION) {
            const [a, b] = crossNames(event.segs);
            return `cross ${a}\u00d7${b}  x=${x}`;
        }
        const kind = event.etype === EventType.RIGHT ? "start" : "end";
        return `${kind.padEnd(5)} ${name(event.segs[0])}  x=${x}`;
    }

    function eventPhrase(event) {
        if (event.etype === EventType.RIGHT) return `the start of ${name(event.segs[0])} (its right endpoint)`;
        if (event.etype === EventType.LEFT) return `the end of ${name(event.segs[0])} (its left endpoint)`;
        const [a, b] = crossNames(event.segs);
        return `the crossing of ${a} and ${b}`;
    }

    // ---------- What each step means ----------

    // Branch header line for each CheckIntersection call site.
    const CALL_BRANCH = {
        "start-below": ["start"],
        "start-above": ["start"],
        "end-check": ["end"],
        "cross-below": ["cross", "cross-test"],
        "cross-above": ["cross", "cross-test"],
    };

    const CHECK_LINES = {
        none: ["ci-null"],
        miss: ["ci-compute", "ci-test"],
        passed: ["ci-compute", "ci-test"],
        queued: ["ci-compute", "ci-test", "ci-insert"],
    };

    const present = (...segs) => segs.filter((s) => s !== null && s !== undefined);

    function describeCheck(step) {
        const [lo, hi] = step.pair;
        let lead;
        if (step.outcome === "none") {
            switch (step.call) {
                case "start-below": return `${name(hi)} has no segment below it in T, so there is nothing to check.`;
                case "start-above": return `${name(lo)} has no segment above it in T, so there is nothing to check.`;
                case "end-check": return "There was nothing on one side of the removed segment, so no new pair of neighbours needs checking.";
                case "cross-below": return `Nothing is below ${name(hi)} (now the lower one) in T, so there is nothing to check.`;
                case "cross-above": return `Nothing is above ${name(lo)} (now the upper one) in T, so there is nothing to check.`;
            }
        }
        switch (step.call) {
            case "start-below": lead = `Check ${name(hi)} against its new lower neighbour ${name(lo)}:`; break;
            case "start-above": lead = `Check ${name(lo)} against its new upper neighbour ${name(hi)}:`; break;
            case "end-check": lead = `${name(lo)} and ${name(hi)} are now neighbours, so check them:`; break;
            case "cross-below": lead = `${name(hi)} is now the lower one; check it against its new lower neighbour ${name(lo)}:`; break;
            case "cross-above": lead = `${name(lo)} is now the upper one; check it against its new upper neighbour ${name(hi)}:`; break;
        }
        if (step.outcome === "miss") return `${lead} they do not cross.`;
        if (step.outcome === "passed") {
            return `${lead} they cross at ${pt(step.point)}, but that is right of the sweep line ` +
                `(x = ${num(step.sweepX)}), so it was already handled. Nothing is queued.`;
        }
        const dup = step.duplicate
            ? " It was already in Q, so this copy will be skipped when it comes up."
            : "";
        return `${lead} they cross at ${pt(step.point)}, which is still ahead of the sweep line, ` +
            `so the crossing is added to Q.${dup}`;
    }

    // -> { active, context, text, focus, pair, removed }
    function describe(step) {
        const d = { active: [], context: [], text: "", focus: [], pair: [], removed: null };
        switch (step.kind) {
            case "init":
                d.active = ["init", "fill"];
                d.text = `Setup: Q gets a start event at each segment's right endpoint and an end event ` +
                    `at its left endpoint (${step.queue.length} events). T and I start empty, and the ` +
                    `sweep line starts at the right edge.`;
                break;
            case "pop":
                d.active = ["pop"];
                d.context = ["loop"];
                d.focus = step.event.segs;
                d.text = `Take the next event from Q: ${eventPhrase(step.event)} at ${pt(step.event.point)}. ` +
                    `Move the sweep line to x = ${num(step.sweepX)}.`;
                break;
            case "start-insert": {
                const { seg, below, above } = step;
                d.active = ["start-insert"];
                d.context = ["loop", "start"];
                d.focus = [seg];
                d.pair = present(below, above);
                let where;
                if (below && above) where = `It goes between ${name(below)} (below) and ${name(above)} (above).`;
                else if (below) where = `It goes above ${name(below)}, at the top of T.`;
                else if (above) where = `It goes below ${name(above)}, at the bottom of T.`;
                else where = `T was empty, so ${name(seg)} is its only segment.`;
                d.text = `Insert ${name(seg)} into T at its height on the sweep line. ${where}`;
                break;
            }
            case "end-neighbors": {
                const { seg, below, above } = step;
                d.active = ["end-neighbors"];
                d.context = ["loop", "end"];
                d.focus = [seg];
                d.pair = present(below, above);
                d.text = `Before removing ${name(seg)}, look up its neighbours in T: ` +
                    `a = ${above ? name(above) : "none"} (above), b = ${below ? name(below) : "none"} (below).`;
                break;
            }
            case "end-delete": {
                const { seg, below, above } = step;
                d.active = ["end-delete"];
                d.context = ["loop", "end"];
                d.removed = seg;
                d.pair = present(below, above);
                d.text = `Remove ${name(seg)} from T.` +
                    (below && above ? ` ${name(below)} and ${name(above)} are now next to each other.` : "");
                break;
            }
            case "check":
                d.active = [step.call, ...CHECK_LINES[step.outcome]];
                d.context = ["loop", ...CALL_BRANCH[step.call]];
                d.pair = present(...step.pair);
                d.text = describeCheck(step);
                break;
            case "cross-test": {
                const [a, b] = crossNames([step.seg1, step.seg2]);
                d.active = ["cross-test"];
                d.context = ["loop", "cross"];
                d.focus = [step.seg1, step.seg2];
                d.text = step.valid
                    ? `${a} and ${b} are both still in T, so this is a new intersection.`
                    : `This crossing of ${a} and ${b} was already handled by an earlier copy of the ` +
                      `same event, so the event is skipped.`;
                break;
            }
            case "cross-append":
                d.active = ["cross-append"];
                d.context = ["loop", "cross", "cross-test"];
                d.focus = [step.seg1, step.seg2];
                d.text = `Add ${pt(step.event.point)} to the output I. Intersections found so far: ${step.found}.`;
                break;
            case "cross-swap":
                d.active = ["cross-swap"];
                d.context = ["loop", "cross", "cross-test"];
                d.focus = [step.lower, step.upper];
                d.text = `Swap ${name(step.lower)} and ${name(step.upper)} in T: left of the crossing, ` +
                    `${name(step.lower)} is now below ${name(step.upper)}. ` +
                    `lower = ${name(step.lower)}, upper = ${name(step.upper)}.`;
                break;
            case "done":
                d.active = ["return"];
                d.text = `Q is empty, so the sweep is finished. It found ${step.found} ` +
                    `intersection${step.found === 1 ? "" : "s"}.`;
                break;
        }
        return d;
    }

    // ---------- Running the sweep ----------

    function captureSteps(planeSegments) {
        const steps = [];
        let eventNo = 0;
        const final = planeSweep(planeSegments, null, (step) => {
            if (step.kind === "pop") eventNo++;
            step.eventNo = eventNo;
            steps.push(step);
        });
        return { steps, final, totalEvents: eventNo };
    }

    function plotBounds(segs) {
        if (segs.length === 0) return { xlo: 0, xhi: 1, ylo: 0, yhi: 1 };
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const [[x1, y1], [x2, y2]] of segs) {
            minX = Math.min(minX, x1, x2);
            maxX = Math.max(maxX, x1, x2);
            minY = Math.min(minY, y1, y2);
            maxY = Math.max(maxY, y1, y2);
        }
        const padX = (maxX - minX) * 0.05 || 1;
        const padY = (maxY - minY) * 0.05 || 1;
        return { xlo: minX - padX, xhi: maxX + padX, ylo: minY - padY, yhi: maxY + padY };
    }

    function run() {
        pause();
        clearConsole();
        log.setVerbosity(Verbosity.NORMAL);
        log.start();

        log.info(`reading input: ${inputLabel}`);
        let planeSegments;
        try {
            planeSegments = parseSegments(els.input.value);
        } catch (e) {
            log.error(`failed to parse input: ${e.message}`);
            setState(null);
            return;
        }

        log.info(`parsed ${planeSegments.numSegs} segments; validating`);
        try {
            check(planeSegments);
        } catch (e) {
            log.error(`input check failed: ${e.message}`);
            setState(null);
            return;
        }
        log.info("input check passed");

        let captured;
        try {
            captured = captureSteps(planeSegments);
        } catch (e) {
            log.error(`sweep failed: ${e.message}`);
            setState(null);
            return;
        }
        const { steps, final, totalEvents } = captured;

        log.info(`found ${final.length} intersection${final.length === 1 ? "" : "s"} (listed in the table above)`);
        log.info(`done - ${totalEvents} events in ${steps.length - 1} steps; press Play or step through`);

        const found = foundRows(steps);
        setState({
            segs: planeSegments.segs,
            segIds: buildSegmentIds(planeSegments.segs),
            steps,
            final,
            totalEvents,
            bounds: plotBounds(planeSegments.segs),
            found,
            foundByEvent: new Map(found.map((r, i) => [r.eventNo, i])),
        });
    }

    // One entry per intersection, in the order found: the point, its two segments, the
    // event that found it, and the step where that event starts (to jump to).
    function foundRows(steps) {
        const rows = [];
        let eventStart = 0;
        steps.forEach((step, i) => {
            if (step.kind === "pop") eventStart = i;
            if (step.kind === "cross-append") {
                rows.push({
                    point: step.event.point,
                    segs: [step.seg1, step.seg2],
                    eventNo: step.eventNo,
                    stepIndex: eventStart,
                });
            }
        });
        return rows;
    }

    function setState(next) {
        state = next;
        index = 0;
        els.scrubber.max = state ? String(state.steps.length - 1) : "0";
        renderSummary();
        renderTable();
        render();
    }

    // ---------- Rendering: canvas ----------

    function niceStep(range, target) {
        const raw = range / target;
        const mag = 10 ** Math.floor(Math.log10(raw));
        const norm = raw / mag;
        return (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
    }

    const formatTick = (v) => String(Number(v.toPrecision(12)));

    function strokeLine(x1, y1, x2, y2) {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
    }

    function circle(x, y, r) {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
    }

    function sweepLineX(step) {
        if (step.kind === "init") return state.bounds.xhi;
        if (step.kind === "done") return state.bounds.xlo;
        return step.sweepX;
    }

    function draw(step, d) {
        const w = els.canvas.clientWidth;
        const h = els.canvas.clientHeight;
        ctx.fillStyle = COLORS.background;
        ctx.fillRect(0, 0, w, h);
        if (!state) return;

        const { xlo, xhi, ylo, yhi } = state.bounds;
        const margin = { left: 40, right: 14, top: 14, bottom: 28 };
        const plotW = w - margin.left - margin.right;
        const plotH = h - margin.top - margin.bottom;
        const scale = Math.min(plotW / (xhi - xlo), plotH / (yhi - ylo));
        const ox = margin.left + (plotW - (xhi - xlo) * scale) / 2;
        const oy = margin.top + (plotH - (yhi - ylo) * scale) / 2;
        const px = (x) => ox + (x - xlo) * scale;
        const py = (y) => oy + (yhi - y) * scale;
        const box = { left: px(xlo), right: px(xhi), top: py(yhi), bottom: py(ylo) };
        const drawSeg = ([[x1, y1], [x2, y2]]) => strokeLine(px(x1), py(y1), px(x2), py(y2));

        // Grid and tick labels
        ctx.lineWidth = 1;
        ctx.strokeStyle = COLORS.grid;
        ctx.fillStyle = COLORS.axisText;
        ctx.font = "10px sans-serif";

        const xStep = niceStep(xhi - xlo, 8);
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        for (let x = Math.ceil(xlo / xStep) * xStep; x <= xhi; x += xStep) {
            const X = Math.round(px(x)) + 0.5;
            strokeLine(X, box.top, X, box.bottom);
            ctx.fillText(formatTick(x), X, box.bottom + 6);
        }

        const yStep = niceStep(yhi - ylo, 8);
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        for (let y = Math.ceil(ylo / yStep) * yStep; y <= yhi; y += yStep) {
            const Y = Math.round(py(y)) + 0.5;
            strokeLine(box.left, Y, box.right, Y);
            ctx.fillText(formatTick(y), box.left - 6, Y);
        }

        ctx.strokeStyle = COLORS.frame;
        ctx.strokeRect(box.left, box.top, box.right - box.left, box.bottom - box.top);

        ctx.save();
        ctx.beginPath();
        ctx.rect(box.left, box.top, box.right - box.left, box.bottom - box.top);
        ctx.clip();

        // All segments
        ctx.strokeStyle = COLORS.segment;
        ctx.lineWidth = 1;
        state.segs.forEach(drawSeg);

        // Segments in the sweep status
        ctx.strokeStyle = COLORS.active;
        ctx.lineWidth = 2.4;
        step.status.forEach(drawSeg);

        // Neighbours / pair being checked, then the event's own segment(s)
        ctx.strokeStyle = COLORS.pair;
        ctx.lineWidth = 3.2;
        d.pair.forEach(drawSeg);

        ctx.strokeStyle = COLORS.focus;
        ctx.lineWidth = 3.2;
        d.focus.forEach(drawSeg);
        if (d.removed) {
            ctx.setLineDash([6, 5]);
            drawSeg(d.removed);
            ctx.setLineDash([]);
        }

        // Segment ids at midpoints
        ctx.font = "10px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        for (const [seg, sid] of state.segIds) {
            const [[x1, y1], [x2, y2]] = seg;
            const X = px((x1 + x2) / 2);
            const Y = py((y1 + y2) / 2);
            const highlighted = d.focus.includes(seg) || d.pair.includes(seg) || d.removed === seg;
            ctx.font = highlighted ? "bold 11px sans-serif" : "10px sans-serif";
            ctx.fillStyle = "rgba(255, 255, 255, 0.8)";
            const tw = ctx.measureText(`S${sid}`).width;
            ctx.fillRect(X - tw / 2 - 2, Y - 7, tw + 4, 14);
            ctx.fillStyle = highlighted ? COLORS.intersectionEdge : COLORS.label;
            ctx.fillText(`S${sid}`, X, Y);
        }

        // Sweep line
        ctx.strokeStyle = COLORS.sweep;
        ctx.lineWidth = 1.6;
        const sx = px(sweepLineX(step));
        strokeLine(sx, box.top, sx, box.bottom);

        // Crossings waiting in the queue
        ctx.strokeStyle = COLORS.pair;
        ctx.lineWidth = 1.3;
        for (const e of step.queue) {
            if (e.etype !== EventType.INTERSECTION) continue;
            circle(px(e.point[0]), py(e.point[1]), 4);
            ctx.stroke();
        }

        // Intersections found so far (I only grows, so they are a prefix of the result)
        ctx.fillStyle = COLORS.intersection;
        ctx.strokeStyle = COLORS.intersectionEdge;
        ctx.lineWidth = 0.8;
        for (const [x, y] of state.final.slice(0, step.found)) {
            circle(px(x), py(y), 4);
            ctx.fill();
            ctx.stroke();
        }

        // Result of the current CheckIntersection
        if (step.kind === "check" && step.point) {
            const X = px(step.point[0]);
            const Y = py(step.point[1]);
            if (step.outcome === "queued") {
                ctx.fillStyle = COLORS.pair;
                circle(X, Y, 4.5);
                ctx.fill();
                ctx.strokeStyle = COLORS.pair;
                ctx.lineWidth = 1.5;
                circle(X, Y, 9);
                ctx.stroke();
            } else {
                ctx.strokeStyle = COLORS.passed;
                ctx.lineWidth = 2;
                strokeLine(X - 6, Y - 6, X + 6, Y + 6);
                strokeLine(X - 6, Y + 6, X + 6, Y - 6);
            }
        }

        // Current event (start, end, or intersection)
        if (step.event) {
            ctx.strokeStyle = COLORS.event;
            ctx.lineWidth = 2.5;
            circle(px(step.event.point[0]), py(step.event.point[1]), 8);
            ctx.stroke();
        }

        ctx.restore();
    }

    // ---------- Rendering: text panels ----------

    function row(text, cls) {
        const div = document.createElement("span");
        div.className = cls ? `row ${cls}` : "row";
        div.textContent = text;
        return div;
    }

    // Keep child visible inside panel's own scroll box (without scrolling the page).
    // With no child to show, optionally go back to the top.
    function scrollIntoPanel(panel, child, resetToTop) {
        if (!child) {
            if (resetToTop) panel.scrollTop = 0;
            return;
        }
        const top = child.offsetTop;
        const bottom = top + child.offsetHeight;
        if (top < panel.scrollTop || bottom > panel.scrollTop + panel.clientHeight) {
            panel.scrollTop = Math.max(0, top - panel.clientHeight / 3);
        }
    }

    function renderStatus(step, d) {
        const panel = els.statusPanel;
        if (step.status.length === 0) {
            panel.replaceChildren(row("(empty)"));
            return;
        }
        let firstHit = null;
        const rows = step.status.slice().reverse().map((seg) => { // top -> bottom
            const cls = d.focus.includes(seg) ? "row-focus" : d.pair.includes(seg) ? "row-pair" : "";
            const r = row(name(seg), cls);
            if (cls && !firstHit) firstHit = r;
            return r;
        });
        panel.replaceChildren(...rows);
        scrollIntoPanel(panel, firstHit, true);
    }

    function renderQueue(step) {
        const panel = els.queuePanel;
        const rows = [];
        if (step.event) rows.push(row(`now: ${eventLabel(step.event)}`, "row-current"));
        let added = null;
        for (const e of step.queue) {
            const isNew = step.kind === "check" && step.outcome === "queued" && e.point === step.point;
            const r = row(eventLabel(e), isNew ? "row-pair" : "");
            if (isNew) added = r;
            rows.push(r);
        }
        if (step.queue.length === 0) rows.push(row("(empty)"));
        panel.replaceChildren(...rows);
        scrollIntoPanel(panel, added, true);
    }

    function renderPseudo(d) {
        let firstActive = null;
        for (const line of pseudoLines) {
            const id = line.dataset.line;
            const active = id !== undefined && d.active.includes(id);
            line.classList.toggle("pc-active", active);
            line.classList.toggle("pc-context", !active && id !== undefined && d.context.includes(id));
            if (active && !firstActive) firstActive = line;
        }
        scrollIntoPanel(els.pseudoPanel, firstActive, false);
    }

    // Plain text, with segment names (S12) set in bold monospace.
    function renderNote(text) {
        const parts = text.split(/(S\d+)/);
        els.note.replaceChildren(...parts.map((part, i) => {
            if (i % 2 === 0) return document.createTextNode(part);
            const span = document.createElement("span");
            span.className = "seg";
            span.textContent = part;
            return span;
        }));
    }

    function render() {
        const hasState = state !== null;
        const lastIndex = hasState ? state.steps.length - 1 : 0;

        if (hasState) {
            const step = state.steps[index];
            const d = describe(step);
            const eventPart = step.event
                ? `event ${step.eventNo}/${state.totalEvents} (${eventLabel(step.event).replace(/\s+/g, " ")})`
                : `event ${step.eventNo}/${state.totalEvents}`;
            els.title.textContent =
                `Step ${index}/${lastIndex}  \u00b7  ${eventPart}  \u00b7  ` +
                `intersections found: ${step.found} of ${state.final.length}`;
            renderNote(d.text);
            renderPseudo(d);
            renderStatus(step, d);
            renderQueue(step);
            draw(step, d);
            updateTable(step);
        } else {
            els.title.textContent = "Plane sweep \u2014 no valid input";
            renderNote("This input could not be used; the system log under Output says why.");
            renderPseudo({ active: [], context: [] });
            els.statusPanel.replaceChildren(row("(empty)"));
            els.queuePanel.replaceChildren(row("(empty)"));
            draw(null, null);
        }

        els.scrubber.value = String(index);
        els.scrubber.disabled = !hasState;
        els.first.disabled = !hasState || index === 0;
        els.prevEvent.disabled = !hasState || index === 0;
        els.prev.disabled = !hasState || index === 0;
        els.next.disabled = !hasState || index === lastIndex;
        els.nextEvent.disabled = !hasState || index === lastIndex;
        els.last.disabled = !hasState || index === lastIndex;
        els.play.disabled = !hasState;
        els.download.disabled = !hasState;
        els.saveInput.disabled = els.input.value.trim() === "";
    }

    function resizeCanvas() {
        const dpr = window.devicePixelRatio || 1;
        const { width, height } = els.canvas.getBoundingClientRect();
        els.canvas.width = Math.round(width * dpr);
        els.canvas.height = Math.round(height * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        render();
    }

    // ---------- Playback ----------

    function go(i) {
        if (!state) return;
        index = Math.max(0, Math.min(i, state.steps.length - 1));
        render();
    }

    // Start of the next event (or the final step).
    function nextEventIndex() {
        let i = index + 1;
        while (i < state.steps.length - 1 && state.steps[i].kind !== "pop") i++;
        return i;
    }

    // Start of the current event, or of the previous one if already there.
    function prevEventIndex() {
        let i = index - 1;
        while (i > 0 && state.steps[i].kind !== "pop") i--;
        return i;
    }

    function play() {
        if (!state) return;
        if (index >= state.steps.length - 1) go(0);
        els.play.textContent = "Pause";
        timer = setInterval(() => {
            if (index >= state.steps.length - 1) {
                pause();
                return;
            }
            go(index + 1);
        }, Number(els.speed.value));
    }

    function pause() {
        clearInterval(timer);
        timer = null;
        els.play.textContent = "Play";
    }

    // ---------- Output: summary and intersections table ----------

    function renderSummary() {
        const dash = "\u2013";
        els.statSegments.textContent = state ? String(state.segs.length) : dash;
        els.statEvents.textContent = state ? String(state.totalEvents) : dash;
        els.statIntersections.textContent = state ? String(state.final.length) : dash;
    }

    function cell(text, cls, title) {
        const td = document.createElement("td");
        if (cls) td.className = cls;
        if (title) td.title = title;
        td.textContent = text;
        return td;
    }

    function emptyRow(text) {
        const tr = document.createElement("tr");
        tr.className = "empty-row";
        const td = cell(text);
        td.colSpan = 5;
        tr.appendChild(td);
        return tr;
    }

    // Built once per run; render() only updates the row classes.
    function renderTable() {
        els.outWrap.scrollTop = 0;
        if (!state) {
            els.outRows.replaceChildren(emptyRow("No results (the input could not be used)."));
            return;
        }
        if (state.found.length === 0) {
            els.outRows.replaceChildren(emptyRow("No intersections: none of the segments cross."));
            state.rowEls = [];
            return;
        }
        state.rowEls = state.found.map((r, i) => {
            const [x, y] = r.point;
            const tr = document.createElement("tr");
            tr.dataset.step = String(r.stepIndex);
            const jump = document.createElement("button");
            jump.type = "button";
            jump.className = "link-btn";
            jump.textContent = `event ${r.eventNo}`;
            const at = cell("");
            at.appendChild(jump);
            tr.append(
                cell(String(i + 1), "num"),
                cell(x.toFixed(2), "num", formatCoord(x)),
                cell(y.toFixed(2), "num", formatCoord(y)),
                cell(crossNames(r.segs).join(" \u00d7 "), "segs"),
                at
            );
            return tr;
        });
        els.outRows.replaceChildren(...state.rowEls);
    }

    // Grey out rows not found yet; highlight the crossing the current event handles.
    function updateTable(step) {
        const current = state.foundByEvent.get(step.eventNo);
        const currentIndex = step.event && step.event.etype === EventType.INTERSECTION ? current : undefined;
        state.rowEls.forEach((tr, i) => {
            const cls = i === currentIndex ? "is-current" : i < step.found ? "" : "is-pending";
            if (tr.className !== cls) tr.className = cls;
        });
        scrollIntoPanel(els.outWrap, currentIndex === undefined ? null : state.rowEls[currentIndex], false);
    }

    // ---------- Output: system log ----------

    let logLines = 0;
    let logErrors = 0;

    function updateLogCount() {
        els.logCount.textContent = logErrors > 0
            ? `(${logErrors} error${logErrors === 1 ? "" : "s"})`
            : `(${logLines} line${logLines === 1 ? "" : "s"})`;
        els.logCount.classList.toggle("error", logErrors > 0);
    }

    function appendConsole(text, level) {
        const div = document.createElement("div");
        div.className = level === "error" ? "console-line error" : "console-line";
        div.textContent = text;
        els.consoleLines.appendChild(div);
        logLines++;
        if (level === "error") {
            logErrors++;
            els.logDetails.open = true;  // errors are shown without having to open the log
        }
        updateLogCount();
        els.consoleBox.scrollTop = els.consoleBox.scrollHeight;
    }

    function clearConsole() {
        els.consoleLines.replaceChildren();
        logLines = 0;
        logErrors = 0;
        updateLogCount();
    }

    // ---------- Random segments ----------

    function readGeneratorSettings() {
        const settings = { integers: els.genIntegers.checked, seed: $("gen-seed").value };
        for (const [key, input] of Object.entries(GEN_FIELDS)) {
            const text = input.value.trim();
            settings[key] = text === "" ? NaN : Number(text);
        }
        return settings;
    }

    // Shown under the generator when there is no message to report.
    const GEN_HINT = els.genMessage.textContent;

    function showGeneratorMessage(text, isError, badFields = []) {
        els.genMessage.textContent = text || GEN_HINT;
        els.genMessage.classList.toggle("error", isError);
        for (const [key, input] of Object.entries(GEN_FIELDS)) {
            const bad = badFields.includes(key);
            input.classList.toggle("invalid", bad);
            input.setAttribute("aria-invalid", String(bad));
        }
    }

    function generateAndRun() {
        const settings = readGeneratorSettings();
        const errors = validateGeneratorSettings(settings);
        if (errors.length > 0) {
            showGeneratorMessage(errors.map((e) => e.message).join(" "), true, errors.flatMap((e) => e.fields));
            return;
        }

        let result;
        try {
            result = generateSegments(settings);
        } catch (e) {
            showGeneratorMessage(e.message, true);
            return;
        }

        const { segs, seed } = result;
        const seeded = settings.seed.trim() !== "";
        showGeneratorMessage(
            `Generated ${segs.length} segment${segs.length === 1 ? "" : "s"} with seed ${seed}.` +
            (seeded ? "" : " Enter it as the seed to get the same set again."),
            false
        );
        els.input.value = segmentsToText(segs);
        inputStem = `random_${seed.replace(/[^A-Za-z0-9_-]+/g, "_")}`;
        inputLabel = `random segments (seed ${seed})`;
        run();
    }

    // ---------- Wiring ----------

    log.setSink(appendConsole);

    els.run.addEventListener("click", () => {
        inputLabel = "text box";
        run();
    });

    els.genForm.addEventListener("submit", (e) => {
        e.preventDefault();
        generateAndRun();
    });

    // Whole-number mode only allows whole-number coordinate limits.
    els.genIntegers.addEventListener("change", () => {
        const step = els.genIntegers.checked ? "1" : "any";
        GEN_FIELDS.coordMin.step = step;
        GEN_FIELDS.coordMax.step = step;
    });

    els.sample.addEventListener("click", () => {
        showGeneratorMessage("", false);
        els.input.value = SAMPLE_INPUT;
        inputStem = "datapoints";
        inputLabel = "sample (datapoints.txt)";
        run();
    });

    els.upload.addEventListener("click", () => els.file.click());

    els.file.addEventListener("change", async () => {
        const file = els.file.files[0];
        if (!file) return;
        showGeneratorMessage("", false);
        els.input.value = await file.text();
        inputStem = file.name.replace(/\.[^.]*$/, "") || "segments";
        inputLabel = file.name;
        els.file.value = "";
        run();
    });

    function saveText(fileName, text) {
        const blob = new Blob([text], { type: "text/plain" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 0);
    }

    els.download.addEventListener("click", () => {
        if (!state) return;
        saveText(`${inputStem}_intersection.txt`, formatIntersections(state.final));
    });

    // The input being shown, in the input file format (loads back with Upload).
    els.saveInput.addEventListener("click", () => {
        const text = els.input.value.trim();
        if (text === "") return;
        saveText(`${inputStem}.txt`, `${text}\n`);
    });

    // A table row (or its "event N" button) jumps to the start of that event and brings
    // the visualization into view.
    els.outRows.addEventListener("click", (e) => {
        const tr = e.target instanceof Element ? e.target.closest("tr[data-step]") : null;
        if (!tr || !state) return;
        pause();
        go(Number(tr.dataset.step));
        els.title.scrollIntoView({ behavior: "smooth", block: "start" });
    });

    els.first.addEventListener("click", () => { pause(); go(0); });
    els.prevEvent.addEventListener("click", () => { pause(); go(prevEventIndex()); });
    els.prev.addEventListener("click", () => { pause(); go(index - 1); });
    els.next.addEventListener("click", () => { pause(); go(index + 1); });
    els.nextEvent.addEventListener("click", () => { pause(); go(nextEventIndex()); });
    els.last.addEventListener("click", () => { pause(); go(Infinity); });
    els.play.addEventListener("click", () => (timer === null ? play() : pause()));
    els.scrubber.addEventListener("input", () => { pause(); go(Number(els.scrubber.value)); });

    // Arrow keys step; Shift+arrow jumps a whole event. Ignored while typing.
    document.addEventListener("keydown", (e) => {
        if (!state || e.altKey || e.ctrlKey || e.metaKey) return;
        if (e.target instanceof Element && e.target.closest("input, textarea, select")) return;
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        e.preventDefault();
        pause();
        if (e.key === "ArrowRight") go(e.shiftKey ? nextEventIndex() : index + 1);
        else go(e.shiftKey ? prevEventIndex() : index - 1);
    });

    els.speed.addEventListener("input", () => {
        els.speedLabel.textContent = `${els.speed.value} ms`;
        if (timer !== null) {
            pause();
            play();
        }
    });

    new ResizeObserver(resizeCanvas).observe(els.canvas);

    els.input.value = SAMPLE_INPUT;
    run();
})();
