function buildEventQueue(planeSegments) {
    const eq = new EventQueue();

    for (const seg of planeSegments.segs) {
        const [[x1, y1], [x2, y2]] = seg;
        let rightPt;
        let leftPt;
        if (x1 > x2) {
            rightPt = [x1, y1];
            leftPt = [x2, y2];
        } else {
            rightPt = [x2, y2];
            leftPt = [x1, y1];
        }

        eq.push(new SweepEvent(rightPt, EventType.RIGHT, [seg]));
        eq.push(new SweepEvent(leftPt, EventType.LEFT, [seg]));
    }

    return eq;
}

// CheckIntersection from the pseudo-code: queue the crossing of a and b if it is
// still ahead of (left of) the sweep line. Returns what happened, for the step view.
//   outcome: "none" (a or b is null), "miss" (no crossing), "passed" (crossing is
//   right of the sweep line), or "queued". duplicate is only computed when tracing.
function checkIntersection(eventQueue, a, b, sweepX, trace = false) {
    if (a === null || b === null) return { outcome: "none", point: null, duplicate: false };
    const pt = intersectionPoint(a, b);
    if (pt === null) return { outcome: "miss", point: null, duplicate: false };
    if (pt[0] > sweepX) return { outcome: "passed", point: pt, duplicate: false };
    const duplicate = trace && eventQueue.hasIntersection(a, b);
    eventQueue.push(new SweepEvent(pt, EventType.INTERSECTION, [a, b]));
    return { outcome: "queued", point: pt, duplicate };
}

// Nudge for comparing segments just right (+) or just left (-) of the sweep line.
// Two segments meeting at the event point (a crossing, a shared endpoint, or an
// endpoint on another segment) have equal y there; nudging makes their order
// match the side the status list currently reflects.
const SWEEP_EPS = 1e-9;

// Sweeps right to left.
// onEvent(event, sweepX, statusSegs, intersections, queue) fires after each event.
// onStep(step) fires after every pseudo-code action, for the step-by-step view. Each
// step has kind, event, sweepX, status (bottom -> top), queue (in pop order), found
// (intersections so far) and kind-specific fields; see the step(...) calls below.
function planeSweep(planeSegments, onEvent = null, onStep = null) {
    const eventQueue = buildEventQueue(planeSegments);
    const status = new SweepStatus();
    const intersections = [];
    const tracing = onStep !== null;

    let event = null;
    let sweepX = Infinity;
    let queueKey = null;
    let queueSnap = null;
    const step = (kind, details = {}) => {
        // Re-snapshot the queue only when it changed (push bumps counter, pop shrinks it).
        const key = `${eventQueue.counter}:${eventQueue.length}`;
        if (key !== queueKey) {
            queueKey = key;
            queueSnap = eventQueue.snapshot();
        }
        onStep({
            kind,
            event,
            sweepX,
            status: status.toList(),
            queue: queueSnap,
            found: intersections.length,
            ...details,
        });
    };

    const totalEvents = eventQueue.length;
    let processed = 0;
    const progressStep = Math.max(1, Math.floor(totalEvents / 20));

    log.verbose(`event queue initialized with ${totalEvents} events`);
    log.info("running plane sweep");
    if (tracing) step("init");

    while (!eventQueue.isEmpty()) {
        event = eventQueue.pop();
        processed++;
        sweepX = event.point[0];
        status.setSweepX(sweepX);
        if (tracing) step("pop");

        if (log.getVerbosity() >= Verbosity.VERBOSE && processed % progressStep === 0) {
            log.verbose(
                `  ${processed}/${totalEvents} events, ` +
                `status size ${status.length}, ` +
                `${intersections.length} intersections so far`
            );
        }

        if (event.etype === EventType.RIGHT) {
            const seg = event.segs[0];
            // The list still holds the order right of x; a segment starting on
            // another one ties with it at x, so place it by the order at x + eps.
            status.setSweepX(sweepX + SWEEP_EPS);
            status.insert(seg);
            const below = status.predecessor(seg);
            const above = status.successor(seg);
            if (tracing) step("start-insert", { seg, below, above });

            const r1 = checkIntersection(eventQueue, below, seg, sweepX, tracing);
            if (tracing) step("check", { call: "start-below", pair: [below, seg], ...r1 });
            const r2 = checkIntersection(eventQueue, above, seg, sweepX, tracing);
            if (tracing) step("check", { call: "start-above", pair: [seg, above], ...r2 });

        } else if (event.etype === EventType.LEFT) {
            const seg = event.segs[0];
            // Any crossing at this endpoint has already been swapped, so the list
            // holds the order left of x; search by it so a tied segment is found.
            status.setSweepX(sweepX - SWEEP_EPS);
            const below = status.predecessor(seg);
            const above = status.successor(seg);
            if (tracing) step("end-neighbors", { seg, below, above });
            status.delete(seg);
            if (tracing) step("end-delete", { seg, below, above });

            const r = checkIntersection(eventQueue, below, above, sweepX, tracing);
            if (tracing) step("check", { call: "end-check", pair: [below, above], ...r });

        } else if (event.etype === EventType.INTERSECTION) {
            const [seg1, seg2] = event.segs;

            status.setSweepX(sweepX + SWEEP_EPS);
            const valid = status.find(seg1) && status.find(seg2);
            if (tracing) step("cross-test", { seg1, seg2, valid });

            if (valid) {
                intersections.push(event.point);
                if (tracing) step("cross-append", { seg1, seg2 });

                // Swap across the crossing: remove the pair while the pre-crossing
                // order is still valid, then reinsert on the far side.
                status.delete(seg1);
                status.delete(seg2);
                status.setSweepX(sweepX - SWEEP_EPS);
                status.insert(seg1);
                status.insert(seg2);

                let lower;
                let upper;
                if (status.successor(seg1) === seg2) {
                    lower = seg1;
                    upper = seg2;
                } else {
                    lower = seg2;
                    upper = seg1;
                }
                if (tracing) step("cross-swap", { lower, upper });

                const below = status.predecessor(lower);
                const above = status.successor(upper);
                const r1 = checkIntersection(eventQueue, below, lower, sweepX, tracing);
                if (tracing) step("check", { call: "cross-below", pair: [below, lower], ...r1 });
                const r2 = checkIntersection(eventQueue, above, upper, sweepX, tracing);
                if (tracing) step("check", { call: "cross-above", pair: [upper, above], ...r2 });
            }
        }

        if (onEvent !== null) {
            status.setSweepX(sweepX);
            onEvent(event, sweepX, status.toList(), intersections, eventQueue.snapshot());
        }
    }

    event = null;
    if (tracing) step("done");

    log.verbose(
        `sweep complete: processed ${processed} events, ` +
        `found ${intersections.length} intersections`
    );

    return intersections;
}
