/* What we build: three large drawings, each settling into its card.

   Everything is read from the scroll position alone, so scrolling back up plays it
   backwards. The file has six parts:

     1. Lines          small tools for curves and pen strokes
     2. Shapes         small tools for the parts of a drawing
     3. The drawings   one function for each: research, pipelines, record
     4. The outlines   the line that becomes the edge of a card
     5. The cards      what each card does, from its own 0 to 1
     6. The section    measuring, timing, and the drawing loop

   The drawings are SVG, inside the cards. Each can be drawn large (on its `stage`, the free
   space of the screen), small (in its card), or anywhere between. index.html holds the small,
   finished pictures for visitors without scripts or motion, so a change to a drawing belongs
   there too; checks/check-page.mjs compares them.
   shared/animation.js explains the drawing loop. */
(() => {
  'use strict';

  const section = document.getElementById('what-we-build');
  if (!section) return;
  const pinnedArea = section.querySelector('.pinned-area');
  const page = section.querySelector('.page-width');
  const heading = section.querySelector('h2');
  const row = section.querySelector('.cards');

  const { clamp, mix, smoothStep, seededRandom, reducedMotion } = Parallax;

  /* ---- Settings ----
     While pinned, the story is counted in screens scrolled since the section reached the top.
     The drawings overlap on purpose: the next one starts while the last is still settling. */
  const ROW_OPENS = [-.46, -.02];          // the row of cards moves down to make room for a drawing
  const ROW_CLOSES = 1.88;                 // and starts to move back up; how long it takes depends on the screen
  const STORY = [
    [-.5, .55],                            // 1. research
    [.31, 1.34],                           // 2. pipelines
    [1.1, null],                           // 3. record; it ends with the section
  ];
  const SIDE_BY_SIDE_FROM = 880;           // pixels wide; matches what-we-build.css
  const SHORTEST_STAGE = 165;              // pixels; with less room, each card draws inside itself instead
  const TALLEST_STAGE = 470;               // pixels, on screens of ordinary height
  const EMPTY_AT_MOST = .1;                // of the screen, under the pinned cards; on taller screens the drawing grows to keep to it,
  const TALLEST_SHAPE = .7;                // but never past this share of its own width
  const REPLAY_MS = 1300;                  // pointing at a finished card draws it once more
  const SMALL_WIDTH = 168;                 // of a drawing in its card, in pixels, as in index.html
  const SOFT_END = 70;                     // pixels over which the end of an outline thins to nothing

  /* ==== 1. Lines ====
     A point is [x, y] and a line is a list of points. A timed line also has the moment at
     which the pen passes each point; any rising numbers will do, such as lengths. */

  /** Steady in the middle and soft at both ends. @param {number} start @param {number} end @param {number} value @returns {number} 0 to 1 */
  const glide = (start, end, value) => {
    const share = clamp((value - start) / (end - start));
    return .55 * share + .45 * share * share * (3 - 2 * share);
  };
  /** @param {number} number @returns {number} */
  const round = (number) => Math.round(number * 100) / 100;
  /** @param {number[]} point @returns {string} as SVG writes it */
  const written = ([x, y]) => `${round(x)} ${round(y)}`;
  /** @param {number[]} from @param {number[]} to @param {number} shareX @param {number} [shareY] @returns {number[]} a point between two others */
  const between = (from, to, shareX, shareY = shareX) => [mix(from[0], to[0], shareX), mix(from[1], to[1], shareY)];
  /** @param {number} start @param {number} end @param {number} moment @returns {number} can be outside 0 to 1 */
  const shareOf = (start, end, moment) => (moment - start) / ((end - start) || 1);

  /** A smooth line through some points. @param {number[][]} points @param {number} pieces between two points @returns {number[][]} */
  const curveThrough = (points, pieces) => {
    const last = points.length - 1;
    const at = (index) => points[clamp(index, 0, last)];
    const curve = [];
    for (let i = 0; i < last; i += 1) {
      const [before, start, end, after] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      for (let piece = 0; piece < pieces; piece += 1) {
        const t = piece / pieces;
        const t2 = t * t;
        const t3 = t2 * t;
        curve.push([0, 1].map((axis) => (2 * t3 - 3 * t2 + 1) * start[axis]
          + (t3 - 2 * t2 + t) * .5 * (end[axis] - before[axis])
          + (-2 * t3 + 3 * t2) * end[axis]
          + (t3 - t2) * .5 * (after[axis] - start[axis])));
      }
    }
    curve.push(points[last]);
    return curve;
  };
  /** A line that leaves one point, bends toward two others and arrives at the last.
      @param {number[]} from @param {number[]} toward @param {number[]} toward2 @param {number[]} to @param {number} share @returns {number[]} */
  const bezierAt = (from, toward, toward2, to, share) => {
    const rest = 1 - share;
    return [0, 1].map((axis) => rest * rest * rest * from[axis] + 3 * rest * rest * share * toward[axis]
      + 3 * rest * share * share * toward2[axis] + share * share * share * to[axis]);
  };
  /** @param {number[][]} line @returns {number[]} how far along the line each point is, in pixels */
  const lengthsAlong = (line) => {
    const lengths = [0];
    for (let i = 1; i < line.length; i += 1) lengths[i] = lengths[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
    return lengths;
  };
  /** The stretch of a timed line that the pen crosses between two moments, as an SVG path.
      @param {number[][]} line @param {number[]} moments @param {number} from @param {number} to @returns {string} empty when there is none */
  const pathBetween = (line, moments, from, to) => {
    const last = moments.length - 1;
    const start = Math.max(from, moments[0]);
    const end = Math.min(to, moments[last]);
    if (end <= start) return '';
    const at = (i, moment) => between(line[i], line[i + 1], shareOf(moments[i], moments[i + 1], moment));
    let i = 0;
    while (i < last - 1 && moments[i + 1] <= start) i += 1;
    let path = `M${written(at(i, start))}`;
    for (i += 1; i <= last && moments[i] < end; i += 1) path += `L${written(line[i])}`;
    return `${path}L${written(at(Math.min(i, last) - 1, end))}`;
  };
  /** Where the pen is on a timed line. @param {number[][]} line @param {number[]} moments @param {number} moment @returns {number[]} */
  const penAt = (line, moments, moment) => {
    const last = moments.length - 1;
    if (moment >= moments[last]) return line[last];
    if (moment <= moments[0]) return line[0];
    let i = 0;
    while (moments[i + 1] < moment) i += 1;
    return between(line[i], line[i + 1], shareOf(moments[i], moments[i + 1], moment));
  };
  /** A stroke that thins to nothing at its ends. An SVG line has one width, so this is a filled shape.
      @param {number[][]} line
      @param {{ from?: number, to?: number, width: number, softStart?: number, softEnd?: number }} stroke  all in pixels; `from` and `to` are lengths along the line
      @param {number[]} [lengths] of the line, when already known
      @returns {string} an SVG path, empty when there is nothing to draw */
  const strokeShape = (line, { from = 0, to = Infinity, width, softStart = 0, softEnd = 0 }, lengths = lengthsAlong(line)) => {
    const last = line.length - 1;
    const start = Math.max(0, from);
    const end = Math.min(lengths[last], to);
    if (end - start < .5) return '';
    const thinStart = Math.min(softStart, (end - start) / 2);
    const thinEnd = Math.min(softEnd, (end - start) / 2);
    const stops = [start, start + thinStart, end - thinEnd, end];
    for (const length of lengths) if (length > start && length < end) stops.push(length);
    stops.sort((a, b) => a - b);

    const spine = [];   // a point and half the stroke's width there
    let i = 0;
    let previous = -1;
    for (const stop of stops) {
      if (stop - previous < .05) continue;
      previous = stop;
      while (i < last - 1 && lengths[i + 1] < stop) i += 1;
      const thinness = Math.min(1, thinStart ? (stop - start) / thinStart : 1, thinEnd ? (end - stop) / thinEnd : 1);
      spine.push([between(line[i], line[i + 1], shareOf(lengths[i], lengths[i + 1], stop)), width / 2 * thinness]);
    }
    const left = [];
    const right = [];
    spine.forEach(([[x, y], half], k) => {
      const [beforeX, beforeY] = spine[Math.max(0, k - 1)][0];
      const [afterX, afterY] = spine[Math.min(spine.length - 1, k + 1)][0];
      const moveX = afterX - beforeX;
      const moveY = afterY - beforeY;
      const length = Math.hypot(moveX, moveY) || 1;
      left.push([x - moveY / length * half, y + moveX / length * half]);
      right.push([x + moveY / length * half, y - moveX / length * half]);
    });
    return `M${left.concat(right.reverse()).map(written).join('L')}Z`;
  };

  /* ==== 2. Shapes ==== */
  /** A color between two of the page's own. @param {string} from a name from shared/page.css, without its dashes
      @param {string} to @param {number} share @returns {string} */
  const blend = (from, to, share) => {
    if (share <= 0) return `var(--${from})`;
    if (share >= 1) return `var(--${to})`;
    return `color-mix(in srgb,var(--${to}) ${round(share * 100)}%,var(--${from}))`;
  };

  /** One SVG element. It remembers what it was last given, so the browser only hears about changes. */
  class Shape {
    /** @param {string} tag @param {Element} parent @param {Record<string, string | number>} [attributes] */
    constructor(tag, parent, attributes = {}) {
      this.element = document.createElementNS('http://www.w3.org/2000/svg', tag);
      this.given = new Map();
      this.set(attributes);
      parent.append(this.element);
    }

    /** @param {Record<string, string | number>} attributes */
    set(attributes) {
      for (const [name, value] of Object.entries(attributes)) {
        if (this.given.get(name) === value) continue;
        this.given.set(name, value);
        this.element.setAttribute(name, value);
      }
    }

    /** @param {Record<string, string | number>} styles such as stroke, fill and opacity */
    paint(styles) {
      for (const [name, value] of Object.entries(styles)) {
        if (this.given.get(`style ${name}`) === value) continue;
        this.given.set(`style ${name}`, value);
        this.element.style.setProperty(name, value);
      }
    }

    /** @param {boolean} isShown */
    show(isShown) { this.paint({ display: isShown ? '' : 'none' }); }

    /** Draw a path, or hide it when it is empty. @param {string} path @param {Record<string, string | number>} [attributes] */
    trace(path, attributes = {}) {
      this.show(Boolean(path));
      if (path) this.set({ d: path, ...attributes });
    }

    /** @param {number[]} center @param {number} radius */
    dot([x, y], radius) {
      this.show(radius > .05);
      this.set({ cx: round(x), cy: round(y), r: round(radius) });
    }
  }
  /** @param {number} count @param {() => Shape} make @returns {Shape[]} */
  const several = (count, make) => Array.from({ length: count }, make);

  /* A fresh line is violet, and cools behind the pen. */
  const TRAIL_PIECES = 12;
  /** @param {Element} parent @returns {Shape[]} */
  const createTrail = (parent) => several(TRAIL_PIECES, () => new Shape('path', parent));
  /** @param {Shape[]} trail @param {{ line: number[][], moments: number[], pen: number }[]} lines `pen` is the moment the pen has reached
      @param {number} length in moments @param {number} width in pixels */
  const drawTrail = (trail, lines, length, width) => trail.forEach((piece, i) => {
    const path = lines.map(({ line, moments, pen }) => pathBetween(line, moments, pen - length * (i + 1) / TRAIL_PIECES, pen - length * i / TRAIL_PIECES)).join('');
    piece.trace(path, { 'stroke-width': width, 'stroke-opacity': round(1 - (i + .35) / TRAIL_PIECES) });
  });

  /* Three kinds of evidence: a page, a pair of price candles and an event. The first drawing finds them, and the third cites them. */
  const EVIDENCE = {
    page: 'M-8-11H4L8-7V11H-8ZM4-11V-7H8M-4-2H4M-4 3H4',
    candles: 'M-5-11V-7M-5 5V9M-9-7H-1V5H-9ZM5-8V-4M5 8V12M1-4H9V8H1Z',
    event: 'M-9 0A9 9 0 1 1 9 0A9 9 0 1 1-9 0ZM-2.5 0A2.5 2.5 0 1 1 2.5 0A2.5 2.5 0 1 1-2.5 0Z',
  };
  /** @param {Element} parent @param {keyof typeof EVIDENCE} kind */
  const createEvidence = (parent, kind) => {
    const mark = new Shape('path', parent, { d: EVIDENCE[kind] });
    const dot = new Shape('circle', parent);
    mark.paint({ fill: 'var(--background)' });
    /** @param {number[]} center
        @param {{ size: number, folded: number, dotRadius: number, seen: number, color: string }} look `folded` turns the mark (0) into a dot (1) */
    return (center, { size, folded, dotRadius, seen, color }) => {
      const scale = size * (1 - .75 * folded) * (.6 + .4 * seen);
      const opacity = seen * (1 - smoothStep(.35, .85, folded));
      mark.show(opacity > .01);
      mark.set({ transform: `translate(${written(center)}) scale(${round(scale)})`, 'stroke-width': round(1.5 / Math.max(.3, scale)) });
      mark.paint({ stroke: color, opacity: round(opacity) });
      dot.dot(center, dotRadius * smoothStep(.3, .9, folded) * seen);
      dot.paint({ fill: color });
    };
  };

  /* ==== 3. The drawings ====
     Each function makes a drawing's parts once, and returns a function that draws them. */
  /**
   * The space for a large drawing.
   * @typedef {object} Stage
   * @property {number} left @property {number} top @property {number} width @property {number} height  in pixels, from the section's corner
   * @property {number} scale         of dots and marks
   * @property {number} pen           width of its lines
   * @property {number} letterHeight  of the handwriting in the third drawing
   */
  /** A stage for when a drawing is fully in its card, where the stage no longer shows. */
  const IN_CARD = { left: 0, top: 0, width: SMALL_WIDTH, height: 80, scale: 1, pen: 1.25, letterHeight: 0 };

  /* ---- Research: one dot branches into evidence ---- */
  /* `place` is on the stage, as shares of its size; `small` is in the card, in pixels. `from` is the dot it grows out of, or -1 for the middle. */
  const NETWORK_MIDDLE = { place: [.4, .52], small: [73, 39] };
  const NETWORK_DOTS = [
    { from: -1, place: [.21, .34], small: [31, 20], bend: .1, radius: 7 },
    { from: -1, place: [.15, .82], small: [28, 60], bend: -.12, radius: 5.5 },
    { from: -1, place: [.61, .3], small: [112, 17], bend: -.1, radius: 8 },
    { from: -1, place: [.67, .7], small: [118, 55], bend: .1, radius: 6.5 },
    { from: 0, place: [.06, .17], small: [3, 11], bend: -.12, evidence: 'page' },
    { from: 0, place: [.055, .55], small: [6, 38], bend: .14, evidence: 'candles' },
    { from: 2, place: [.85, .15], small: [140, 8], bend: -.1, evidence: 'event' },
    { from: 3, place: [.945, .5], small: [144, 43], bend: -.14, evidence: 'page' },
    { from: 3, place: [.86, .84], small: [140, 70], bend: .12, evidence: 'candles' },
  ];
  const FIRST_EVIDENCE = 4;   // the dots before it are plain
  /* Thin branches, only in the large drawing: [from, place] */
  const NETWORK_TWIGS = [
    [0, [.3, .15]], [0, [.265, .55]], [1, [.255, .7]], [-1, [.375, .15]], [-1, [.465, .85]], [2, [.515, .11]],
    [2, [.735, .44]], [3, [.58, .87]], [-1, [.52, .56]], [1, [.315, .89]], [2, [.71, .1]], [3, [.745, .9]],
  ];
  /** @param {Element} parent */
  const createResearch = (parent) => {
    const twigs = new Shape('path', parent);
    const links = new Shape('path', parent);
    const twigEnds = NETWORK_TWIGS.map(() => new Shape('circle', parent));
    const dots = NETWORK_DOTS.slice(0, FIRST_EVIDENCE).map(() => new Shape('circle', parent));
    const evidence = NETWORK_DOTS.slice(FIRST_EVIDENCE).map((dot) => createEvidence(parent, dot.evidence));
    const middle = new Shape('circle', parent);
    middle.paint({ fill: 'var(--accent)' });

    /** @param {Stage} stage @param {number[]} corner of the card's drawing, in the section
        @param {{ grown: number, foldX: number, foldY: number, born?: number }} moment all 0 to 1: how far it has branched out,
          how far it is folded into the card, across and down, and how far the first dot has grown */
    return (stage, corner, { grown, foldX, foldY, born = smoothStep(0, .12, grown) }) => {
      const folded = (foldX + foldY) / 2;
      const color = blend('text', 'text-soft', folded);
      const placeOf = ([shareX, shareY], small) => between([stage.left + shareX * stage.width - corner[0], stage.top + shareY * stage.height - corner[1]], small, foldX, foldY);
      const middlePlace = placeOf(NETWORK_MIDDLE.place, NETWORK_MIDDLE.small);
      const places = NETWORK_DOTS.map((dot) => placeOf(dot.place, dot.small));
      const reached = NETWORK_DOTS.map(({ from }, i) => (from < 0
        ? smoothStep(.1 + i * .025, .46 + i * .025, grown)
        : smoothStep(.38 + (i - FIRST_EVIDENCE) * .03, .7 + (i - FIRST_EVIDENCE) * .03, grown)));
      /** A bent branch, drawn as far as `share`. It straightens as it folds. */
      const branch = (from, to, bend, share) => {
        const bent = bend * (1 - folded);
        const elbow = [(from[0] + to[0]) / 2 - (to[1] - from[1]) * bent, (from[1] + to[1]) / 2 + (to[0] - from[0]) * bent];
        const control = between(from, elbow, share);
        return `M${written(from)}Q${written(control)} ${written(between(control, between(elbow, to, share), share))}`;
      };

      links.trace(NETWORK_DOTS.map(({ from, bend }, i) => (reached[i] > .002 ? branch(from < 0 ? middlePlace : places[from], places[i], bend, reached[i]) : '')).join(''), {
        'stroke-width': round(mix(stage.pen, 1.25, folded)),
      });
      links.paint({ stroke: color });
      dots.forEach((dot, i) => {
        dot.dot(places[i], mix(NETWORK_DOTS[i].radius * stage.scale, 3.2, folded) * smoothStep(.86, 1, reached[i]));
        dot.paint({ fill: color });
      });
      evidence.forEach((draw, i) => draw(places[FIRST_EVIDENCE + i], {
        size: 1.35 * stage.scale, folded: smoothStep(0, .8, folded), dotRadius: 2.5, seen: smoothStep(.84, 1, reached[FIRST_EVIDENCE + i]), color,
      }));

      let twigPath = '';
      NETWORK_TWIGS.forEach(([from, place], i) => {
        const start = from < 0 ? middlePlace : places[from];
        const end = placeOf(place, from < 0 ? NETWORK_MIDDLE.small : NETWORK_DOTS[from].small);
        const share = smoothStep(.62 + i * .012, .86 + i * .012, grown) * (1 - smoothStep(.25, .8, folded));
        if (share > .01) twigPath += branch(start, end, i % 2 ? .14 : -.14, share);
        twigEnds[i].dot(between(start, end, share), 3.2 * stage.scale * smoothStep(.6, 1, share));
        twigEnds[i].paint({ fill: color });
      });
      twigs.trace(twigPath, { 'stroke-width': round(stage.pen * .62) });
      twigs.paint({ stroke: color });
      middle.set({ cx: round(middlePlace[0]), cy: round(middlePlace[1]), r: round(mix(13 * stage.scale, 5.5, folded) * born) });
    };
  };

  /* ---- Pipelines: loose threads go in, three hoops gather them, most are dropped, and one line comes out ----
     Along the threads, 0 is the left edge of the stage and 1 the right. Time runs from 0 to 1 too, but
     its first part is spent on the way in from the edge of the window. */
  const ENTERS_AT = .14;
  const momentAt = (along) => ENTERS_AT + (1 - ENTERS_AT) * along;
  const MERGED_AT = .77;      // along the threads; from here on there is one line
  /* `height` and `small` are shares of half the drawing's height, large and in the card. The card has no room for the spare ones. */
  const HOOPS = [
    { along: .27, height: .66, small: .66 },
    { along: .53, height: .42, small: .42, isSpare: true },
    { along: .77, height: .2, small: .32 },
  ];
  const THREADS = [
    { isDropped: true, points: [[0, -.96], [.12, -.86], [.24, -.9], [.36, -1]] },
    { points: [[0, -.66], [.13, -.3], [.27, -.4], [.4, -.1], [.53, -.2], [.66, -.09], [.77, 0]] },
    { isDropped: true, isSpare: true, points: [[0, -.36], [.13, -.66], [.27, -.1], [.4, -.4], [.52, -.6], [.62, -.66]] },
    { isSpare: true, points: [[0, -.04], [.13, .16], [.27, .14], [.4, -.04], [.53, .03], [.66, .07], [.77, 0]] },
    { points: [[0, .28], [.13, -.06], [.27, .4], [.4, .1], [.53, .23], [.66, -.02], [.77, 0]] },
    { isDropped: true, points: [[0, .5], [.13, .8], [.27, .52], [.4, .34], [.52, .56], [.63, .7]] },
    { isDropped: true, isSpare: true, points: [[0, .84], [.12, .56], [.24, .84], [.37, 1]] },
  ].map((thread) => {
    const line = curveThrough(thread.points, 9);
    return { ...thread, line, moments: line.map(([along]) => momentAt(along)) };
  });
  /** @param {Element} parent */
  const createPipelines = (parent) => {
    // Each thread and the front of each hoop has a wider line in the card's own color under it, so it seems to pass over the others.
    const createCrossing = () => ({ gap: new Shape('path', parent, { 'stroke-linecap': 'butt' }), line: new Shape('path', parent) });
    const hoopBacks = HOOPS.map(() => new Shape('path', parent));
    const threads = THREADS.map(createCrossing);
    const trail = createTrail(parent);
    const hoopFronts = HOOPS.map(createCrossing);
    const ends = THREADS.map(() => new Shape('circle', parent));
    const result = new Shape('path', parent);
    const resultEnd = new Shape('circle', parent);
    for (const shape of [result, ...trail]) shape.paint({ stroke: 'var(--accent)' });
    resultEnd.paint({ fill: 'var(--accent)' });

    /** @param {Stage} stage @param {number[]} corner of the card's drawing, in the section
        @param {{ head: number, tail?: number, foldX: number, foldY: number, wayIn?: number[][][] | null }} moment `head` and `tail` are the
          moments the front and the back of the threads have reached; `wayIn` is each thread's path from the edge of the window */
    return (stage, corner, { head, tail = 0, foldX, foldY, wayIn = null }) => {
      const spareShown = round(1 - smoothStep(.05, .6, foldX));
      const left = mix(stage.left - corner[0], 0, foldX);
      const width = mix(stage.width, 160, foldX);
      const halfHeight = mix(stage.height / 2, 38, foldX);
      const middleY = mix(stage.top + stage.height / 2 - corner[1], 40, foldY);
      const scale = mix(stage.scale, .62, foldX);
      const pen = mix(stage.pen, 1.25, foldX);
      const gapWidth = round(pen + mix(stage.scale < .7 ? 3.6 : 6, 2.6, foldX));
      const color = blend('text', 'text-soft', foldX);
      const surface = blend('background', 'surface', foldY);
      const placeOf = ([along, height]) => [left + along * width, middleY + height * halfHeight];

      HOOPS.forEach(({ along, height, small, isSpare }, i) => {
        const opened = smoothStep(momentAt(along) - .12, momentAt(along) + .01, head);
        const x = left + along * width;
        const radiusY = mix(height, small, foldX) * halfHeight * (.35 + .65 * opened);
        const radiusX = Math.max(radiusY * .3, 2.6) * opened;
        const half = (side) => `M${round(x)} ${round(middleY - radiusY)}A${round(radiusX)} ${round(radiusY)} 0 0 ${side} ${round(x)} ${round(middleY + radiusY)}`;
        const { gap, line } = hoopFronts[i];
        const opacity = round(smoothStep(0, .35, opened) * (isSpare ? spareShown : 1));
        for (const [shape, side] of [[hoopBacks[i], 0], [line, 1], [gap, 1]]) {
          shape.show(opened > .002);
          shape.set({ d: half(side), 'stroke-width': shape === gap ? gapWidth : round(pen * 1.15) });
          shape.paint({ stroke: shape === gap ? surface : color, opacity });
        }
      });

      const fresh = [];   // the threads still being drawn
      THREADS.forEach((thread, i) => {
        const reached = head - i * .02 * (1 - head);   // each a little behind the one above it
        let line = thread.line.map(placeOf);
        let { moments } = thread;
        if (wayIn && foldX <= 0) {
          const before = wayIn[i].slice(0, -1);
          line = [...before.map(([x, y]) => [x - corner[0], y - corner[1]]), ...line];
          moments = [...before.map((_, k) => ENTERS_AT * k / before.length), ...moments];
        }
        const last = moments.at(-1);
        const dropped = thread.isDropped ? smoothStep(last - .02, last + .16, reached) : 0;
        const shown = thread.isSpare ? spareShown : 1;
        const path = pathBetween(line, moments, Math.max(tail, wayIn ? 0 : ENTERS_AT), reached);
        threads[i].gap.trace(path, { 'stroke-width': gapWidth });
        threads[i].line.trace(path, { 'stroke-width': round(pen) });
        threads[i].line.paint({ stroke: color, opacity: round((1 - .42 * dropped) * shown) });
        threads[i].gap.paint({ stroke: surface, opacity: shown < 1 ? 0 : 1 });
        if (reached < last + .2) fresh.push({ line, moments, pen: reached + foldX * .2 });

        // A dropped thread ends in an open dot. The others lose theirs where they merge.
        const isBorn = wayIn ? smoothStep(0, .03, reached) : smoothStep(ENTERS_AT, ENTERS_AT + .04, reached);
        const isApart = thread.isDropped ? 1 : 1 - smoothStep(momentAt(MERGED_AT) - .03, momentAt(MERGED_AT), reached);
        ends[i].dot(penAt(line, moments, reached), (thread.isDropped ? mix(4, 5, dropped) : 4) * scale * isBorn * isApart * shown);
        ends[i].set({ 'stroke-width': round(pen) });
        ends[i].paint(thread.isDropped
          ? { fill: blend('accent', foldY > .5 ? 'surface' : 'background', smoothStep(.1, .5, dropped)), stroke: blend('accent', 'text-soft', dropped) }
          : { fill: 'var(--accent)', stroke: 'none' });
      });
      drawTrail(trail, foldX < 1 ? fresh : [], .17, round(pen));

      const mergedAt = momentAt(MERGED_AT);
      const start = placeOf([MERGED_AT, 0]);
      const end = between(start, placeOf([1, 0]), clamp((head - mergedAt) / (1 - mergedAt)));
      result.trace(head > mergedAt ? `M${written(start)}L${written(end)}` : '', { 'stroke-width': round(mix(stage.pen * 1.7, 2, foldX)) });
      resultEnd.dot(end, mix(8 * stage.scale, 4.5, foldX) * smoothStep(mergedAt - .02, mergedAt + .03, head));
    };
  };

  /* ---- Record: a page written by hand, with one phrase struck out and replaced, and three claims tied to their sources ----
     Heights are shares of half the drawing's height, from its middle. Widths are shares of its width. */
  const ROWS = [-.74, 0, .74];
  /* In writing order. A `strike` crosses out the phrase before it. */
  const PHRASES = [
    { row: 0, from: 0, to: .7, kind: 'words' },
    { row: 1, from: 0, to: .18, kind: 'words' },
    { row: 1, from: .24, to: .42, kind: 'struck' },
    { row: 1, from: .43, to: .232, kind: 'strike' },
    { row: 1, from: .48, to: .74, kind: 'words' },
    { row: 2, from: 0, to: .52, kind: 'words' },
  ];
  /* Each claim is underlined once its phrase is written, and the line runs on to its source. `small` places it in the card:
     where it starts, and the moment it is drawn when the card replays. */
  const CLAIMS = [
    { phrase: 0, row: 0, from: .44, to: .7, sourceY: -.74, evidence: 'page', small: .75, replayedAt: .36 },
    { phrase: 4, row: 1, from: .5, to: .74, sourceY: 0, evidence: 'candles', small: .79, replayedAt: .76 },
    { phrase: 5, row: 2, from: .26, to: .52, sourceY: .74, evidence: 'event', small: .61, replayedAt: 1 },
  ];
  const SOURCES_AT = .94;     // of the width
  /* Pieces of a scrawl, not letters: ripples, arches and the odd tall or low stroke. Each has a width and points above the line. */
  const SCRAWLS = [
    [.78, [[0, .14], [.3, .66], [.52, .1]]], [.62, [[0, .2], [.26, .46], [.44, .18]]], [.66, [[0, .12], [.26, .88], [.42, .08]]],
    [.78, [[0, .14], [.3, .58], [.52, .12]]], [1.1, [[0, .2], [.55, .3]]], [.58, [[0, .12], [.22, .74], [.36, .12]]],
    [.74, [[0, .1], [.4, 1.75], [.36, .06]]], [.62, [[0, .2], [.26, .5], [.44, .14]]], [.84, [[0, .24], [.34, .7], [.3, -.85], [.56, .14]]],
    [.7, [[0, .12], [.28, .8], [.46, .1]]],
  ];
  /**
   * One movement of the pen: a word, a strike, or a `lift` to where the next phrase starts.
   * @typedef {{ kind: 'words' | 'struck' | 'strike' | 'lift', phrase: number, row?: number, line?: number[][], moments?: number[],
   *   start: number, end: number, from?: number[], to?: number[], left?: number, right?: number }} PenMove
   */
  /** Spread moments evenly over each move's points. @param {PenMove[]} moves @param {number} total their time together, which becomes 1 */
  const setMoments = (moves, total) => {
    for (const move of moves) {
      move.start /= total;
      move.end /= total;
      if (move.line) move.moments = move.line.map((_, i) => mix(move.start, move.end, i / (move.line.length - 1)));
    }
  };
  /** Write the page once. The words are made for one size, then only stretched. @param {number} width @param {number} letterHeight
      @param {boolean} hasLongWords @returns {{ moves: PenMove[], claims: { start: number, end: number, from: number, to: number }[] }} */
  const writePage = (width, letterHeight, hasLongWords) => {
    const random = seededRandom(412);
    const step = letterHeight * 1.12;
    const moves = [];
    let time = 0;
    const add = (move, duration) => {
      moves.push({ ...move, start: time, end: time + duration });
      time += duration;
    };
    PHRASES.forEach(({ row: line, from, to, kind }, phrase) => {
      const previous = moves.at(-1);
      if (previous) {
        const start = [from, ROWS[line]];
        add({ kind: 'lift', phrase, from: previous.to, to: start }, Math.hypot((start[0] - previous.to[0]) * width, (start[1] - previous.to[1]) * letterHeight * 5) / 4.6);
      }
      if (kind === 'strike') {
        const strike = curveThrough([[from, -.62], [mix(from, to, .5), -.35], [to, -.52]], 10);
        add({ kind, phrase, row: line, line: strike, to: [to, ROWS[line]] }, Math.abs(to - from) * width / 1.5);
        return;
      }
      let x = from * width;
      const end = to * width;
      while (x < end - step * 1.5) {
        const count = hasLongWords ? 4 + Math.floor(random() * 6) : 3 + Math.floor(random() * 3);
        const points = [];
        let wordWidth = 0;
        for (let i = 0; i < count; i += 1) {
          const [scrawlWidth, scrawl] = SCRAWLS[Math.floor(random() * SCRAWLS.length)];
          for (const [pointX, pointY] of scrawl) points.push([wordWidth + pointX * scrawlWidth, pointY]);
          wordWidth += scrawlWidth;
        }
        points.push([wordWidth + .1, .06]);
        let stretch = x + wordWidth * step > end - step * 2.5 ? (end - x) / wordWidth : step;   // the last word fills its line
        stretch = Math.max(stretch, step * .62);
        const slant = letterHeight * .34;
        const word = curveThrough(points, 4).map(([pointX, pointY]) => [(x + pointX * stretch + pointY * slant) / width, -pointY]);
        const length = wordWidth * stretch;
        add({ kind, phrase, row: line, line: word, left: x / width, right: (x + length) / width, to: [(x + length) / width, ROWS[line]] }, length);
        x += length + step * .62;
        time += step * .2;
      }
    });
    setMoments(moves, time);
    // An underline starts and stops with whole words.
    const nearest = (phrase, place, edge) => moves.filter((move) => move.phrase === phrase && move.line).map((move) => move[edge])
      .reduce((best, other) => (Math.abs(other - place) < Math.abs(best - place) ? other : best));
    const claims = CLAIMS.map(({ phrase, from, to }) => {
      const finished = moves.findLast((move) => move.phrase === phrase && move.kind !== 'lift').end;
      return { start: finished - .015, end: finished + .17, from: nearest(phrase, from, 'left'), to: nearest(phrase, to, 'right') };
    });
    return { moves, claims };
  };
  /* For a wide stage, for a wide card, and one with fewer, larger strokes for a narrow card. */
  const PAGES = { wide: writePage(1270, 25, true), medium: writePage(640, 16, true), narrow: writePage(300, 14, false) };
  /* In the card, the same page in a plainer hand: a few loose waves for each word. */
  const PLAIN_PAGE = (() => {
    const moves = [];
    let time = 0;
    for (const { row: line, from, to, kind } of PHRASES) {
      const middle = mix(from, to, .42);
      const words = kind === 'words' && to - from > .4 ? [[from, middle], [middle + .05, to]] : [[from, to]];
      for (const [start, end] of words) {
        const waves = Math.max(2, Math.round(Math.abs(end - start) * SMALL_WIDTH / 5.4));
        const points = waves * 6;
        const wave = Array.from({ length: points + 1 }, (_, i) => [mix(start, end, i / points), -Math.sin(i / points * waves * Math.PI) * (.68 + .32 * Math.sin(i / 6 * 1.9 + start * 9))]);
        const length = Math.abs(end - start);
        moves.push({ kind, row: line, line: kind === 'strike' ? [[from + .012, -.05], [to - .012, .05]] : wave, start: time, end: time + length });
        time += length + .05;
      }
    }
    setMoments(moves, time - .05);
    return moves;
  })();
  /** @param {Element} parent */
  const createRecord = (parent) => {
    const rules = ROWS.map(() => new Shape('path', parent));
    const underlines = CLAIMS.map(() => new Shape('path', parent));
    const struck = new Shape('path', parent);
    const words = new Shape('path', parent);
    const plainStruck = new Shape('path', parent);
    const plainWords = new Shape('path', parent);
    const strike = new Shape('path', parent);
    const plainStrike = new Shape('path', parent);
    const trail = createTrail(parent);
    const lineIn = new Shape('path', parent);
    const sources = CLAIMS.map((claim) => createEvidence(parent, claim.evidence));
    const penTip = new Shape('rect', parent);
    for (const rule of rules) rule.paint({ stroke: 'var(--line)' });
    for (const shape of [strike, plainStrike, ...trail, ...underlines]) shape.paint({ stroke: 'var(--accent)' });
    for (const shape of [lineIn, penTip]) shape.paint({ fill: 'var(--accent)' });

    /** @param {Stage} stage @param {number[]} corner of the card's drawing, in the section
        @param {{ page?: { moves: PenMove[], claims: object[] }, progress: number, folded: number, arriving?: object | null, penSize?: number, restsAt?: number, isReplay?: boolean }} moment
          `progress` is how much is written, and passes 1 while the last underline is drawn; `folded` is how far it is in the card, 0 to 1;
          `arriving` is the line that comes over from the second drawing; `restsAt` is the height of its middle once in the card */
    return (stage, corner, { page: sheet = PAGES.wide, progress, folded, arriving = null, penSize = 1, restsAt = 40, isReplay = false }) => {
      const left = mix(stage.left - corner[0], 2, folded);
      const width = mix(stage.width, SMALL_WIDTH - 4, folded);
      const halfHeight = mix(stage.height / 2, 34, folded);
      const middleY = mix(stage.top + stage.height / 2 - corner[1], restsAt, folded);
      const pen = mix(stage.pen, 1.3, folded);
      const letterHeight = stage.letterHeight * mix(1, .36, smoothStep(0, .36, folded)) * mix(1, .6, folded);
      const color = blend('text', 'text-soft', folded);
      const rowY = (line) => middleY + ROWS[line] * halfHeight;
      // On the way into the card the handwriting gives way to the plain waves.
      const handShown = 1 - smoothStep(.24, .44, folded);
      const plainShown = smoothStep(.22, .42, folded);

      /** Write a page's moves up to now. @param {PenMove[]} moves @param {(move: PenMove) => number} heightOf one unit of a move's height, in pixels
          @returns {{ paths: Record<string, string>, fresh: object[], tip: number[] }} */
      const write = (moves, heightOf) => {
        const paths = { words: '', struck: '', strike: '' };
        const fresh = [];
        let tip = [left, rowY(0)];
        for (const move of moves) {
          if (progress < move.start) break;
          if (move.kind === 'lift') {
            const share = smoothStep(move.start, move.end, progress);
            if (progress < move.end) tip = between([left + move.from[0] * width, middleY + move.from[1] * halfHeight], [left + move.to[0] * width, middleY + move.to[1] * halfHeight], share);
            continue;
          }
          const line = move.line.map(([x, y]) => [left + x * width, rowY(move.row) + y * heightOf(move)]);
          paths[move.kind] += pathBetween(line, move.moments, 0, progress);
          if (progress + folded * .1 < move.end + .09 && move.kind !== 'strike') fresh.push({ line, moments: move.moments, pen: progress + folded * .1 });
          tip = penAt(line, move.moments, progress);
        }
        return { paths, fresh, tip };
      };
      /** @param {Shape[]} shapes @param {Record<string, string>} paths @param {PenMove[]} moves @param {number} strikeWidth @param {number} shown */
      const show = ([wordShape, struckShape, strikeShape], paths, moves, strikeWidth, shown) => {
        const crossing = moves.find((move) => move.kind === 'strike');
        const struckShown = round(1 - .42 * smoothStep(crossing.start, crossing.end, progress));   // the phrase fades as it is crossed out
        wordShape.trace(paths.words, { 'stroke-width': round(pen) });
        struckShape.trace(paths.struck, { 'stroke-width': round(pen) });
        strikeShape.trace(paths.strike, { 'stroke-width': round(strikeWidth) });
        wordShape.paint({ stroke: color, opacity: round(shown) });
        struckShape.paint({ stroke: color, opacity: round(struckShown * shown) });
        strikeShape.paint({ opacity: round(shown) });
      };
      const NOTHING = { paths: { words: '', struck: '', strike: '' }, fresh: [], tip: [left, rowY(0)] };
      const hand = handShown > 0 ? write(sheet.moves, () => letterHeight) : NOTHING;
      const waveHeight = mix(stage.letterHeight * .5, 4.8, folded);
      const plain = plainShown > 0 ? write(PLAIN_PAGE, (move) => (move.kind === 'strike' ? waveHeight * 2 : waveHeight)) : NOTHING;
      show([words, struck, strike], hand.paths, sheet.moves, pen * 1.3, handShown);
      show([plainWords, plainStruck, plainStrike], plain.paths, PLAIN_PAGE, pen * 1.25, plainShown);
      drawTrail(trail, hand.fresh, .085, round(pen));
      let tip = plainShown > 0 ? between(hand.tip, plain.tip, plainShown) : hand.tip;

      // Ruled lines, then the line that arrives from the second drawing.
      const rulesShown = 1 - smoothStep(0, .4, folded);
      rules.forEach((rule, i) => {
        const share = arriving ? glide(i * .1, .16 + i * .1, arriving.ruled) : glide(i * .05, .12 + i * .05, progress);
        rule.show(share > 0 && rulesShown > 0);
        rule.set({ d: `M${round(left)} ${round(rowY(i) + letterHeight * .12)}H${round(left + .76 * width * share)}`, 'stroke-width': 1 });
        rule.paint({ opacity: round(rulesShown) });
      });
      const arrivingShape = arriving
        ? strokeShape(arriving.line, { from: arriving.tail, to: arriving.head, width: pen * 1.25, softStart: arriving.tail > 0 ? Math.min(260, arriving.tail * 2) : 0 }, arriving.lengths)
        : '';
      lineIn.trace(arrivingShape);
      if (arrivingShape && progress <= 0) tip = penAt(arriving.line, arriving.lengths, arriving.head);

      // Each claim: an underline that runs on to its source.
      const large = 1 - smoothStep(0, .5, folded);
      CLAIMS.forEach(({ row: line, sourceY, small, replayedAt }, i) => {
        const claim = sheet.claims[i];
        const drawn = isReplay ? glide(replayedAt - .02, replayedAt + .16, progress * 1.16) : glide(claim.start, claim.end, progress);
        const y = rowY(line) + stage.letterHeight * .62 * large;
        const turnsAt = mix(small, claim.to, large);
        const underlineStart = [left + mix(turnsAt, claim.from, large) * width, y];
        const underlineEnd = [left + turnsAt * width, y];
        const source = [left + SOURCES_AT * width, middleY + sourceY * halfHeight];
        const arrival = [source[0] - mix(15 * stage.scale * 1.2, 2.4, folded), source[1]];
        const reach = (arrival[0] - underlineEnd[0]) * .55;
        const path = [underlineStart];
        for (let k = 0; k <= 16; k += 1) path.push(bezierAt(underlineEnd, [underlineEnd[0] + reach, underlineEnd[1]], [arrival[0] - reach, arrival[1]], arrival, k / 16));
        const moments = path.map((_, k) => (k ? .38 + .62 * (k - 1) / 16 : 0));
        underlines[i].trace(pathBetween(path, moments, 0, drawn), { 'stroke-width': round(mix(pen * .75, 1, folded)) });
        sources[i](source, { size: 1.35 * stage.scale, folded: smoothStep(0, .8, folded), dotRadius: 2.8, seen: smoothStep(.82, 1, drawn), color });
      });

      // The pen: a dot while it writes, and a text cursor at the end of the last row once it is in the card.
      const tipWidth = mix(9 * stage.scale, 2.6, folded);
      const tipHeight = mix(9 * stage.scale, 14, folded);
      const x = tip[0] + (isReplay ? 6 : 6 * folded);
      const y = mix(tip[1], rowY(2) - 1, isReplay ? smoothStep(.7, 1, progress) : folded);
      penTip.set({
        x: round(x - tipWidth / 2), y: round(y - tipHeight / 2), width: round(tipWidth * penSize), height: round(tipHeight * penSize), rx: round(mix(4.5 * stage.scale, 1, folded)),
      });
    };
  };

  /* ==== 4. The outlines ==== */
  const SIDE_POINTS = 56;   // on each of the six runs that the loop around the network shares with the edge of its card
  /** The edge of a card, as a line that starts at the left, just under the top left corner, and runs clockwise. @param {number} width @param {number} height */
  const createOutline = (width, height) => {
    const radius = 15.5;
    const [left, top, right, bottom] = [.5, .5, width - .5, height - .5];
    const CORNER_PIECES = 12;
    const corner = (centerX, centerY, startAngle) => Array.from({ length: CORNER_PIECES + 1 }, (_, i) => {
      const angle = (startAngle + i * 90 / CORNER_PIECES) * Math.PI / 180;
      return [centerX + radius * Math.cos(angle), centerY + radius * Math.sin(angle)];
    });
    const corners = {
      topLeft: corner(left + radius, top + radius, 180), topRight: corner(right - radius, top + radius, 270),
      footRight: corner(right - radius, bottom - radius, 0), footLeft: corner(left + radius, bottom - radius, 90),
    };
    const rightMiddle = [right, height / 2];
    const leftMiddle = [left, height / 2];
    const line = [...corners.topLeft, ...corners.topRight, rightMiddle, ...corners.footRight, ...corners.footLeft, leftMiddle, corners.topLeft[0]];
    const lengths = lengthsAlong(line);
    const total = lengths.at(-1);
    const lengthAt = (point) => lengths[line.indexOf(point)];
    const middleOf = (points) => lengthAt(points[CORNER_PIECES / 2]);

    const at = (length) => {
      const place = ((length % total) + total) % total;
      let i = 1;
      while (i < lengths.length - 1 && lengths[i] < place) i += 1;
      return between(line[i - 1], line[i], shareOf(lengths[i - 1], lengths[i], place));
    };
    /** A stretch of the edge. It runs counterclockwise when `to` is less than `from`, and can go around more than once.
        @param {number} from @param {number} to @returns {number[][]} */
    const stretch = (from, to) => {
      const isForward = to >= from;
      const stops = [];
      for (let lap = -2; lap <= 2; lap += 1) {
        for (const length of lengths.slice(1)) {
          const stop = length + lap * total;
          if (isForward ? stop > from && stop < to : stop < from && stop > to) stops.push(stop);
        }
      }
      stops.sort((a, b) => (isForward ? a - b : b - a));
      return [from, ...stops, to].map(at);
    };
    // The same six runs as in `createLoop`, so each point of the loop knows where on the edge it ends.
    const runStarts = [middleOf(corners.topLeft), middleOf(corners.topRight), lengthAt(rightMiddle), middleOf(corners.footRight), middleOf(corners.footLeft), lengthAt(leftMiddle)];
    const loop = runStarts.flatMap((start, i) => {
      const end = i < 5 ? runStarts[i + 1] : runStarts[0] + total;
      return Array.from({ length: SIDE_POINTS }, (_, k) => at(mix(start, end, k / SIDE_POINTS)));
    });
    return {
      total, stretch, loop,
      right: lengthAt(corners.topRight.at(-1)),                                                  // where the right side begins
      footMiddle: (lengthAt(corners.footRight.at(-1)) + lengthAt(corners.footLeft[0])) / 2,
      footRight: middleOf(corners.footRight),
      footLeft: middleOf(corners.footLeft),
    };
  };
  /** The hand-drawn loop that gathers the network. @param {Stage} stage @returns {number[][]} */
  const createLoop = (stage) => [[-135, 90], [-45, 45], [0, 45], [45, 90], [135, 45], [180, 45]].flatMap(([startAngle, turn]) => Array.from({ length: SIDE_POINTS }, (_, i) => {
    const angle = (startAngle + turn * i / SIDE_POINTS) * Math.PI / 180;
    const ROUNDNESS = .58;   // 1 is an ellipse; less is closer to a rectangle
    const bulge = (value) => Math.sign(value) * Math.abs(value) ** ROUNDNESS;
    return [
      stage.left + stage.width * (.5 + .497 * bulge(Math.cos(angle)) * (1 + .012 * Math.sin(angle * 2 + 1))),
      stage.top + stage.height * (.52 + .475 * bulge(Math.sin(angle)) * (1 + .05 * Math.sin(angle + .6))),
    ];
  }));

  /* ==== 5. The cards ==== */
  /**
   * @typedef {object} Card
   * @property {HTMLElement} item @property {SVGElement} picture @property {HTMLElement} title @property {HTMLElement} text @property {HTMLElement} number
   * @property {ReturnType<typeof createResearch>} draw  its drawing
   * @property {Shape} edge       its finished edge
   * @property {Shape} edgeStroke the line that becomes its edge
   * @property {'' | 'waiting' | 'drawing' | 'finished'} state
   * @property {string} drawnAt   what it last drew, so it does not draw the same twice
   * @property {number} replayStarted  0 when it is not being replayed
   * @property {number} left @property {number} top @property {number} width @property {number} height  in the section, in pixels
   * @property {number} titleWidth
   * @property {ReturnType<typeof createOutline>} outline
   * @property {Stage} stage
   */
  /** @type {Card[]} */
  const cards = [...section.querySelectorAll('.card')].map((item) => ({
    item, picture: item.querySelector('.card-drawing'), title: item.querySelector('h3'), text: item.querySelector('p'), number: item.querySelector('.card-number'),
    state: '', drawnAt: '', replayStarted: 0, time: null,
  }));
  const [research, pipelines, record] = cards;
  /**
   * @typedef {object} Layout  set by `measure`
   * @property {boolean} isPinned
   * @property {number} screenHeight
   * @property {number} drop       how far the row of cards moves down to make room for a drawing
   * @property {number} storyEnd   in screens
   * @property {number} columns
   * @property {number[]} inset    from a card's corner to its drawing's
   */
  /** @type {Layout | null} */
  let layout = null;

  /** How far the row of cards has moved down, and back up again, 0 to 1. @param {number} story @returns {number} */
  const rowOpened = (story) => (layout.isPinned ? glide(...ROW_OPENS, story) : 1);
  /** @param {number} story @returns {number} */
  const rowClosed = (story) => (layout.isPinned ? glide(ROW_CLOSES, layout.storyEnd, story) : 0);
  /** How far the second drawing is folded into its card, across and down. @param {number} time @returns {number[]} */
  const pipelinesFold = (time) => [smoothStep(.7, .9, time), smoothStep(.74, .95, time)];

  /** @param {Card} card @param {string | boolean} edge the path of an unfinished edge, or true for the whole of it @param {number} cooled from violet (0) to gray (1) */
  const drawEdge = (card, edge, cooled) => {
    card.edge.show(edge === true);
    if (edge === true) card.edge.paint({ stroke: blend('accent', 'line', cooled), 'stroke-width': round(mix(1.5, 1, cooled)) });
    card.edgeStroke.trace(edge === true ? '' : edge);
  };
  /** @param {Card} card @param {number} share of the title that has turned violet */
  const colorTitle = (card, share) => {
    card.title.style.background = '';
    card.title.style.backgroundPosition = `${round((1 - share) * 100)}% 0`;
  };
  /** @param {Card} card @param {number} filled @param {number} [lid] */
  const fillCard = (card, filled, lid) => {
    card.item.style.setProperty('--fill', round(filled));
    if (lid !== undefined) card.item.style.setProperty('--lid', round(lid));
  };

  /* What each card does from its own time 0 to 1. `corner` is where the small drawing's corner is now, in the section. */
  /** 1. A line gathers the network and becomes the card. @param {number[]} corner @param {number} time @param {number} story */
  const playResearch = (corner, time, story) => {
    const { stage, loop, outline } = research;
    // The dot starts where the small drawing will end, and the row moves down to make room for it.
    const isUp = layout.isPinned ? smoothStep(0, .52, rowOpened(story)) : 1;
    const foldX = smoothStep(.6, .84, time);
    const foldY = smoothStep(.7, .94, time);
    research.draw(stage, corner, {
      grown: glide(.15, .54, time), foldX: 1 - isUp * (1 - foldX), foldY: 1 - isUp * (1 - foldY), born: smoothStep(0, layout.isPinned ? .07 : .1, time),
    });

    const gathered = glide(.44, .64, time);
    // The loop opens underneath before it comes down, so it never crosses a title, and closes under the card.
    const opening = smoothStep(.63, .74, time) * (1 - smoothStep(.89, .99, time));
    let edge = '';
    if (gathered > 0) {
      const width = mix(stage.pen * .85, 1.5, foldY);
      const count = loop.length;
      const line = loop.map(([x, y], i) => between([x - corner[0] + layout.inset[0], y - corner[1] + layout.inset[1]], outline.loop[i], foldX, foldY));
      const at = (place) => between(line[Math.floor(place) % count], line[(Math.floor(place) + 1) % count], place - Math.floor(place));
      if (gathered < 1) {
        const place = gathered * count;
        edge = strokeShape([...line.slice(0, Math.floor(place) + 1), at(place)], { width, softEnd: SOFT_END });
      } else if (opening > 0) {
        const from = SIDE_POINTS * (3.5 + .5 * opening);
        const to = count + SIDE_POINTS * (3.5 - .5 * opening);
        const open = [at(from)];
        for (let i = Math.floor(from) + 1; i < to; i += 1) open.push(line[i % count]);
        open.push(at(to));
        const soft = SOFT_END * Math.min(1, opening * 3);
        edge = strokeShape(open, { width, softStart: soft, softEnd: soft });
      } else {
        edge = foldY >= 1 || strokeShape([...line, ...line.slice(0, 4)], { width });
      }
    }
    drawEdge(research, edge, smoothStep(.94, 1, time));
    const settled = smoothStep(.86, 1, time);
    fillCard(research, settled);
    colorTitle(research, settled);
    research.text.style.opacity = round(settled);
  };

  /** 2. One more line runs under the threads and goes around the card. @param {number[]} corner @param {number} time */
  const playPipelines = (corner, time) => {
    const { isPinned } = layout;
    const { stage, outline, wayIn, edgeWayIn, width, titleWidth, title } = pipelines;
    const [foldX, foldY] = pipelinesFold(time);
    const head = mix(isPinned ? 0 : ENTERS_AT, 1, glide(0, .67, time));
    const leaving = smoothStep(.54, .72, time);   // the way in from the edge of the window runs out
    pipelines.draw(stage, corner, { head, tail: isPinned ? ENTERS_AT * leaving : 0, foldX, foldY, wayIn });

    // Down one side, along the foot and up the other side: the top stays open until the drawing is in.
    const before = isPinned ? edgeWayIn.map(([x, y]) => [x - pipelines.left, y - corner[1] + layout.inset[1]]).slice(0, -1) : [];
    const line = [...before, ...outline.stretch(0, -(outline.total + SOFT_END))];
    const lengths = lengthsAlong(line);
    const beforeLength = before.length ? lengths[before.length] : 0;
    const toTopRight = outline.total - outline.right;
    const around = clamp(isPinned ? (head - .09) / .85 : (head - ENTERS_AT) / (1 - ENTERS_AT) / .95);
    const closed = isPinned ? smoothStep(.83, .985, time) : smoothStep(.55, .8, time);
    const drawn = mix(0, beforeLength + toTopRight, around) + closed * (outline.total - toTopRight + SOFT_END);
    const tail = beforeLength * (isPinned ? leaving : 0);
    drawEdge(pipelines, closed >= 1 || strokeShape(line, {
      from: tail, to: drawn, width: 1.5, softStart: tail > 0 || !isPinned ? SOFT_END * (1 - closed) : 0, softEnd: SOFT_END,
    }, lengths), smoothStep(.94, 1, time));

    const footDrawn = clamp((drawn - beforeLength - (outline.total - outline.footLeft)) / (outline.footLeft - outline.footRight));
    fillCard(pipelines, smoothStep(0, 1, footDrawn), isPinned ? closed : 1);
    pipelines.text.style.opacity = round(smoothStep(.15, 1, footDrawn));
    // The title turns violet as the line passes under it.
    const reached = footDrawn * width * 1.1 - 30;
    if (reached <= 0) colorTitle(pipelines, 0);
    else if (reached >= titleWidth + 60) colorTitle(pipelines, 1);
    else {
      const strength = smoothStep(0, 60, reached);
      const near = reached / titleWidth > .5 ? 'gradient-end' : 'gradient-start';
      title.style.background = `linear-gradient(90deg,${blend('text', 'gradient-start', strength)},${blend('text', near, strength)} ${round(Math.max(0, reached - 50))}px,var(--text) ${round(reached + 30)}px)`;
      title.style.webkitBackgroundClip = 'text';
      title.style.backgroundClip = 'text';
    }
  };

  /** The line that came out of the second drawing carries on from its dot, still attached, and becomes the first written word.
      @param {number[]} corner @param {number} written 0 to 1: how far the third drawing is @param {number} story */
  const lineFromPipelines = (corner, written, story) => {
    const { stage } = record;
    const from = pipelines.stage;
    const [start, end] = STORY[1];
    const [foldX, foldY] = pipelinesFold((story - start) / (end - start));
    const dot = [
      mix(from.left, pipelines.left + layout.inset[0], foldX) + mix(from.width, 160, foldX) - corner[0],
      mix(from.top + from.height / 2, pipelines.top + layout.drop + layout.inset[1] + 40, foldY) - corner[1],
    ];
    const firstWord = [stage.left - corner[0], stage.top + stage.height / 2 * (1 + ROWS[0]) - corner[1]];
    const above = stage.top - 14 - corner[1];
    const toward = [dot[0] + mix(150, 60, foldX), above - 10];
    const toward2 = [firstWord[0] - 14, above - 8];
    const line = Array.from({ length: 49 }, (_, i) => bezierAt(dot, toward, toward2, firstWord, i / 48));
    const lengths = lengthsAlong(line);
    const total = lengths.at(-1);
    return { line, lengths, head: total * glide(0, .16, written), tail: total * smoothStep(.17, .34, written), ruled: written * 2.2 - .1 };
  };

  /** 3. Both sides of the card run down with the writing and meet at the foot; the top closes over the page once it is in.
      @param {number[]} corner @param {number} time @param {number} story */
  const playRecord = (corner, time, story) => {
    const { isPinned } = layout;
    const { stage, outline, page: sheet } = record;
    const [starts] = STORY[2];
    const writing = isPinned ? (story - starts) / (ROW_CLOSES - starts) : 0;   // while pinned, it is all written before the row closes
    const closing = rowClosed(story);
    record.draw(stage, corner, {
      page: sheet,
      progress: (isPinned ? glide(.15, .98, writing) : glide(.02, .72, time)) * 1.16,
      folded: isPinned ? smoothStep(0, .78, closing) : smoothStep(.74, .95, time),
      arriving: isPinned ? lineFromPipelines(corner, writing, story) : null,
      penSize: isPinned ? 1 : smoothStep(0, .04, time),
      restsAt: isPinned ? 40 - corner[1] + record.top + layout.inset[1] : 40,
    });

    const around = isPinned ? glide(.06, .9, writing) : glide(0, .72, time);
    const down = around * (outline.total - outline.footMiddle + SOFT_END * .6);
    const closed = isPinned ? smoothStep(.8, 1, closing) : 1;
    const meeting = SOFT_END * (1 - smoothStep(.9, 1, around));
    let edge = '';
    if (around >= 1 && closed >= 1) edge = true;
    else if (around > 0 && isPinned) {
      const width = 1.5 * smoothStep(0, .16, around);
      const top = closed * (outline.right + SOFT_END);
      edge = strokeShape(outline.stretch(0, -down), { width, softStart: SOFT_END * (1 - closed), softEnd: meeting })
        + strokeShape(outline.stretch(outline.right - top, outline.right + down), { width, softStart: SOFT_END, softEnd: meeting });
    } else if (around > 0) {
      const middle = outline.right / 2;   // both strokes start at the middle of the top edge
      edge = strokeShape(outline.stretch(middle + 4, -down), { width: 1.5, softEnd: meeting })
        + strokeShape(outline.stretch(middle - 4, outline.right + down), { width: 1.5, softEnd: meeting });
    }
    drawEdge(record, edge, smoothStep(.93, 1, isPinned ? closing : time));
    fillCard(record, smoothStep(0, .5, around), closed);
    colorTitle(record, smoothStep(.42, .92, around));
    record.text.style.opacity = round(smoothStep(.5, .95, around));
  };
  const PLAYS = [playResearch, playPipelines, playRecord];

  /** @param {Card} card */
  const clearStyles = (card) => {
    for (const name of ['--fill', '--lid']) card.item.style.removeProperty(name);
    card.text.removeAttribute('style');
    card.title.removeAttribute('style');
    drawEdge(card, '', 0);
  };
  /** @param {Card} card @param {Card['state']} state */
  const setState = (card, state) => {
    if (card.state === state) return;
    card.state = state;
    card.replayStarted = 0;
    clearStyles(card);
    const { classList } = card.item;
    for (const name of ['waiting', 'drawing', 'finished']) classList.toggle(`is-${name}`, name === state);
    classList.remove('is-settled');
    card.item.dataset.cursor = state === 'finished' ? 'card' : '';   // for shared/cursor.js
    if (state === 'finished') {
      void card.item.offsetWidth;   // so the card takes its finished colors at once, and only pointing at it is softened
      classList.add('is-settled');
    } else if (state === 'waiting') {
      colorTitle(card, 0);
      card.text.style.opacity = 0;
    }
  };

  /** Draw a card's small picture part way, for the replay. At 1 it is the picture in index.html. @param {Card} card @param {number} share */
  const drawInCard = (card, share) => {
    const corner = [0, 0];
    if (card === research) card.draw(IN_CARD, corner, { grown: share, foldX: 1, foldY: 1 });
    else if (card === pipelines) card.draw(IN_CARD, corner, { head: mix(ENTERS_AT, 1, share), foldX: 1, foldY: 1 });
    else card.draw(IN_CARD, corner, { progress: share, folded: 1, isReplay: true });
  };
  /** @param {Card} card */
  const drawReplay = (card) => {
    const share = (performance.now() - card.replayStarted) / REPLAY_MS;
    card.item.classList.toggle('is-drawing', share < 1);
    if (share < 1) drawInCard(card, glide(0, 1, share)); else card.replayStarted = 0;
  };

  /* ==== 6. The section ==== */
  const sideBySide = window.matchMedia(`(min-width: ${SIDE_BY_SIDE_FROM}px)`);
  /* The height of the screen while a phone's toolbar shows. The toolbar shrinks as the visitor
     scrolls, so using the current height would move every drawing part way through. */
  const screenRuler = document.createElement('div');
  screenRuler.style.cssText = 'position: absolute; top: 0; left: 0; width: 100%; visibility: hidden; pointer-events: none; height: 100vh; height: 100svh';
  let drawnDrop = null;      // how far down the row of cards is now

  /** Make the parts that only the script uses. */
  const createParts = () => {
    section.append(screenRuler);
    [createResearch, createPipelines, createRecord].forEach((create, i) => {
      const card = cards[i];
      const group = new Shape('g', card.picture, { class: 'moving-drawing' });
      card.draw = create(group.element);
      const outline = new Shape('svg', card.item, { class: 'card-outline', 'aria-hidden': 'true' });
      card.edge = new Shape('rect', outline.element, { x: .5, y: .5, rx: 15.5 });
      card.edgeStroke = new Shape('path', outline.element);
      card.edgeStroke.paint({ fill: 'var(--accent)' });
      card.outlineSvg = outline;
      if (card === research) {
        // The network and its loop pass around every title and number, never through them.
        card.gaps = [[outline, card.edgeStroke, 'what-we-build-edge-gaps'], [{ element: card.picture }, group, 'what-we-build-drawing-gaps']].map(([parent, masked, id]) => {
          const area = { x: -3000, y: -3000, width: 8000, height: 8000 };
          const mask = new Shape('mask', parent.element, { id, maskUnits: 'userSpaceOnUse', ...area });
          new Shape('rect', mask.element, { ...area, fill: '#fff' });
          masked.set({ mask: `url(#${id})` });
          return cards.flatMap((other) => [other.title, other.number].map((words) => ({ other, words, hole: new Shape('rect', mask.element, { rx: 6, fill: '#000' }) })));
        });
      }
      card.item.addEventListener('pointerenter', (event) => {
        if (event.pointerType === 'mouse' && card.state === 'finished' && !card.replayStarted) card.replayStarted = performance.now();
      });
    });
  };

  /** Where everything sits. Runs again when the screen changes or the fonts arrive. */
  const spoken = Parallax.spokenWords(section);
  const measure = () => {
    section.classList.remove('is-pinned');
    section.style.height = '';
    row.style.transform = '';
    drawnDrop = null;
    const screenHeight = screenRuler.clientHeight;
    const columns = sideBySide.matches ? 3 : 1;

    // Pinned, from the top: the heading, a gap, the space the drawings use, and the row of cards.
    const headingTop = Math.round(clamp(screenHeight * .095, 48, 88));
    const gap = parseFloat(getComputedStyle(row).marginTop);
    const rowHeight = row.offsetHeight;
    const rowTop = headingTop + heading.offsetHeight + gap;
    const free = screenHeight - clamp(screenHeight * .05, 22, 46) - rowTop - rowHeight;
    const tallest = Math.max(TALLEST_STAGE, Math.min(free - EMPTY_AT_MOST * screenHeight, page.clientWidth * TALLEST_SHAPE));
    const drop = Math.min(tallest, free);
    const isPinned = columns === 3 && drop + gap - 34 >= SHORTEST_STAGE;
    let storyEnd = 0;
    if (isPinned) {
      section.classList.add('is-pinned');
      pinnedArea.style.setProperty('--heading-top', `${headingTop}px`);
      // The row closes at about the speed of the page, so the next section never catches it.
      storyEnd = ROW_CLOSES + Math.max(.27, drop / screenHeight);
      section.style.height = `${Math.round(rowTop + rowHeight + screenHeight * (storyEnd + .05))}px`;
    }
    const cardStyle = getComputedStyle(research.item);
    const inset = [parseFloat(cardStyle.paddingLeft) + 1, parseFloat(cardStyle.paddingTop) + 1];   // 1 for the border
    layout = { isPinned, screenHeight, drop, storyEnd, columns, inset };
    if (isPinned) spoken.place(cards.map(({ item }, i) => ({ words: item, at: (STORY[i][1] ?? storyEnd) * screenHeight })), screenHeight);
    else spoken.remove();

    const base = (isPinned ? pinnedArea : section).getBoundingClientRect();
    for (const card of cards) {
      const box = card.item.getBoundingClientRect();
      Object.assign(card, {
        left: box.left - base.left, top: box.top - base.top, width: box.width, height: box.height,
        titleWidth: card.title.offsetWidth, outline: createOutline(box.width, box.height), drawnAt: '',
      });
      card.outlineSvg.set({ width: round(box.width), height: round(box.height) });
      card.edge.set({ width: round(box.width - 1), height: round(box.height - 1) });
    }
    if (isPinned) measurePinnedStages(base, headingTop + heading.offsetHeight + 18, rowTop + drop);
    else measureCardStages();
    research.loop = createLoop(research.stage);
    measureGaps();
  };

  /** The large drawings share the space between the heading and the cards. @param {DOMRect} base @param {number} top @param {number} cardsTop */
  const measurePinnedStages = (base, top, cardsTop) => {
    const pageBox = page.getBoundingClientRect();
    const height = cardsTop - 20 - top;
    const stage = {
      left: pageBox.left - base.left, top, width: pageBox.width, height,
      scale: clamp(height / 310, .72, 1.1), pen: clamp(height / 150, 1.6, 2.1), letterHeight: 0,
    };
    research.stage = stage;
    const threads = { ...stage, top: top + 4, width: stage.width - 10, height: height - 26 };
    pipelines.stage = threads;
    const letters = { ...stage, top: top + 16, height: height - 40 };
    record.stage = { ...letters, letterHeight: Math.min(letters.height * .105, letters.width / 50) };
    record.page = PAGES.wide;

    // The threads come in from the edge of the window.
    const windowEdge = -base.left - 24;
    pipelines.wayIn = THREADS.map(({ line: [first, second] }) => {
      const yOf = (share) => threads.top + threads.height / 2 + share * threads.height / 2;
      const from = [windowEdge, yOf(first[1] * .92)];
      const to = [threads.left, yOf(first[1])];
      const reach = (to[0] - from[0]) * .4;
      const slope = (second[1] - first[1]) / (second[0] - first[0]) * threads.height / 2 / threads.width;
      return Array.from({ length: 15 }, (_, i) => bezierAt(from, [from[0] + reach, from[1]], [to[0] - reach, to[1] - reach * slope], to, i / 14));
    });
    // One more line runs under them, turns down beside the card and becomes its edge.
    const turn = Array.from({ length: 13 }, (_, i) => {
      const angle = i / 12 * Math.PI / 2;
      return [pipelines.left + .5 - 26 + 26 * Math.sin(angle), cardsTop - 24 + 40 * (1 - Math.cos(angle))];
    });
    pipelines.edgeWayIn = [[windowEdge, cardsTop - 24], ...turn];
  };

  /** With less room, each card draws inside itself, above its title. */
  const measureCardStages = () => {
    const LARGE_CARD = 420;   // pixels wide
    for (const card of cards) {
      const width = Math.min(card.width - layout.inset[0] - 52, 680);
      card.stage = {
        left: layout.inset[0] - 4, top: 24, width, height: card.title.offsetTop - 24 - 8,
        scale: width < LARGE_CARD ? .5 : .62, pen: 1.5, letterHeight: 0,
      };
    }
    pipelines.wayIn = null;
    pipelines.stage.top += 4;
    pipelines.stage.height -= 8;
    const { stage } = record;
    const hasWideLines = stage.width > 520;
    stage.top += 10;
    stage.height -= 22;
    stage.pen = stage.width < LARGE_CARD ? 1.3 : 1.4;
    stage.letterHeight = Math.min(stage.height * .17, stage.width / (hasWideLines ? 40 : 21));
    record.page = hasWideLines ? PAGES.medium : PAGES.narrow;
  };

  const measureGaps = () => research.gaps.forEach((gaps, i) => gaps.forEach(({ other, words, hole }) => {
    const isNear = layout.isPinned || other === research;
    hole.show(isNear);
    if (!isNear) return;
    // The first mask counts from the card's corner, the second from its drawing's.
    const [insetX, insetY] = i ? layout.inset : [0, 0];
    const isTitle = words === other.title;
    const margin = isTitle ? 9 : 7;
    hole.set({
      x: round(words.offsetLeft + other.item.offsetLeft - research.item.offsetLeft - insetX + 1 - margin), y: round(words.offsetTop - insetY + 1 - 4),
      width: round(words.offsetWidth + margin * 2), height: round(words.offsetHeight + (isTitle ? 2 : 8)),
    });
  }));

  /* Where the reader is, for a change of screen: the card being read, the story while pinned, and otherwise how
     far down the screen that card is, in screens. */
  let place = { card: cards.length - 1, story: null, cardTop: null };
  const QUICKEST_CARD = .7;   // seconds
  /** On a quick flick a card goes on drawing for a moment, so its picture never just appears. @param {Card} card
      @param {number} wanted 0 to 1 @param {number} deltaSeconds 0 to go there at once @returns {number} 0 to 1 */
  const paceCard = (card, wanted, deltaSeconds) => {
    const longest = deltaSeconds > 0 && card.time !== null ? deltaSeconds / QUICKEST_CARD : 1;
    card.time = (card.time ?? wanted) + clamp(wanted - (card.time ?? wanted), -longest, longest);
    return card.time;
  };
  let lastTop = 0;
  /** @param {number} scrollLag how many pixels the drawings trail the page
      @param {number} [deltaSeconds] since the last frame; without it, everything goes to its place at once */
  const update = (scrollLag, deltaSeconds = 0) => {
    const { isPinned, screenHeight, drop: fullDrop, columns, inset } = layout;
    const { top } = section.getBoundingClientRect();
    const hasJumped = Math.abs(top - lastTop) > screenHeight;   // a menu link
    lastTop = top;
    // The drawings glide after the page, except while the row closes: there it must keep pace with the page itself.
    const lag = isPinned ? scrollLag * (1 - smoothStep(ROW_CLOSES - .35, ROW_CLOSES - .02, -top / screenHeight)) : 0;
    const story = -(top + lag) / screenHeight;
    const drop = isPinned ? fullDrop * rowOpened(story) * (1 - rowClosed(story)) : 0;
    if (drop !== drawnDrop) {
      row.style.transform = drop ? `translateY(${round(drop)}px)` : '';
      drawnDrop = drop;
    }
    if (isPinned) {
      const now = -top / screenHeight;
      place = { card: STORY.findIndex(([, end]) => end === null || now < end), story: now, cardTop: null };
    } else if (columns > 1) {   // all three cards are read at once, so an earlier place in the story still holds
      place = { ...place, cardTop: (top + cards[place.card].top) / screenHeight };
    } else {
      const card = Math.max(0, cards.findLastIndex((other) => top + other.top <= screenHeight / 2));
      place = { card, story: null, cardTop: (top + cards[card].top) / screenHeight };
    }

    cards.forEach((card, i) => {
      let time;
      let corner = inset;
      if (isPinned) {
        const [start, end] = STORY[i];
        time = clamp((story - start) / ((end ?? layout.storyEnd) - start));
        corner = [card.left + inset[0], card.top + drop + inset[1]];
      } else {
        // A card builds while its top climbs from near the foot of the screen to past the middle, further when each card has
        // the whole width; a card in the middle of the screen is finished. Cards side by side take turns.
        const climb = columns > 1 ? Math.max(screenHeight * .3, 180) : Math.max(screenHeight * .56, 240);
        const start = screenHeight * .95 - (columns > 1 ? i * .35 * climb : 0);
        time = paceCard(card, clamp((start - top - card.top) / climb), hasJumped ? 0 : deltaSeconds);
      }
      if (card.replayStarted && time >= 1) {
        drawReplay(card);
        return;
      }
      const state = time <= 0 ? 'waiting' : time >= 1 ? 'finished' : 'drawing';
      const drawnAt = state === 'drawing' ? `${time} ${drop} ${isPinned ? story : ''}` : state;
      if (drawnAt === card.drawnAt) return;
      card.drawnAt = drawnAt;
      setState(card, state);
      if (state === 'drawing') PLAYS[i](corner, time, story);
    });
  };

  /* ---- Moving, or finished from the start ---- */
  let isMoving = false;
  let hasFailed = false;
  let measuredFor = '';      // the size of the screen
  const screenSize = () => `${screenRuler.clientWidth}x${screenRuler.clientHeight}`;
  /** Back to the plain section, with all three cards finished. */
  const showFinished = () => {
    isMoving = false;
    spoken.remove();
    section.classList.remove('is-moving', 'is-pinned');
    section.style.height = '';
    row.style.transform = '';
    for (const card of cards) {
      clearStyles(card);
      card.item.classList.remove('is-waiting', 'is-drawing', 'is-finished', 'is-settled');
      Object.assign(card, { state: '', drawnAt: '', replayStarted: 0, time: null });
    }
  };

  /** Do some of the work. If it fails, show the finished cards: cards that wait forever would hide their words. @param {() => void} work */
  const orShowFinished = (work) => {
    try {
      work();
    } catch (error) {
      hasFailed = true;
      showFinished();
      throw error;
    }
  };
  const measureAndDraw = () => {
    measure();
    update(0);
  };
  const start = () => {
    isMoving = true;
    section.classList.add('is-moving');
    measuredFor = screenSize();
    orShowFinished(measureAndDraw);
  };

  /* Whether the section is at the middle of the screen. During a resize it still says where the visitor was
     before the sections above changed their height; how-it-works.js explains why. */
  let isReading = false;
  new IntersectionObserver((entries) => { isReading = entries.at(-1).isIntersecting; }, { rootMargin: '-50% 0px' }).observe(section);
  /** Someone reading a card stays at that card when the window changes size or a phone is turned. */
  const keepPlace = ({ card, story, cardTop }) => {
    const { isPinned, screenHeight } = layout;
    const { top } = section.getBoundingClientRect();
    let wanted;      // for the section's top, in pixels from the top of the screen
    if (isPinned) wanted = -(story ?? STORY[card][1] ?? ROW_CLOSES) * screenHeight;
    else wanted = (cardTop === null ? (screenHeight - cards[card].height) / 2 : cardTop * screenHeight) - cards[card].top;
    window.scrollTo({ top: window.scrollY + top - wanted, behavior: 'instant' });
  };
  const onResize = () => {
    if (!isMoving || screenSize() === measuredFor) return;
    measuredFor = screenSize();
    const before = place;
    orShowFinished(() => {
      measure();
      if (isReading) keepPlace(before);
      update(0);
    });
  };

  createParts();
  if (!reducedMotion.matches) start();
  Parallax.onFrame(section, ({ scrollLag, deltaSeconds, cameBack }) => {
    if (isMoving) orShowFinished(() => update(scrollLag, cameBack ? 0 : deltaSeconds));
  });
  window.addEventListener('resize', onResize);
  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) showFinished(); else if (!hasFailed) start();
  });
  // Words are measured in their real font, which can arrive after the first measurement. If the screen has just
  // changed too, onResize is about to run, after the sections above have taken their new heights.
  if (document.fonts) {
    document.fonts.addEventListener('loadingdone', () => {
      if (isMoving && screenSize() === measuredFor) orShowFinished(measureAndDraw);
    });
  }
})();
