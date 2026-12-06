// Random segment generator for the demo page.
//
// Segments are placed one at a time. A candidate is thrown away and redrawn if it
// would break one of the input assumptions that check() enforces:
//   - vertical or horizontal,
//   - colinear with a segment already placed,
//   - crossing at a point where two other segments already meet (three segments
//     through one point).
// Every accepted set therefore passes check() unchanged.

const GENERATOR_LIMITS = Object.freeze({
    maxCount: 150,
    maxCoord: 1000000,
    triesPerSegment: 2000,
    decimals: 2,
});

const GENERATOR_DEFAULTS = Object.freeze({
    count: 10,
    minLength: 20,
    maxLength: 60,
    coordMin: 0,
    coordMax: 100,
    integers: true,
    seed: "",
});

// ---------- Seeded random numbers ----------

// String -> 32-bit integer (FNV-1a), so any text can be used as a seed.
function hashSeed(text) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
}

// mulberry32: small, fast, good enough for picking test data.
function makeRandom(seedText) {
    let a = hashSeed(seedText);
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// ---------- Settings ----------

// Returns a list of problems with the settings (empty when they are usable). Each is
// { fields, message }, where fields names the settings involved.
function validateGeneratorSettings(s) {
    const errors = [];
    const L = GENERATOR_LIMITS;
    const isNum = (v) => typeof v === "number" && Number.isFinite(v);
    const add = (fields, message) => errors.push({ fields, message });

    if (!Number.isInteger(s.count) || s.count < 1 || s.count > L.maxCount) {
        add(["count"], `Number of segments must be a whole number from 1 to ${L.maxCount}.`);
    }

    const coordsOk = isNum(s.coordMin) && isNum(s.coordMax);
    if (!coordsOk) {
        add(["coordMin", "coordMax"].filter((k) => !isNum(s[k])), "Both coordinate limits must be numbers.");
    } else if (Math.abs(s.coordMin) > L.maxCoord || Math.abs(s.coordMax) > L.maxCoord) {
        add(["coordMin", "coordMax"], `Coordinates must stay between -${L.maxCoord} and ${L.maxCoord}.`);
    } else if (s.integers && (!Number.isInteger(s.coordMin) || !Number.isInteger(s.coordMax))) {
        add(["coordMin", "coordMax"], "With whole numbers on, the coordinate limits must be whole numbers.");
    } else if (s.coordMax - s.coordMin < (s.integers ? 1 : 0.01)) {
        add(["coordMin", "coordMax"], "The coordinate range is empty: \"to\" must be larger than \"from\".");
    }

    const lengthsOk = isNum(s.minLength) && isNum(s.maxLength);
    if (!lengthsOk) {
        add(["minLength", "maxLength"].filter((k) => !isNum(s[k])), "Minimum and maximum length must be numbers.");
    } else if (s.minLength <= 0) {
        add(["minLength"], "Minimum length must be greater than 0.");
    } else if (s.maxLength < s.minLength) {
        add(["maxLength"], "Maximum length must be at least the minimum length.");
    } else if (s.integers && s.maxLength < Math.SQRT2) {
        add(
            ["maxLength"],
            "With whole numbers the shortest possible segment is about 1.41 " +
            "(one step across and one step up), so the maximum length must be at least that."
        );
    }

    if (errors.length === 0) {
        const diagonal = (s.coordMax - s.coordMin) * Math.SQRT2;
        if (s.minLength > diagonal) {
            add(
                ["minLength"],
                `Minimum length ${s.minLength} does not fit: the longest segment possible in ` +
                `this coordinate range is the diagonal, about ${diagonal.toFixed(2)}.`
            );
        }
    }

    return errors;
}

// ---------- Generation ----------

// Spatial hash of intersection points, for the "three segments through one point" test.
class PointSet {
    constructor(tol) {
        this.tol = tol;
        this.cell = 1e-3;
        this.cells = new Map();
    }

    key(i, j) {
        return `${i},${j}`;
    }

    has(p) {
        const ci = Math.floor(p[0] / this.cell);
        const cj = Math.floor(p[1] / this.cell);
        for (let di = -1; di <= 1; di++) {
            for (let dj = -1; dj <= 1; dj++) {
                const bucket = this.cells.get(this.key(ci + di, cj + dj));
                if (bucket && bucket.some((q) => pointsEqual(p, q, this.tol))) return true;
            }
        }
        return false;
    }

    add(p) {
        const k = this.key(Math.floor(p[0] / this.cell), Math.floor(p[1] / this.cell));
        if (!this.cells.has(k)) this.cells.set(k, []);
        this.cells.get(k).push(p);
    }
}

// Draws one candidate segment that is inside the coordinate range, within the length
// limits, and neither vertical nor horizontal. Works in whole "ticks" (1 for whole
// numbers, 0.01 otherwise) so the printed coordinates stay short. Returns null if the
// draw misses; the caller simply tries again.
function drawCandidate(rand, s, scale) {
    const lo = Math.ceil(s.coordMin * scale - 1e-9);
    const hi = Math.floor(s.coordMax * scale + 1e-9);
    const span = hi - lo;
    const maxLen = Math.min(s.maxLength, (span / scale) * Math.SQRT2);

    const length = (s.minLength + rand() * (maxLen - s.minLength)) * scale;
    const angle = rand() * 2 * Math.PI;
    const dx = Math.round(length * Math.cos(angle));
    const dy = Math.round(length * Math.sin(angle));
    if (dx === 0 || dy === 0) return null;
    if (Math.abs(dx) > span || Math.abs(dy) > span) return null;

    const realLength = Math.hypot(dx, dy) / scale;
    if (realLength < s.minLength - 1e-9 || realLength > s.maxLength + 1e-9) return null;

    const pick = (from, to) => from + Math.floor(rand() * (to - from + 1));
    const x1 = pick(lo - Math.min(0, dx), hi - Math.max(0, dx));
    const y1 = pick(lo - Math.min(0, dy), hi - Math.max(0, dy));
    return [[x1 / scale, y1 / scale], [(x1 + dx) / scale, (y1 + dy) / scale]];
}

// Generates segments from validated settings. Returns { segs, seed, tries }.
// Throws an Error explaining what to change if the segments do not fit.
function generateSegments(settings) {
    const errors = validateGeneratorSettings(settings);
    if (errors.length > 0) throw new Error(errors.map((e) => e.message).join(" "));

    const seed = String(settings.seed ?? "").trim() || String(Math.floor(Math.random() * 1000000));
    const rand = makeRandom(seed);
    const scale = settings.integers ? 1 : 10 ** GENERATOR_LIMITS.decimals;

    const segs = [];
    const points = new PointSet(1e-9);
    let tries = 0;

    while (segs.length < settings.count) {
        let placed = false;
        for (let attempt = 0; attempt < GENERATOR_LIMITS.triesPerSegment && !placed; attempt++) {
            tries++;
            const seg = drawCandidate(rand, settings, scale);
            if (seg === null) continue;

            let ok = true;
            const newPoints = [];
            for (const other of segs) {
                if (orientation(other[0], other[1], seg[0]) === 0 &&
                    orientation(other[0], other[1], seg[1]) === 0) {
                    ok = false;  // colinear
                    break;
                }
                const p = checkerIntersectionPoint(other, seg);
                if (p === null) continue;
                if (points.has(p) || newPoints.some((q) => pointsEqual(p, q))) {
                    ok = false;  // a third segment through an existing crossing
                    break;
                }
                newPoints.push(p);
            }
            if (!ok) continue;

            segs.push(seg);
            for (const p of newPoints) points.add(p);
            placed = true;
        }

        if (!placed) {
            throw new Error(
                `Could only place ${segs.length} of ${settings.count} segments with these settings ` +
                `(seed ${seed}). Try fewer segments, a wider length range, a larger coordinate ` +
                `range, or turn off whole numbers.`
            );
        }
    }

    return { segs, seed, tries };
}

// Same text format as the input files: a count line, then "x1 y1 x2 y2" per line.
function segmentsToText(segs) {
    const lines = [String(segs.length)];
    for (const [[x1, y1], [x2, y2]] of segs) lines.push(`${x1} ${y1} ${x2} ${y2}`);
    return lines.join("\n");
}
