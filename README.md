# Plane Sweep Algorithm Pedagogical Aid

An interactive, browser-based visualization of the plane-sweep algorithm for finding all intersections among a set of line segments. Built for CSCI 716 - Computational Geometry.

**Live site:** https://ha1797.github.io/csci716_computational-geometry/

The site is plain HTML, CSS, and JavaScript. There is no build step, framework, or server, and everything runs in the browser.

## Pages

| Page | Description |
|---|---|
| `index.html` | Project background: problem description, algorithm and pseudo-code, timeline, references |
| `demo.html` | The interactive visualizer |

## Running Locally

Open `demo.html` directly in a browser. No server is needed.

## Using the Visualizer

1. **Provide input:** generate random segments, click **Load Sample** to bring back the example the page opens with, or click **Upload Segments (.txt)** to load your own file (see Input Format). **Download Segments (.txt)** saves the segments being shown in the same format, so a generated set can be kept and uploaded again later.
   - **Generate random segments:** set the number of segments, the minimum and maximum length, the coordinate range, and whether coordinates are whole numbers (otherwise 2 decimal places), then click **Generate & Run** (this also runs the sweep). Segments that would break the input rules (vertical, horizontal, colinear, or a third segment through an existing crossing) are redrawn automatically; if the settings leave no room, it stops and says what to change. Leave **Seed** blank for a new set each time; the seed used is shown, and entering it again reproduces the same set.
   - **Manual input (turned off):** the text box with **Run Sweep** (for typing or pasting segments) is still in `demo.html` but hidden, since the generator is simpler to use. To turn it back on, remove `hidden` from `#manual-input` and from the two `.manual-input-note` items in the instructions. Uploaded or typed input is parsed and validated before the sweep runs; problems are shown in the system log.
2. The page opens with the sample input already run.
3. Step through the algorithm one action at a time with **Step ‹ / ›**, jump a whole event with **Event ‹‹ / ››**, or press **Play**. **First / Last** and the slider jump anywhere. The arrow keys also step (Shift + arrow jumps an event). **Delay** controls playback speed.
4. Under **Output**, click **Download** to save the results as `<name>_intersection.txt` (full precision, same format as the command-line tool).

### What You See

- **Step note (above the plane):** one sentence explaining the current action, e.g. which segment is inserted, which pair is checked, and whether their crossing is queued.
- **Plane (left):** all segments in gray, segments currently in the sweep-line status in blue, the sweep line in red, intersections found so far as red dots, crossings waiting in the queue as hollow purple circles, and the event currently being processed (start, end, or intersection) circled in orange. The event's own segment is orange (dashed once it is removed), and its neighbours or the pair being checked are purple.
- **Pseudo-code (right):** the algorithm from the Background page, with the line being run highlighted and the surrounding loop/branch shaded.
- **Sweep-Line Status T (bottom left):** segments crossing the sweep line, ordered top to bottom, with the same orange/purple highlights.
- **Event Queue Q (bottom right):** the event being processed, then pending events in the order they will be processed. A crossing that was just queued is highlighted.
- **Step line (above the plane):** the step and event number and the intersections found so far, as *k of N*.
- **Output:**
  - **Summary:** the number of segments, events, and intersections.
  - **Intersections table:** every intersection in the order found, with x and y (2 decimals; hover for the full value), the two segments, and the event that found it. Click a row to jump to that event. While stepping, rows not found yet are grey and the crossing being handled is highlighted.
  - **System log:** folded by default (it opens by itself on an error); shows what happened during the run and any parse or validation errors.

The sweep line moves from **right to left**.

## Input Format

The first line is the number of segments. Each following line is one segment as `x1 y1 x2 y2`:

```
3
10 57 79 46
12 32 95 19
44 8 14 70
```

Input is rejected if:

- the segment count doesn't match the number of segment lines,
- any segment is vertical or horizontal,
- any two segments are colinear, or
- three or more segments meet at the same point.

## Output Format

The downloaded file has the number of intersections on the first line, then one `x y` point per line in the order they were found:

```
2
82.52166118912459 45.542575440693156
70.93519968676586 22.769185591229444
```

## Project Structure

```
├── index.html          Background page
├── demo.html           Visualizer page
├── styles.css          Shared styles
└── js/
    ├── log.js          Timestamped logging to the on-page console
    ├── models.js       Event types, SweepEvent, EventQueue (binary heap)
    ├── geometry.js     Segment intersection point
    ├── sweep-status.js Sweep-line status (skip list ordered by y at the sweep line)
    ├── parser.js       Input parsing
    ├── checker.js      Input validation
    ├── generator.js    Random segment generator (seeded, follows the input rules)
    ├── output.js       Intersection file formatting
    ├── driver.js       The plane-sweep algorithm (optionally reports each pseudo-code step)
    └── visualize.js    Canvas rendering, panels, and playback controls
```

Scripts are loaded as classic `<script>` tags in dependency order (not ES modules), so the page also works when opened from the file system.

## Complexity

With *n* segments and *I* intersections, the sweep processes 2*n* endpoint events and *I* intersection events, each in O(log *n*) (expected, for the skip list). Total: **O((n + I) log n)** time.

## References

- de Berg, M., Cheong, O., van Kreveld, M., & Overmars, M. (2008). *Computational Geometry: Algorithms and Applications* (3rd ed.). Springer.
- Course Notes

## Author

Hoja Arzanesh (ha1797@rit.edu)
