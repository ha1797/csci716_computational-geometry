// Tolerance on the segment parameters t and u for treating a crossing as being at an
// endpoint (absorbs floating-point rounding only).
const ENDPOINT_EPS = 1e-12;

function intersectionPoint(seg1, seg2) {
    const [[x1, y1], [x2, y2]] = seg1;
    const [[x3, y3], [x4, y4]] = seg2;

    const dx1 = x2 - x1;
    const dy1 = y2 - y1;
    const dx2 = x4 - x3;
    const dy2 = y4 - y3;

    const denom = dx1 * dy2 - dy1 * dx2;
    if (denom === 0) return null; // Parallel or colinear segments

    const t = ((x3 - x1) * dy2 - (y3 - y1) * dx2) / denom;
    const u = ((x3 - x1) * dy1 - (y3 - y1) * dx1) / denom;

    if (t < -ENDPOINT_EPS || t > 1 + ENDPOINT_EPS || u < -ENDPOINT_EPS || u > 1 + ENDPOINT_EPS) {
        return null; // No intersection within the segments
    }

    // The segments touch at an endpoint (an endpoint lies on the other segment, or
    // they share one). Return that endpoint exactly: x1 + t * dx1 can be off by a
    // rounding error, and the sweep must see the touch at the very same x as the
    // endpoint's own event or it would skip it as already passed.
    if (Math.abs(t) <= ENDPOINT_EPS) return [x1, y1];
    if (Math.abs(t - 1) <= ENDPOINT_EPS) return [x2, y2];
    if (Math.abs(u) <= ENDPOINT_EPS) return [x3, y3];
    if (Math.abs(u - 1) <= ENDPOINT_EPS) return [x4, y4];

    return [x1 + t * dx1, y1 + t * dy1];
}
