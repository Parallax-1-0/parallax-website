/* How it works: six steps on a sideways track, joined by one continuous line.

   Everything is read from the scroll position alone, so scrolling back up plays it
   backwards. The file has five parts:

     1. Sketch       small drawing tools
     2. Measuring    where everything in each picture sits, worked out once per screen size
     3. The steps    one function for each picture
     4. The track    timing, and what each step is told on every frame
     5. The buttons

   To change one step, change its function, its measurements and its row in STEPS. A step
   never reads another step's drawing: whatever crosses from one to the next comes in through
   its three inputs, `sketch`, `layout` and `moment`. After changing any timing, run the
   smoothness check in mockup/tools/smooth-how.mjs.
   shared/animation.js explains how to draw. */
(() => {
  'use strict';

  const section = document.getElementById('how-it-works');
  if (!section) return;
  const pinnedArea = section.querySelector('.pinned-area');
  const movingPicture = section.querySelector('.moving-picture');
  const buttonRow = section.querySelector('.step-buttons');
  const buttons = [...buttonRow.querySelectorAll('button')];
  const items = [...section.querySelectorAll('.steps > li')];
  const stillPictures = items.map((item) => item.querySelector('canvas'));

  // Without a canvas the page keeps its plain list of words.
  const movingContext = movingPicture.getContext('2d');
  if (!movingContext) return;

  const { clamp, mix, smoothStep, seededRandom, reducedMotion, pointer } = Parallax;
  const FULL_TURN = Math.PI * 2;

  /* ---- Settings ---- */
  const WIDE_FROM = 860;                      // wider than this, words stand beside the heading; matches how-it-works.css
  const PHONE_UP_TO = 600;
  const SHORTEST_PINNED = { wide: 540, narrow: 620 };   // pixels; a shorter screen shows the still pictures
  const CRAMPED_BELOW = 310;                  // pixels; on narrow screens, a lower picture stacks its labels
  const TINY_BELOW = 350;                     // pixels wide; the smallest phones get smaller labels
  const HEADING_FONT = 'Geist,Inter,system-ui,sans-serif';
  const BODY_FONT = 'Inter,system-ui,sans-serif';
  const LINE_WIDTH = 2.5;
  const TIP_RADIUS = 4.5;                     // mockup/tools/smooth-how.mjs finds the line's tip by this size

  /** The section's own colors. The first five come from shared/page.css. */
  const COLORS = {
    text: '#eeedf2', soft: '#a9a6b4', line: '#2c2a33', accent: '#9d82f0', background: '#0d0c11',
    paleViolet: '#b9a4ff', ground: '#4b4658', order: '#9379e4', onOrder: '#17151c',
  };
  const readColors = () => {
    const styles = getComputedStyle(section);
    const names = { text: '--text', soft: '--text-soft', line: '--line', accent: '--accent', background: '--background' };
    for (const [key, name] of Object.entries(names)) COLORS[key] = styles.getPropertyValue(name).trim() || COLORS[key];
  };
  readColors();

  /* ==== 1. Sketch: small drawing tools ====
     A path is a list of points, [x, y] or [x, y, slowness]. `slowness` says how slowly the pen
     crosses the stretch that ends at that point: 1 is normal and close to 0 is a leap. */

  /** @param {number[]} from @param {number[]} to @returns {number} its length, or less where the pen leaps */
  const stretchLength = (from, to) => Math.hypot(to[0] - from[0], to[1] - from[1]) * (to[2] || 1);
  /** @param {number[][]} path @returns {number} */
  const pathLength = (path) => {
    let total = 0;
    for (let i = 1; i < path.length; i += 1) total += stretchLength(path[i - 1], path[i]);
    return total;
  };
  /** How much of a left-to-right path lies left of x. @param {number[][]} path @param {number} x @returns {number} 0 to 1 */
  const shareLeftOf = (path, x) => {
    let total = 0;
    for (let i = 1; i < path.length; i += 1) {
      const from = path[i - 1];
      const to = path[i];
      const length = stretchLength(from, to);
      if (to[0] >= x) {
        total += length * clamp((x - from[0]) / Math.max(1e-6, to[0] - from[0]));
        break;
      }
      total += length;
    }
    return total / Math.max(1, pathLength(path));
  };
  /** A smooth S from one height to another. @param {number} startX @param {number} startY @param {number} endX @param {number} endY
      @param {number} [pieces] @returns {number[][]} */
  const curveBetween = (startX, startY, endX, endY, pieces = 28) => Array.from({ length: pieces + 1 }, (_, i) => {
    const share = i / pieces;
    return [mix(startX, endX, share), mix(startY, endY, share * share * (3 - 2 * share))];
  });

  /** Paints on one canvas. */
  class Sketch {
    /** @param {CanvasRenderingContext2D} context */
    constructor(context) {
      this.context = context;
      this.width = 0;           // of the picture, in pixels
      this.offsetX = 0;         // how far the picture has slid from its place
      this.groupLeft = null;    // the left edge shared by labels that belong together
    }

    /** @param {number[][]} points @param {{ color: string | CanvasGradient, width: number, opacity?: number, dash?: number[] }} style */
    line(points, { color, width, opacity = 1, dash }) {
      const { context } = this;
      context.save();
      context.globalAlpha *= opacity;
      context.strokeStyle = color;
      context.lineWidth = width;
      context.lineJoin = 'round';
      context.lineCap = dash ? 'butt' : 'round';
      if (dash) context.setLineDash(dash);
      context.beginPath();
      points.forEach(([x, y], i) => (i ? context.lineTo(x, y) : context.moveTo(x, y)));
      context.stroke();
      context.restore();
    }

    /** THE LINE that joins the steps: paint a path from share `from` to share `share`.
        @param {number[][]} path @param {number} share 0 to 1
        @param {{ color?: string | CanvasGradient, width?: number, from?: number }} [style]
        @returns {number[] | null} where its tip is */
    trace(path, share, { color = COLORS.text, width = LINE_WIDTH, from = 0 } = {}) {
      if (share <= 0 || path.length < 2) return null;
      const total = pathLength(path);
      let toPaint = total * Math.min(1, share);
      let toSkip = total * from;
      let tip = path[0];
      const points = [];
      for (let i = 1; i < path.length; i += 1) {
        const [startX, startY] = path[i - 1];
        const [endX, endY] = path[i];
        const length = stretchLength(path[i - 1], path[i]);
        const end = length > 0 ? Math.min(1, toPaint / length) : 1;
        const start = length > 0 ? Math.min(1, toSkip / length) : 0;
        tip = [mix(startX, endX, end), mix(startY, endY, end)];
        if (start < end) {
          if (!points.length) points.push([mix(startX, endX, start), mix(startY, endY, start)]);
          points.push(tip);
        }
        toPaint -= length;
        toSkip = Math.max(0, toSkip - length);
        if (toPaint <= 0) break;
      }
      if (points.length > 1) this.line(points, { color, width });
      return tip;
    }

    /** @param {number} x @param {number} y @param {number} radius @param {string} color */
    dot(x, y, radius, color) {
      const { context } = this;
      context.fillStyle = color;
      context.beginPath();
      context.arc(x, y, radius, 0, 7);
      context.fill();
    }

    /** @param {number} x @param {number} y @param {number} radius @param {string} color @param {number} opacity */
    ring(x, y, radius, color, opacity) {
      const { context } = this;
      context.save();
      context.globalAlpha = opacity;
      context.strokeStyle = color;
      context.lineWidth = 2;
      context.beginPath();
      context.arc(x, y, radius, 0, 7);
      context.stroke();
      context.restore();
    }

    /** @param {number} left @param {number} top @param {number} width @param {number} height @param {string} color @param {number} [opacity] */
    box(left, top, width, height, color, opacity = 1) {
      const { context } = this;
      context.save();
      context.globalAlpha = opacity;
      context.fillStyle = color;
      context.fillRect(left, top, width, height);
      context.restore();
    }

    /** @param {string} words @param {number} size @param {string} [family] @param {number} [weight] @returns {number} their width, in pixels */
    widthOf(words, size, family = BODY_FONT, weight = 400) {
      this.context.font = `${weight} ${size}px ${family}`;
      return this.context.measureText(words).width;
    }

    /** While a picture slides, its labels fade as whole words before the edge of the screen can cut them.
        @param {number} left @param {number} right of the label, before sliding @returns {number} 0 to 1 */
    edgeFade(left, right) {
      const margin = clamp(this.width * .06, 28, 86);
      const fade = (atRest, now) => (now >= atRest ? 1 : smoothStep(4, Math.max(8, Math.min(margin, atRest)), now));
      const start = this.groupLeft === null ? left : Math.min(left, this.groupLeft);
      return fade(start, start + this.offsetX) * fade(this.width - right, this.width - right - this.offsetX);
    }

    /** @param {string} words @param {number} x @param {number} y
        @param {{ size: number, color?: string | CanvasGradient, opacity?: number, align?: CanvasTextAlign, family?: string,
          weight?: number, outlined?: boolean }} style `outlined` keeps the words readable over the drawing */
    text(words, x, y, { size, color = COLORS.text, opacity = 1, align = 'left', family = BODY_FONT, weight = 400, outlined = false }) {
      if (opacity <= .01) return;
      const { context } = this;
      let shown = opacity;
      if (this.offsetX) {
        const width = this.widthOf(words, size, family, weight);
        const left = { left: x, right: x - width, center: x - width / 2 }[align];
        shown *= this.edgeFade(left, left + width);
        if (shown <= .01) return;
      }
      context.save();
      context.font = `${weight} ${size}px ${family}`;
      context.globalAlpha *= shown;
      context.textAlign = align;
      context.textBaseline = 'alphabetic';
      if (outlined) {
        context.strokeStyle = COLORS.background;
        context.lineWidth = 5;
        context.lineJoin = 'round';
        context.strokeText(words, x, y);
      }
      context.fillStyle = color;
      context.fillText(words, x, y);
      context.restore();
    }

    /** Words written behind the pen: solid up to a soft edge, never a hard slice.
        @param {string} words @param {number} x @param {number} y @param {number} penX @param {boolean} isDone
        @param {{ size: number, family?: string, weight?: number }} style */
    textBehindPen(words, x, y, penX, isDone, style) {
      let color = COLORS.text;
      if (!isDone) {
        color = this.context.createLinearGradient(penX - 70, 0, penX, 0);
        color.addColorStop(0, COLORS.text);
        color.addColorStop(1, 'rgba(238,237,242,0)');
      }
      this.text(words, x, y, { ...style, color });
    }
  }

  /* ==== 2. Measuring ====
     Runs once for each screen size. Every number a picture needs that does not move is here. */

  /** Step 1: a made-up day of prices. The marked stretch is a small move, easy to miss without the labels.
      @param {Layout} layout its size only: the pictures are not measured yet */
  const measureMarket = ({ width, height, isPhone }) => {
    const gap = Math.round(clamp(width * .0223, isPhone ? 21 : 20, 48));
    const left = isPhone ? 34 : width <= WIDE_FROM ? 74 : Math.max(.17 * width, 226);
    const count = Math.floor((width * (isPhone ? .93 : .935) - left) / gap) + 1;
    const random = seededRandom(41);
    // The day's shape: [share of the day, price], with 0 at the top.
    const shape = [[0, .4], [.07, .66], [.13, .52], [.24, .93], [.31, .8], [.44, .12], [.52, .36], [.6, .33], [.74, .44], [.81, .38], [.9, .55], [1, .47]];
    const shapeAt = (share) => {
      let i = 1;
      while (i < shape.length - 1 && shape[i][0] < share) i += 1;
      const [fromShare, fromPrice] = shape[i - 1];
      const [toShare, toPrice] = shape[i];
      return mix(fromPrice, toPrice, clamp((share - fromShare) / (toShare - fromShare)));
    };
    const filing = Math.round(count * (isPhone ? .55 : .62));   // the candle at which each piece of news arrives
    const report = filing + (isPhone ? 3 : 4);
    const candles = [];
    let open = .5;
    for (let i = 0; i < count; i += 1) {
      const isCalm = i >= filing - 1;
      const close = i === count - 1 ? .47 : clamp(shapeAt(i / (count - 1)) + (random() - .5) * (isCalm ? .07 : .13), .11, .93);
      const high = clamp(Math.min(open, close) - random() * (isCalm ? .05 : .075) - .012, .05, .92);
      const low = clamp(Math.max(open, close) + random() * (isCalm ? .05 : .075) + .012, .22, .985);
      candles.push({ x: left + i * gap, open, close, high, low, isUp: close <= open });
      open = close;
    }
    const isTight = (report - filing) * gap < 112;   // no room for both labels side by side above their candles
    return {
      candles, left, gap, filing, report, isTight,
      right: left + (count - 1) * gap,
      jitter: Array.from({ length: 600 }, () => random() - .5),
      labelRoom: isTight ? Math.min(62, height * .2) : 0,
    };
  };

  /** Step 2: six companies in a cloud of points. Each has a place once the turn is finished, and a depth before it.
      @param {Layout} layout its size only */
  const TRANSFORMER_MAKER = 3;   // the company the thesis is about
  const measureCompanies = ({ width, height, scale, isPhone, isTall }) => {
    const random = seededRandom(7);
    const halfWidth = .42 * width;
    const centerX = .5 * width;
    const places = isTall
      ? [[.17, .1], [.74, .24], [.26, .42], [.64, .58], [.18, .76], [.8, .9]]
      : [[.155, .25], [.385, .55], [.235, .9], [.615, .75], [.475, .12], [.86, .29]];
    const depths = [.55, -.7, .3, .05, .75, -.5];
    const companies = places.map(([x, y], i) => [(x * width - centerX) / halfWidth, (y - .5) * height / halfWidth, depths[i]]);
    const [radius, largeRadius] = isPhone ? [10, 15] : [13 * Math.max(.85, scale), 21 * Math.max(.8, scale)];
    const points = [];
    const pointsEach = isPhone ? 70 : 130;
    companies.forEach(([x, y, z], i) => {
      const isMain = i === TRANSFORMER_MAKER;
      const reach = (isMain ? largeRadius : radius) / halfWidth;
      for (let n = 0; n < (isMain ? pointsEach * 2 : pointsEach); n += 1) {
        const angle = random() * 6.283;
        const distance = Math.sqrt(random()) * reach;
        points.push({
          x: x + Math.cos(angle) * distance, y: y + Math.sin(angle) * distance, z: z + (random() * 2 - 1) * .2,
          kind: isMain ? 'main' : 'company', size: 1.4 + 1.2 * random(),
          looseX: random() - .5 + random() - .5, looseY: random() - .5 + random() - .5,
        });
      }
    });
    for (let n = 0; n < (isPhone ? 300 : 760); n += 1) {
      points.push({
        x: (random() * 2 - 1) * 1.12, y: (random() * 2 - 1) * height * .49 / halfWidth, z: (random() * 2 - 1) * .85,
        kind: 'stray', size: 1.4 + random(), looseX: 0, looseY: 0,
      });
    }
    return { companies, points, halfWidth, centerX, radius, largeRadius, halfHeight: height * .49 / halfWidth };
  };

  /** Step 3: the page the thesis is written on. */
  const CLAIMS = [
    { claim: 'Data centers need more power.', source: 'Contract, March' },
    { claim: 'Utilities are ordering more transformers.', source: 'Company filing, April' },
    { claim: 'Few plants can make them.', source: 'Trade report, May' },
    { claim: 'Prices have barely reacted.', source: 'Price history' },
  ];
  /** @param {Sketch} sketch only measures words here @param {Layout} layout its size only */
  const measurePage = (sketch, { width, height, band, margin, levels, isPhone, isTall }) => {
    const longest = CLAIMS[1];
    const left = isTall ? margin : .165 * width;
    const padding = isTall ? (isPhone ? 14 : 22) : 28;
    const room = isTall
      ? width - margin * 2 - padding * 2
      : Math.min(.6 * width, width - left - padding * 2 - 40 - sketch.widthOf(longest.source, 16));
    const titleRule = levels.write;
    const bottom = levels.challenge;
    let fontSize = isTall ? 28 : Math.min(38, height * .082);
    fontSize = Math.min(fontSize, fontSize * room / sketch.widthOf(longest.claim, fontSize, HEADING_FONT));
    if (isTall) fontSize = Math.min(fontSize, (bottom - titleRule) / 4 * .35);
    return {
      left, padding, fontSize, titleRule, bottom,
      right: isTall ? width - margin : left + padding * 2 + sketch.widthOf(longest.claim, fontSize, HEADING_FONT),
      rowHeight: (bottom - titleRule) / 4,
      top: band.top + (isTall ? -4 : 4),
      fold: isPhone ? 12 : 20,
    };
  };

  /** Step 4: a beam on four supports, and the box that shows how much of the idea is approved. */
  const QUESTIONS = [
    { support: 'Demand', question: 'What if demand slows?', asked: .06 },
    { support: 'Orders', question: 'What if orders are canceled?', asked: .2 },
    { support: 'Supply', question: 'What if new plants open?', asked: .34 },
    { support: 'Price', question: 'Is it already in the price?', asked: .5 },
  ];
  const WEAKEST = 2;             // the support that bends
  const APPROVED_SHARE = .4;     // of the size requested
  /** @param {Layout} layout its size only */
  const measureBeam = ({ width, height, band, levels, isTall }) => {
    const rowHeight = clamp(height * .066, 19, 30);
    const namesBelow = isTall || width < 960;
    const beamY = isTall ? band.top + rowHeight * 4 + height * .15 : levels.execute;
    const floor = band.top + height * .97 - (namesBelow ? 20 : 0);
    const depth = floor - beamY;
    const boxLeft = (isTall ? .745 : .765) * width;
    const boxWidth = (isTall ? .2 : .135) * width;
    return {
      rowHeight, namesBelow, beamY, floor, depth,
      supports: (isTall ? [.15, .3, .45, .6] : [.175, .32, .465, .61]).map((share) => share * width),
      left: (isTall ? .09 : .12) * width,
      right: (isTall ? .67 : .69) * width,
      box: { left: boxLeft, width: boxWidth },
      /** The approved block. Step 5 picks it up from exactly here. */
      approved: { left: boxLeft + 1, bottom: floor, width: boxWidth - 1, height: depth * APPROVED_SHARE },
    };
  };

  /**
   * @typedef {object} Layout  where everything sits, in pixels
   * @property {number} width     of the picture
   * @property {{ top: number, bottom: number }} band  the part of the screen the pictures use
   * @property {number} height    of that band
   * @property {number} scale     1 on a screen with room, less on a shorter one
   * @property {number} margin    at the left and right
   * @property {boolean} isPhone
   * @property {number} labelSize  of the questions in step 4 and the reasons in step 6
   * @property {boolean} isTall   things stand under each other, because there is no room side by side
   * @property {{ map: number, write: number, challenge: number, execute: number, manage: number }} levels
   *   the height at which the line crosses into each step
   * @property {object} market @property {object} companies @property {object} page @property {object} beam
   */
  /** @param {Sketch} sketch only measures words here @param {number} width @param {{ top: number, bottom: number }} band @returns {Layout} */
  const measure = (sketch, width, band) => {
    const height = band.bottom - band.top;
    // Side by side, the labels of a narrow and very low picture would run into each other.
    const isCramped = width <= WIDE_FROM && height < CRAMPED_BELOW;
    const isTall = width / height < 2.1 || isCramped;
    const at = (share) => band.top + share * height;
    const layout = {
      width, band, height, isTall,
      isPhone: width < PHONE_UP_TO,
      labelSize: width < TINY_BELOW ? 12 : width < PHONE_UP_TO ? 14 : 17,
      scale: Math.min(1, height / 475),
      margin: clamp(width * .04, 20, 56),
      levels: { map: at(isTall ? .32 : .5), write: at(.15), challenge: at(isTall ? .93 : .95), execute: at(.42), manage: at(.42) },
    };
    return Object.assign(layout, {
      market: measureMarket(layout),
      companies: measureCompanies(layout),
      page: measurePage(sketch, layout),
      beam: measureBeam(layout),
    });
  };

  /* ==== 3. The six steps ====
     Each function paints one picture and returns where the tip of the line is, or null.
     A tip may have a third number: how large its dot is, 0 to 1. */
  /**
   * What a step is told on every frame.
   * @typedef {object} Moment
   * @property {number} progress   0 to 1: how far this picture has been drawn
   * @property {number} arriving   0 to 1: the line coming in from the left edge
   * @property {number} leaving    0 to 1: the line going out to the right edge
   * @property {number} seconds    since the section was first on screen
   * @property {boolean} still     draw the finished picture, with nothing moving
   * @property {number} drained    step 1: how much of the line's drop from above has run out, 0 to 1
   * @property {number} turn       step 2: extra turn from the pointer, in degrees
   * @property {number | null} rideX  steps 2 and 3: while the track slides from one to the other, where the
   *   tip is, in pixels from the left of step 2; otherwise null
   * @property {number} declinedGone  step 4: how far the declined part has faded, 0 to 1
   * @property {number | null} blockTravel  steps 4 and 5: how far the approved block has moved to step 5,
   *   0 to 1; null while it is still in step 4
   */

  /** 1. Read the market. @param {Sketch} sketch @param {Layout} layout @param {Moment} moment */
  const readTheMarket = (sketch, layout, { progress, leaving, seconds, still, drained }) => {
    const { context } = sketch;
    const { width, band, height, isPhone, margin, levels } = layout;
    const { candles, left, right, gap, filing, report, jitter, isTight, labelRoom } = layout.market;
    const last = candles.length - 1;
    const yOf = (price) => band.top + labelRoom + price * (height - labelRoom);
    const startY = yOf(.5);
    const tick = Math.sin(seconds * 2.3) * 5 + Math.sin(seconds * 5.9) * 3;
    const live = still ? 0 : tick * smoothStep(.8, .95, progress);   // the last price keeps moving

    // The pen: first the drop from the section above, then the price.
    const DROP_SHARE = .16;
    const corner = isPhone ? 12 : 24;
    const dropX = width <= WIDE_FROM ? (isPhone ? 9 : margin - 18) : left - corner - 4;   // small screens: down the margin, clear of the heading
    const drop = [[dropX, 0], [dropX, startY - corner]];
    for (let i = 1; i <= 8; i += 1) {
      const angle = i / 8 * Math.PI / 2;
      drop.push([dropX + corner - corner * Math.cos(angle), startY - corner + corner * Math.sin(angle)]);
    }
    drop.push([left, startY]);
    const written = clamp(progress / .88);
    const dropped = still ? 1 : clamp(written / DROP_SHARE);
    const isPricing = dropped >= 1;
    const penX = still ? right : left + clamp((written - DROP_SHARE) / (1 - DROP_SHARE)) * (right - left);

    // The price is noisy near the pen and calm behind it.
    const closeY = (i) => yOf(candles[i].close) + (i === last ? live : 0);
    const averageY = (i) => {
      let total = 0;
      for (let j = i - 2; j <= i + 2; j += 1) total += yOf(candles[clamp(j, 0, last)].close);
      return total / 5;
    };
    const between = (x, valueOf) => {
      const place = clamp((x - left) / gap, 0, last);
      const i = Math.min(last - 1, Math.floor(place));
      return mix(valueOf(i), valueOf(i + 1), place - i);
    };
    const noiseX = isPricing ? penX + leaving * (width - right + 130) : -1e9;
    const priceY = (x) => {
      const noisy = still ? 0 : clamp((x - (noiseX - 120)) / 120);
      const calmY = between(x, averageY);
      const rawY = between(x, closeY) + jitter[Math.floor(x / 5) % jitter.length] * 14;
      const y = mix(startY, mix(calmY, rawY, noisy), clamp((x - left) / 40));
      return mix(y, closeY(last), clamp((x - (right - 16)) / 16));
    };

    // Candles exist only where the pen has been.
    const candleWidth = Math.round(gap * .6);
    const marked = smoothStep(candles[report].x, candles[report].x + gap * 2.5, penX);
    if (isPricing) {
      candles.forEach((candle, i) => {
        const seen = smoothStep(-6, gap * 1.1, penX + (i ? 0 : 20) + leaving * 400 - candle.x + (penX >= right ? 40 : 0));
        if (seen <= 0) return;
        const isMarked = i >= filing && i <= report;
        const close = i === last ? candle.close + live / (height - labelRoom) : candle.close;
        const openY = yOf(candle.open);
        const nowY = yOf(close);
        const middleY = (openY + nowY) / 2;
        const halfBody = Math.max(1.5, Math.abs(nowY - openY) / 2) * seen;
        const x = Math.round(candle.x);
        const paint = (color, opacity) => {
          context.globalAlpha = opacity;
          context.fillStyle = color;
          context.fillRect(x - .75, mix(middleY, yOf(candle.high), seen), 1.5, (yOf(candle.low) - yOf(candle.high)) * seen);
          context.fillRect(x - candleWidth / 2, middleY - halfBody, candleWidth, halfBody * 2);
        };
        context.save();
        paint(candle.isUp ? '#9790ae' : '#625c78', seen * (isMarked ? 1 - marked * .999 : mix(1, .82, marked)));
        if (isMarked && marked > 0) paint(candle.isUp ? '#c4b4fa' : COLORS.accent, seen * marked);
        context.restore();
      });
    }

    // What arrived, and when.
    const labelSize = isPhone ? 14 : 15;
    const labelY = band.top + (isPhone ? 50 : 56);
    [{ at: filing, words: 'Filing published', side: -1 }, { at: report, words: 'News report', side: 1 }].forEach(({ at, words, side }) => {
      const candle = candles[at];
      const shown = isPricing ? smoothStep(candle.x, candle.x + gap * 2, penX) : 0;
      if (shown <= 0) return;
      const x = Math.round(candle.x) + .5;
      const labelWidth = sketch.widthOf(words, labelSize);
      const labelLeft = isTight ? x + (side > 0 ? -6 : 6 - labelWidth) : x - labelWidth / 2;
      const top = labelY + 10;
      sketch.line([[x, top], [x, mix(top, yOf(candle.high) - 7, shown)]], {
        color: COLORS.soft, width: 1, opacity: .9 * (sketch.offsetX ? sketch.edgeFade(labelLeft, labelLeft + labelWidth) : 1),
      });
      sketch.text(words, isTight ? x - 6 * side : x, labelY, {
        size: labelSize, opacity: shown, align: isTight ? (side > 0 ? 'left' : 'right') : 'center',
      });
    });
    if (marked > 0) {
      const from = candles[filing].x;
      const to = candles[report].x;
      const middle = (from + to) / 2;
      const half = (to - from) / 2 * marked;
      const y = band.top + (isPhone ? 20 : 22);
      sketch.line([[middle - half, y + 7], [middle - half, y], [middle + half, y], [middle + half, y + 7]], { color: COLORS.accent, width: 1.5 });
      sketch.text('Something changed', middle, y - 9, { size: labelSize, opacity: marked, align: 'center', weight: 500 });
    }

    // The line
    const price = [];
    for (let x = left; x < right; x += 3) price.push([x, priceY(x)]);
    price.push([right, closeY(last)]);
    let tip = null;
    if (!still) {
      const fromViolet = context.createLinearGradient(0, 0, 0, 160);
      fromViolet.addColorStop(0, '#6c4fd6');
      fromViolet.addColorStop(1, COLORS.text);
      tip = sketch.trace(drop, dropped, { color: fromViolet, from: drained, width: mix(LINE_WIDTH, 1.6, drained) });
    }
    if (isPricing) {
      tip = sketch.trace(price, shareLeftOf(price, penX), { width: 1.6 }) || tip;
      if (leaving > 0) tip = sketch.trace(curveBetween(right, closeY(last), width, levels.map), leaving);
    }
    return progress > 0 ? tip : null;
  };

  /* Step 2 turns a box of points until it lines up into a flat map. */
  const lineUpShare = (progress, still) => (still ? 1 : smoothStep(.14, .7, progress));
  /** Where a place in the box is on the picture, part way through the turn.
      @param {Layout} layout @param {number} linedUp 0 to 1 @param {number} turn in degrees
      @returns {(x: number, y: number, z: number) => number[]} gives x, y and depth */
  const makeView = (layout, linedUp, turn) => {
    const { halfWidth, centerX } = layout.companies;
    const middleY = layout.band.top + layout.height / 2;
    const yaw = (64 * (1 - linedUp) + turn * linedUp) * Math.PI / 180;
    const pitch = 10 * (1 - linedUp) * Math.PI / 180;
    const [cosYaw, sinYaw, cosPitch, sinPitch] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
    return (x, y, z) => {
      const nearness = 1 + z * .24;   // undoes the perspective below, so the finished map is not distorted
      const flatX = x * nearness;
      const flatY = y * nearness;
      const turnedX = flatX * cosYaw + z * sinYaw;
      const turnedZ = z * cosYaw - flatX * sinYaw;
      const tiltedY = flatY * cosPitch + turnedZ * sinPitch;
      const tiltedZ = turnedZ * cosPitch - flatY * sinPitch;
      const distance = 1 + tiltedZ * .24;
      return [centerX + turnedX / distance * halfWidth, middleY + tiltedY / distance * halfWidth, tiltedZ];
    };
  };

  /** 2. Map the connections. @param {Sketch} sketch @param {Layout} layout @param {Moment} moment */
  const mapTheConnections = (sketch, layout, { progress, arriving, leaving, still, turn, rideX }) => {
    const { context } = sketch;
    const { width, band, height, isPhone, isTall, margin, levels } = layout;
    const { companies, points, radius, largeRadius, halfHeight } = layout.companies;
    const linedUp = lineUpShare(progress, still);
    const view = makeView(layout, linedUp, still ? 0 : turn);
    const shown = still ? 1 : clamp(arriving * .5 + progress * 4);
    if (shown <= 0) return null;

    // The space the companies sit in: a box while it turns, one flat sheet when it lines up.
    const boxShown = (1 - linedUp) * shown;
    if (boxShown > .01) {
      const color = context.createLinearGradient(0, band.top - 26, 0, band.top + 30);
      color.addColorStop(0, 'rgba(169,166,180,0)');
      color.addColorStop(1, COLORS.soft);
      const corners = [-.55, .55].flatMap((z) => [[-.98, -.66], [.98, -.66], [.98, .66], [-.98, .66]].map(([x, y]) => view(x, y * halfHeight, z)));
      for (let i = 0; i < 4; i += 1) {
        for (const [from, to] of [[i, (i + 1) % 4], [i + 4, (i + 1) % 4 + 4], [i, i + 4]]) {
          sketch.line([corners[from], corners[to]], { color, width: 1, opacity: .34 * boxShown });
        }
      }
    }

    // Scattered points. Each company's own points gather as the angle comes right.
    const groups = { stray: [], behind: [], inFront: [], main: [] };   // x, y and size of each point, one after another
    const looseness = Math.pow(1 - linedUp, 1.6) * .16;
    for (const point of points) {
      const [x, y, depth] = view(point.x + point.looseX * looseness, point.y + point.looseY * looseness, point.z);
      if (x < -4 || x > width + 4 || y < band.top - 18 || y > band.bottom + 8) continue;
      const group = point.kind === 'company' ? (depth < 0 && linedUp < .9 ? 'inFront' : 'behind') : point.kind;
      groups[group].push(x, y, point.size);
    }
    const spray = (group, opacity, color) => {
      const numbers = groups[group];
      context.save();
      context.globalAlpha = opacity * shown;
      context.fillStyle = color;
      for (let i = 0; i < numbers.length; i += 3) {
        const size = numbers[i + 2];
        context.fillRect(numbers[i] - size / 2, numbers[i + 1] - size / 2, size, size);
      }
      context.restore();
    };
    spray('stray', .34, COLORS.soft);

    // The line, through the companies in order
    const chain = companies.map((company) => view(...company).slice(0, 2));
    const linked = still ? 1 : clamp(progress / .42);
    const [exitX, exitY] = chain.at(-1);
    let tip = sketch.trace([[0, levels.map], chain[0]], arriving);
    if (arriving >= 1) {
      tip = sketch.trace(chain, linked) || tip;
      const exit = curveBetween(exitX, exitY, width, levels.write);
      if (rideX !== null) tip = sketch.trace(exit, shareLeftOf(exit, Math.min(width, rideX)));
      else if (leaving > 0) tip = sketch.trace(exit, leaving);
    }

    const solid = smoothStep(.72, 1, linedUp);
    if (solid > 0) {
      chain.forEach(([x, y], i) => {
        const isMain = i === TRANSFORMER_MAKER;
        context.save();
        context.globalAlpha = solid;
        sketch.dot(x, y, isMain ? largeRadius + 1 : radius + .5, isMain ? COLORS.accent : '#4a4263');
        context.restore();
      });
    }
    spray('behind', mix(.6, 1, linedUp), linedUp < .9 ? '#b7a9e6' : '#d8cffa');
    spray('inFront', mix(.85, 1, linedUp), '#d8cffa');
    spray('main', 1, linedUp > .9 ? COLORS.paleViolet : '#a98ff5');

    // Names travel with the companies. Two are readable during the turn; the rest join as it lines up.
    const beside = radius + 9;
    const besideMain = largeRadius + 11;
    const names = isTall
      ? [
        { name: 'Data center operator', x: beside - 2, y: -9, align: 'left' },
        { name: 'Utility', x: beside, y: 5, align: 'left' },
        { name: 'Grid builder', x: -beside, y: 5, align: 'right' },
        { name: 'Transformer maker', x: -10, y: -besideMain + 1, align: 'left' },
        { name: 'Steel supplier', x: isPhone ? -margin * 2 + 4 : 0, y: beside + 13, align: isPhone ? 'left' : 'center' },
        { name: 'Mine', x: 0, y: beside + 13, align: 'center' },
      ]
      : [
        { name: 'Data center operator', x: 0, y: -beside - 2, align: 'center' },
        { name: 'Utility', x: beside, y: 2, align: 'left' },
        { name: 'Grid builder', x: -beside, y: 5, align: 'right' },
        { name: 'Transformer maker', x: besideMain, y: 6, align: 'left' },
        { name: 'Steel supplier', x: -beside, y: 5, align: 'right' },
        { name: 'Mine', x: 0, y: beside + 13, align: 'center' },
      ];
    const allReadable = smoothStep(.72, .96, linedUp);
    const chainLength = pathLength(chain);
    let along = 0;   // how far down the line this company is
    names.forEach(({ name, x: moveX, y: moveY, align }, i) => {
      if (i) along += Math.hypot(chain[i][0] - chain[i - 1][0], chain[i][1] - chain[i - 1][1]);
      const isMain = i === TRANSFORMER_MAKER;
      const reached = clamp((linked * (chainLength + 60) - along) / 60 + (i ? 0 : 1));
      const readable = isMain || i === 0 ? Math.max(.85 * smoothStep(.3, .5, linedUp), allReadable) : allReadable;
      const stays = isMain && isTall && !still ? 1 - smoothStep(0, .4, leaving) : 1;   // the thesis page takes this name over
      const opacity = reached * readable * stays;
      if (opacity <= .01) return;
      const size = (isPhone ? 14 : 16) + (isMain && !isPhone ? 2 : 0);
      const weight = isMain ? 500 : 400;
      const nameWidth = sketch.widthOf(name, size, BODY_FONT, weight);
      const x = chain[i][0] + moveX;
      const left = { left: x, right: x - nameWidth, center: x - nameWidth / 2 }[align];
      const nudge = Math.max(0, 12 - left) - Math.max(0, left + nameWidth - (width - 12));   // back inside the picture
      sketch.text(name, x + nudge, chain[i][1] + moveY, { size, opacity, align, weight, outlined: true });
    });

    // The evidence, each piece on its own link
    const isBrief = isPhone || width < 960;
    const evidence = [
      { words: isBrief ? 'New contract, March' : 'Signed a power contract, March', wide: [16, -5, 'left'], tall: [-5, 21, 'right'] },
      { words: isBrief ? 'Raised spending, April' : 'Raised its spending plan, April', wide: [16, 6, 'left'], tall: [14, 17, 'left'] },
      { words: isBrief ? 'Placed an order, April' : 'Placed a large order, April', wide: [10, 25, 'left'], tall: [-12, 20, 'right'] },
      { words: isBrief ? 'Delays grew, May' : 'Extended delivery times, May', wide: [16, 5, 'left'], tall: [13, 17, 'left'] },
      { words: isBrief ? 'Backlog grew, May' : 'Order backlog grew, May', wide: [8, -10, 'left'], tall: [6, -11, 'left'] },
    ];
    evidence.forEach(({ words, wide, tall }, i) => {
      const found = still ? 1 : smoothStep(.68 + i * .05, .78 + i * .05, progress);
      if (found <= 0) return;
      const x = (chain[i][0] + chain[i + 1][0]) / 2;
      const y = (chain[i][1] + chain[i + 1][1]) / 2;
      const half = 4.5 * found;
      context.save();
      context.fillStyle = COLORS.background;
      context.strokeStyle = COLORS.text;
      context.lineWidth = 1.5;
      context.beginPath();
      context.rect(x - half, y - half, half * 2, half * 2);
      context.fill();
      context.stroke();
      context.restore();
      const hasRoom = !isTall || height >= 300 || i % 2 === 0;
      const [moveX, moveY, align] = isTall ? tall : wide;
      if (hasRoom) sketch.text(words, x + moveX, y + moveY, { size: isPhone ? 13 : 14, color: COLORS.soft, opacity: found, align, outlined: true });
    });
    return arriving > 0 ? tip : null;
  };

  /** A pen slows into each corner and out of it again.
      @param {number[]} corners distances along the path @param {number} share @returns {number} a distance along the path */
  const paceBetween = (corners, share) => {
    const steady = mix(corners[0], corners.at(-1), share);
    let i = 0;
    while (i < corners.length - 2 && steady > corners[i + 1]) i += 1;
    const local = clamp((steady - corners[i]) / (corners[i + 1] - corners[i]));
    return mix(corners[i], corners[i + 1], .4 * local + .6 * local * local * (3 - 2 * local));
  };

  /** 3. Write the thesis. As it slides in, the tip of the line keeps pace with the slide: on screen it only
      drifts from the last company to the right edge of the page, while everything passes under it. The claims
      are written once the page has settled. @param {Sketch} sketch @param {Layout} layout @param {Moment} moment */
  const writeTheThesis = (sketch, layout, { progress, arriving, leaving, still, rideX }) => {
    const { context } = sketch;
    const { width, levels, isPhone, isTall } = layout;
    const { left, right, padding, fontSize, titleRule, bottom, rowHeight, top, fold } = layout.page;
    const pageWidth = right - left;
    const isRiding = rideX !== null;
    const tipOnPage = isRiding ? rideX - width : 0;   // in pixels from the left of this step
    const arrived = isRiding ? clamp(tipOnPage / left) : arriving;

    // One pen: the title rule, then each claim. At the end of a row it lifts, and comes down again at the left edge.
    const path = [[left, titleRule], [right, titleRule, .8]];
    const rowStarts = [0];   // distances along the path; row 0 is the title rule
    const rowEnds = [pathLength(path)];
    for (let row = 1; row <= CLAIMS.length; row += 1) {
      const y = titleRule + row * rowHeight;
      path.push([left, y - rowHeight, 1e-4], [left, y, .6]);
      rowStarts.push(pathLength(path));
      path.push([right, y, 1]);
      rowEnds.push(pathLength(path));
    }
    const total = pathLength(path);
    const corners = [rowEnds[0]];
    for (let row = 1; row <= CLAIMS.length; row += 1) corners.push(rowStarts[row], rowEnds[row]);
    const titleWritten = isRiding ? rowEnds[0] * clamp((tipOnPage - left) / pageWidth) : rowEnds[0];
    const claimsWritten = paceBetween(corners, clamp((progress - .05) / .95)) - rowEnds[0];
    const written = still ? 1 : (titleWritten + claimsWritten) / total;
    const rowShare = (row) => clamp((written * total - rowStarts[row]) / (rowEnds[row] - rowStarts[row]));
    const penX = (row) => mix(left, right, rowShare(row));
    /** The dot shrinks away where the pen lifts. */
    const tipSize = () => {
      if (still || isRiding || progress <= 0) return 1;
      if (progress < .05) return 1 - progress / .05;
      const nearest = Math.min(...rowEnds.slice(0, -1).map((end) => Math.abs(written * total - end)));
      return clamp(nearest / (.1 * pageWidth));
    };
    /** While the page slides away, its words hold back inside it as long as they fit, so it does not empty before it has gone. */
    const textLeft = (wordsWidth) => (sketch.offsetX < 0
      ? Math.max(left + padding, Math.min(clamp(width * .06, 28, 86) - sketch.offsetX, right - padding - wordsWidth))
      : left + padding);

    const pageShown = arrived >= 1 ? rowShare(0) : 0;
    if (pageShown > 0) {
      context.save();
      context.beginPath();
      context.rect(left, top - 2, pageWidth * pageShown + 1, bottom - top + 4);
      context.clip();
      context.beginPath();
      context.moveTo(left, top);
      context.lineTo(right - fold, top);
      context.lineTo(right, top + fold);
      context.lineTo(right, bottom);
      context.lineTo(left, bottom);
      context.closePath();
      context.fillStyle = '#15131b';
      context.fill();
      context.strokeStyle = COLORS.ground;
      context.lineWidth = 1;
      context.stroke();
      context.beginPath();   // the folded corner
      context.moveTo(right - fold, top);
      context.lineTo(right - fold, top + fold);
      context.lineTo(right, top + fold);
      context.stroke();
      context.restore();
      const title = 'Transformer maker';
      const size = isPhone ? 15 : 18;
      const titleY = titleRule - Math.max(9, (titleRule - top - size * .7) / 2);
      sketch.textBehindPen(title, textLeft(sketch.widthOf(title, size, BODY_FONT, 500)), titleY, penX(0), pageShown >= 1, { size, weight: 500 });
    }

    let tip = sketch.trace([[0, titleRule], [left, titleRule]], arrived);
    if (arrived >= 1) {
      CLAIMS.forEach(({ claim, source }, i) => {
        const row = i + 1;
        const share = rowShare(row);
        if (share <= 0) return;
        const y = titleRule + row * rowHeight;
        const claimY = isTall ? y - Math.max(20, Math.min(isPhone ? 29 : 36, rowHeight * .38)) : y - Math.max(12, rowHeight * .17);
        const claimX = textLeft(sketch.widthOf(claim, fontSize, HEADING_FONT));
        sketch.textBehindPen(claim, claimX, claimY, penX(row), share >= 1, { size: fontSize, family: HEADING_FONT });
        const sourced = smoothStep(.8, 1, share);
        if (isTall) {
          const size = rowHeight < 60 ? 12 : isPhone ? 13 : 15;
          sketch.text(source, claimX, y - Math.max(6, Math.min(isPhone ? 9 : 11, rowHeight * .12)), { size, color: COLORS.paleViolet, opacity: sourced });
        } else {
          const isLast = row === CLAIMS.length;
          sketch.line([[right, y], [right + (isLast ? 0 : 18), y]], { color: COLORS.soft, width: 1, opacity: sourced });
          sketch.dot(right, y, 3 * sourced, COLORS.text);
          sketch.text(source, right + 28, y + (isLast ? -12 : 5), { size: 16, color: COLORS.soft, opacity: sourced });
        }
      });
      tip = sketch.trace(path, written) || tip;
      if (tip) tip[2] = tipSize();
      if (leaving > 0) tip = sketch.trace([[right, bottom], [width, bottom]], leaving);
    }
    return arrived > 0 ? tip : null;
  };

  /** 4. Challenge it. Four questions press on the beam, and one support bends.
      @param {Sketch} sketch @param {Layout} layout @param {Moment} moment */
  const challengeIt = (sketch, layout, { progress, arriving, leaving, still, declinedGone, blockTravel }) => {
    const { context } = sketch;
    const { width, band, height, isPhone, isTall, margin, levels, labelSize: questionLabelSize } = layout;
    const { rowHeight, namesBelow, beamY, floor, depth, supports, left, right, box, approved } = layout.beam;
    const labelSize = isPhone ? 13 : 15;

    // How far each question has pushed the beam down, in pixels
    const deepest = Math.min(depth * .58, 150);
    const settled = deepest * .74;
    const dips = QUESTIONS.map(({ asked }, i) => {
      if (i !== WEAKEST) return Math.min(20, depth * .12) * smoothStep(asked + .03, asked + .06, progress) * (1 - smoothStep(asked + .07, asked + .13, progress));
      return progress < .46 ? deepest * smoothStep(asked + .03, .46, progress) : mix(deepest, settled, smoothStep(.46, .56, progress));
    });
    const spacing = supports[1] - supports[0];
    const beamAt = (x) => {
      const sag = dips.reduce((total, dip, i) => {
        const away = Math.abs(x - supports[i]) / (spacing * (i === WEAKEST ? 1.4 : 1.05));
        return total + (away < 1 ? dip * (.5 + .5 * Math.cos(Math.PI * away)) : 0);
      }, 0);
      return beamY + sag * smoothStep(left, left + 40, x) * (1 - smoothStep(right - 40, right, x));
    };
    const beamDrawnTo = arriving >= 1 ? mix(left, right, clamp(progress / .12)) : 0;

    // Ground and supports
    if (arriving > 0) {
      sketch.line([[left, floor], [mix(left, right, clamp(progress * 8)), floor]], { color: COLORS.ground, width: 1 });
      supports.forEach((x, i) => {
        const grown = still ? 1 : clamp((beamDrawnTo - x + 40) / 60);
        if (grown <= 0) return;
        const isWeakest = i === WEAKEST;
        const top = beamAt(x);
        const strain = isWeakest ? clamp(dips[WEAKEST] / settled) : 0;
        const bow = strain * Math.min(34, depth * .17);
        const post = [[x, mix(floor, top, grown)], [x, floor]];
        if (bow > 0) post.splice(1, 0, [x + bow * grown, top + (floor - top) * .52]);
        sketch.line(post, { color: strain > .1 ? COLORS.accent : COLORS.soft, width: strain > .1 ? 2.5 : 2, opacity: .95 });
        const { support } = QUESTIONS[i];
        if (namesBelow) sketch.text(support, x, floor + 16, { size: labelSize, color: strain > .5 ? COLORS.text : COLORS.soft, opacity: grown, align: 'center' });
        else sketch.text(support, x + (isWeakest ? -11 : 11), floor - 11, { size: 16, opacity: grown, align: isWeakest ? 'right' : 'left' });
      });
      if (!isTall) {
        sketch.text('Weakest point', supports[WEAKEST] - 12, beamY + settled + (depth - settled) * .45 + 5, {
          size: width < 1000 ? 15 : 16, color: COLORS.paleViolet, opacity: smoothStep(.48, .56, progress), align: 'right', weight: 500,
        });
      }
    }

    // The four questions. Each one presses on the beam where it applies.
    const questionSize = isTall ? questionLabelSize : (width < 1000 ? 15 : 17);
    const answerX = margin + Math.max(...QUESTIONS.map(({ question }) => sketch.widthOf(question, questionLabelSize))) + 18;
    QUESTIONS.forEach(({ question, asked }, i) => {
      const shown = still ? 1 : smoothStep(asked - .02, asked + .06, progress);
      if (shown <= 0) return;
      const isWeakest = i === WEAKEST;
      const answered = still ? 1 : smoothStep(asked + .09, asked + .14, progress);
      const x = supports[i];
      const half = sketch.widthOf(question, width < 1000 ? 15 : 17) / 2;
      const textY = isTall ? band.top + 12 + rowHeight * i : band.top + height * (i % 2 ? .155 : .045);
      const arrowFrom = isTall ? beamY - height * .095 : textY + (isWeakest ? 12 : 34);
      const arrowTo = mix(arrowFrom, beamAt(x) - 7, shown);
      if (arrowTo > arrowFrom) {
        const opacity = isTall || !sketch.offsetX ? shown : shown * sketch.edgeFade(x - half, x + half);
        sketch.line([[x, arrowFrom], [x, arrowTo]], { color: COLORS.soft, width: 1.25, opacity });
        sketch.line([[x - 5, arrowTo - 7], [x, arrowTo], [x + 5, arrowTo - 7]], { color: COLORS.soft, width: 1.5, opacity });
      }
      sketch.groupLeft = isTall ? margin : x - half;
      if (isTall) {
        sketch.text(question, margin, textY, { size: questionSize, opacity: shown });
        if (isWeakest) sketch.text('Weakest point', answerX, textY, { size: questionSize, color: COLORS.paleViolet, opacity: still ? 1 : smoothStep(.48, .56, progress), weight: 500 });
        else sketch.text('Holds', answerX, textY, { size: questionSize, color: COLORS.soft, opacity: answered });
      } else {
        sketch.text(question, x, textY, { size: questionSize, opacity: shown, align: 'center' });
        if (!isWeakest) sketch.text('Holds', x, textY + 22, { size: 15, color: COLORS.soft, opacity: answered, align: 'center' });
      }
      sketch.groupLeft = null;
    });

    // How much the idea deserves. The declined part goes before the approved block sets off, so the block leaves on its own.
    const boxShown = still ? 1 : smoothStep(.54, .6, progress);
    if (boxShown > 0) {
      const filled = still ? 1 : smoothStep(.58, .7, progress);
      const decided = still ? 1 : smoothStep(.66, .74, progress);
      const isBlockHere = still || blockTravel === null;
      const middle = box.left + box.width / 2;
      const approvedTop = floor - approved.height;
      const outline = boxShown * (1 - declinedGone);
      context.save();
      context.globalAlpha = outline;
      context.strokeStyle = COLORS.soft;
      context.lineWidth = 1.25;
      context.setLineDash([4, 4]);
      context.strokeRect(box.left + .5, beamY + .5, box.width, depth);
      context.restore();
      if (filled > 0 && isBlockHere) sketch.box(approved.left, floor - approved.height * filled, approved.width, approved.height * filled, COLORS.order);
      sketch.text('Size requested', middle, beamY - 12, { size: labelSize, color: COLORS.soft, opacity: outline, align: 'center' });
      sketch.text('Declined', middle, (beamY + approvedTop) / 2 + 5, { size: labelSize, color: COLORS.soft, opacity: decided * (1 - declinedGone), align: 'center' });
      if (isBlockHere) sketch.text('Approved', middle, (approvedTop + floor) / 2 + 5, { size: labelSize, color: COLORS.onOrder, opacity: decided, align: 'center', weight: 500 });
    }

    // The line is the beam
    if (arriving <= 0) return null;
    const path = curveBetween(0, levels.challenge, left, beamY);
    for (let x = left + 4; x < right; x += 4) path.push([x, beamAt(x)]);
    path.push([right, beamY], [box.left + box.width, beamY]);
    const penX = arriving < 1 ? left * arriving : mix(beamDrawnTo, box.left + box.width, still ? 1 : smoothStep(.48, .6, progress));
    const tip = sketch.trace(path, shareLeftOf(path, penX));
    return leaving > 0 ? sketch.trace([[box.left + box.width, beamY], [width, levels.execute]], leaving) : tip;
  };

  /** 5. Execute. The order is dealt out along one trading day. Then the pen is the time, and each part goes
      out when it is reached. @param {Sketch} sketch @param {Layout} layout @param {Moment} moment */
  const execute = (sketch, layout, { progress, arriving, leaving, still, blockTravel }) => {
    const { context } = sketch;
    const { width, band, height, scale, isPhone, isTall, margin, levels } = layout;
    const count = isPhone ? 9 : 11;   // parts of the order
    const middle = Math.floor(count / 2);
    const size = isPhone ? 13 : 15;
    const priceY = levels.execute;
    const floor = band.top + height * .97 - 20;
    const dayStart = (isTall ? .07 : .25) * width;
    const dayEnd = (isTall ? .93 : .94) * width;
    const cell = (dayEnd - dayStart) / count;
    const barWidth = cell * .66;
    const lineStart = .04 * width;
    const lineEnd = .965 * width;
    const barX = (i) => dayStart + cell * (i + .5);
    const fromMiddle = (i) => Math.abs(2 * i / (count - 1) - 1);   // 0 at midday, 1 at the open and the close
    // Other people trade most at the open and the close, and each part is sized to hide among them.
    const othersHeight = (i) => (floor - priceY) * .86 * (.34 + .66 * Math.pow(fromMiddle(i), 1.7)) * (i % 3 === 1 ? .91 : 1);
    const partHeight = (i) => othersHeight(i) * .27;
    const partsArea = Array.from({ length: count }, (_, i) => partHeight(i) * barWidth).reduce((total, area) => total + area, 0);

    // The approved block: on its way from step 4, or standing on the floor. It keeps its area.
    const landedWidth = Math.min(isTall ? .34 * width : 170, .34 * width);
    const isFlying = !still && blockTravel !== null;
    const landed = isFlying ? smoothStep(0, 1, blockTravel) : 1;
    const { approved } = layout.beam;
    const blockWidth = mix(approved.width, landedWidth, landed);
    const blockHeight = mix(approved.height, partsArea / landedWidth, landed);
    const blockLeft = mix(approved.left - width, isTall ? width / 2 - landedWidth / 2 : margin, landed);
    const blockBottom = mix(approved.bottom, floor, landed) - Math.sin(landed * Math.PI) * 18 * scale;
    const sliceWidth = blockWidth / count;

    const wait = isTall ? .15 : .05;
    const penX = arriving < 1 ? lineStart * arriving : mix(lineStart, lineEnd, still ? 1 : clamp((progress - wait) / (.86 - wait)));
    const sentAt = (i) => barX(i) - barWidth * .2;   // where the pen is when a part goes out

    if (arriving > 0 || isFlying) {
      sketch.line([[isTall ? dayStart : margin, floor + .5], [dayEnd, floor + .5]], { color: COLORS.ground, width: 1, opacity: arriving });
      for (let i = 0; i < count; i += 1) {
        const grown = still ? 1 : smoothStep(sentAt(i) - cell * 1.8, sentAt(i) - cell * .5, penX) * smoothStep(.12, .2, progress);
        const barHeight = othersHeight(i) * grown;
        if (barHeight > 0) sketch.box(barX(i) - barWidth / 2, floor - barHeight, barWidth, barHeight, '#34303f');
      }
      // Dealt in order, outermost first, so no part ever crosses another. Pale until its time comes.
      const cut = still ? 1 : smoothStep(0, .05, progress);
      for (let i = 0; i < count; i += 1) {
        const delay = (isTall ? 1 - fromMiddle(i) : 1 - i / (count - 1)) * .05;
        const dealt = still ? 1 : smoothStep(.03 + delay, .15 + delay, progress);
        const sent = still ? 1 : smoothStep(sentAt(i) - cell * .45, sentAt(i) + cell * .15, penX);
        const partWidth = mix(sliceWidth - 1.6 * cut + (cut ? 0 : .6), barWidth, dealt);
        const partTall = mix(blockHeight, partHeight(i), dealt);
        sketch.box(mix(blockLeft + i * sliceWidth, barX(i) - barWidth / 2, dealt), mix(blockBottom, floor, dealt) - partTall, partWidth, partTall, COLORS.order, 1 - .58 * dealt * (1 - sent));
      }
      // Its name goes with it: "Approved" picks up the word "order" on the way.
      const nameShown = still || !(isFlying || arriving >= 1) ? 0 : 1 - smoothStep(0, .05, progress);
      if (nameShown > 0) {
        const style = { size, color: COLORS.onOrder, weight: 500 };
        const approvedWidth = sketch.widthOf('Approved', size, BODY_FONT, 500);
        const orderWidth = sketch.widthOf(' order', size, BODY_FONT, 500);
        const joined = smoothStep(.35, .8, landed);
        const x = blockLeft + blockWidth / 2 - (approvedWidth + orderWidth * joined) / 2;
        const y = blockBottom - blockHeight / 2 + 5;
        sketch.text('Approved', x, y, { ...style, opacity: nameShown });
        sketch.text(' order', x + approvedWidth, y, { ...style, opacity: nameShown * joined });
      }
      const closeShown = still ? 1 : smoothStep(.5, .66, progress);
      const partsShown = still ? 1 : smoothStep(.2, .3, progress);
      const others = 'Everyone else’s trades';
      const soft = { size, color: COLORS.soft };
      const violet = { size, color: COLORS.paleViolet, weight: 500 };
      if (isTall) {
        const underWords = Math.max(0, middle - Math.ceil(sketch.widthOf(others, size) / 2 / cell - .2));   // the tallest bar the words pass over
        sketch.text(others, width / 2, floor - othersHeight(underWords) - 9, { ...soft, opacity: still ? 1 : smoothStep(.7, .82, progress), align: 'center' });
        sketch.text('The order, in parts', width / 2, floor + 17, { ...violet, opacity: partsShown, align: 'center' });
        if (width > 340) {
          sketch.text(isPhone ? 'Open' : 'Market opens', dayStart, floor + 17, { ...soft, opacity: arriving });
          sketch.text(isPhone ? 'Close' : 'Market closes', dayEnd, floor + 17, { ...soft, opacity: closeShown, align: 'right' });
        }
      } else {
        sketch.text(others, dayStart - 4, floor - othersHeight(0) + 14, { ...soft, opacity: still ? 1 : smoothStep(.3, .42, progress), align: 'right' });
        sketch.text('The order, in parts', dayStart - 4, floor - partHeight(0) / 2 + 5, { ...violet, opacity: partsShown, align: 'right' });
        sketch.text('Market opens', dayStart + cell * .17, floor + 19, { ...soft, opacity: arriving });
        sketch.text('Market closes', dayEnd - cell * .17, floor + 19, { ...soft, opacity: closeShown, align: 'right' });
      }
      sketch.text('Price', margin, priceY - 13, { size, opacity: arriving, weight: 500, outlined: true });
    }

    // What a single order would have done: one push that falls back to the same level.
    const PEAK = .2;
    const pushHeight = (priceY - band.top) * (isTall ? .86 : .9);
    const pushStart = barX(isTall ? 1 : 0) - cell * .4;
    const pushEnd = barX(count - 3);
    const pushed = clamp((penX - pushStart) / (pushEnd - pushStart));
    if (pushed > 0) {
      const push = [];
      for (let i = 0; i <= 80 && i / 80 <= pushed; i += 1) {
        const share = i / 80;
        const rise = share < PEAK ? smoothStep(0, PEAK, share) : Math.pow(1 - (share - PEAK) / (1 - PEAK), 2.2);
        push.push([mix(pushStart, pushEnd, share), priceY - pushHeight * rise]);
      }
      if (push.length > 1) sketch.line(push, { color: COLORS.soft, width: 1.5, opacity: .9, dash: [5, 5] });
      sketch.text(isPhone ? 'If sent all at once' : 'If sent as one order', mix(pushStart, pushEnd, PEAK) + (isPhone ? 18 : 26), priceY - pushHeight + 6, {
        size, color: COLORS.soft, opacity: still ? 1 : smoothStep(.3, .42, pushed),
      });
    }
    sketch.text('Sent in parts', dayEnd, priceY - (isPhone ? 17 : 20), {
      size, opacity: still ? 1 : smoothStep(.72, .86, progress), align: 'right', weight: 500, outlined: true,
    });

    // The line is the price. Each part leaves a small ripple.
    if (arriving <= 0) return null;
    const ripple = (x) => {
      let rise = 0;
      for (let i = 0; i < count; i += 1) {
        const age = (penX - sentAt(i)) / cell;
        const away = (x - barX(i)) / (cell * .2);
        if (age <= 0 || Math.abs(away) >= 2.6) continue;
        rise += smoothStep(0, .35, age) * Math.exp(-away * away) * ((isPhone ? 4.5 : 7) + (isPhone ? 5 : 9) * (1 - smoothStep(.35, 1.25, age)));
      }
      return rise;
    };
    const path = [[0, priceY]];
    for (let x = 3; x < lineEnd; x += 3) path.push([x, priceY - ripple(x)]);
    path.push([lineEnd, priceY]);
    const tip = sketch.trace(path, shareLeftOf(path, penX));
    return leaving > 0 ? sketch.trace([[lineEnd, priceY], [width, levels.manage]], leaving) : tip;
  };

  /** 6. Manage the position. The reasons for holding it are straight lines: each one is either true or it is
      not. The first is the one that stops. @param {Sketch} sketch @param {Layout} layout @param {Moment} moment */
  const manageThePosition = (sketch, layout, { progress, arriving, seconds, still }) => {
    const { width, band, height, isPhone, isTall, margin, labelSize: size } = layout;
    const reasons = ['Few plants can make them', 'Demand is rising', 'Orders are growing', 'Prices have barely reacted'];
    const radius = isPhone ? 14 : 20;
    const reasonsLeft = isTall ? margin : Math.max(.225 * width, margin + sketch.widthOf('Prices have barely reacted', 17) + 26);
    const end = isTall ? width - margin - 14 : Math.min(.8 * width, width - margin - 160);

    // The position moves up and down, through these heights, on a smooth curve.
    const heights = isTall
      ? [.42, .13, .31, .1, .27, .18]
      : [.42, .42, .25, .31, .1, .17, .12, .3, .25, .38, .23, .29, .12, .23, .19];
    const curveLeft = isTall ? 0 : margin + sketch.widthOf('The position', 15, BODY_FONT, 500) - 24;
    const positionY = (x) => {
      const place = clamp((x - curveLeft) / (end - curveLeft)) * (heights.length - 1);
      const i = Math.min(heights.length - 2, Math.floor(place));
      const t = place - i;
      const [a, b, c, d] = [i - 1, i, i + 1, i + 2].map((j) => heights[clamp(j, 0, heights.length - 1)]);
      return band.top + height * .5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
    };
    const lineStart = .04 * width;
    const penX = arriving < 1 ? lineStart * arriving : mix(lineStart, end, still ? 1 : clamp(progress / .78));
    const judged = still ? 1 : smoothStep(.78, .86, progress);
    const reviewed = still ? 1 : smoothStep(.86, .96, progress);

    if (arriving > 0) {
      const checks = isTall ? 6 : 9;
      const spacing = (end - reasonsLeft) / checks;
      const aboveLine = Math.min(9, height * .03);
      reasons.forEach((reason, row) => {
        const y = band.top + height * (.55 + row * (isTall ? .14 : .135));
        const isBroken = row === 0;
        const breaksAt = end - spacing;
        const reasonY = isTall ? y - aboveLine : y + 6;
        sketch.text(reason, margin, reasonY, { size, opacity: isBroken ? arriving * (1 - judged * .999) : arriving });
        if (isBroken && judged > 0) sketch.text(reason, margin, reasonY, { size, color: COLORS.paleViolet, opacity: judged });
        if (penX > reasonsLeft) {
          const drawnTo = Math.min(penX, end);
          sketch.line([[reasonsLeft, y], [isBroken ? Math.min(drawnTo, breaksAt) : drawnTo, y]], { color: COLORS.soft, width: 1.5, opacity: .9 });
          if (isBroken && drawnTo > breaksAt) sketch.line([[breaksAt, y], [drawnTo - (penX >= end ? 6 : 0), y]], { color: COLORS.accent, width: 2.5 });
          for (let i = 1; i <= checks; i += 1) {
            const x = reasonsLeft + i * spacing;
            const grown = clamp((penX - x + 1) / 14 + (still ? 1 : 0));
            if (grown <= 0 || (isBroken && i === checks)) continue;
            sketch.line([[x, y - (isTall ? 0 : 6) * grown], [x, y + 6 * grown]], { color: COLORS.text, width: 1.5, opacity: .95 });
          }
        }
        if (isBroken && judged > 0) {
          sketch.ring(end, y, 5.5, COLORS.accent, judged);
          sketch.line([[end, y - 6], [end, mix(y - 6, positionY(end) + radius, reviewed)]], { color: COLORS.accent, width: 1.5 });
        }
        sketch.text(isBroken ? 'No longer true' : 'Still true', isTall ? end - (isBroken ? 14 : 0) : end + 20, reasonY, {
          size, color: isBroken ? COLORS.paleViolet : COLORS.soft, opacity: judged, align: isTall ? 'right' : 'left', weight: isBroken ? 500 : 400,
        });
      });
      sketch.text('The position', margin, isTall ? band.top + height * .055 : positionY(margin) - 18, {
        size: isPhone ? 14 : 15, opacity: arriving * (isTall && !still ? smoothStep(.1, .25, progress) : 1), weight: 500, outlined: true,
      });
    }

    if (arriving <= 0) return null;
    const path = [[0, positionY(0)]];
    for (let x = 4; x < end; x += 4) path.push([x, positionY(x)]);
    const endY = positionY(end);
    path.push([end, endY]);
    const tip = sketch.trace(path, shareLeftOf(path, penX));
    if (reviewed > 0) {
      sketch.ring(end, endY, radius * (.6 + .4 * reviewed), COLORS.text, reviewed);
      sketch.dot(end, endY, TIP_RADIUS + (still ? 0 : Math.sin(seconds * 2.4) * reviewed), COLORS.text);
      const label = { size: isPhone ? 14 : 17, opacity: reviewed, weight: 500, outlined: true };
      if (isTall) sketch.text('Position reviewed', end + radius, endY - radius - 11, { ...label, align: 'right' });
      else sketch.text('Position reviewed', end + radius + 14, endY + 6, label);
    }
    return reviewed >= 1 ? null : tip;
  };

  /* ==== 4. The track ====
     The story is counted in steps: 0 is the start of step 1, 1 the start of step 2, and so on.
     The view holds still on a step, then travels to the next one, easing at both ends. A picture
     starts as it slides in and is finished well before the track moves again.

       draw         the function that paints it
       holdUntil    how long the view stays, as a share of the step; then it travels
       drawn        [start, end] of its drawing, in the story
       lineLeaves   [start, end] of the line's way out of it and into the next step */
  const STORY_LENGTH = 5.6;
  const STEPS = [
    { draw: readTheMarket, holdUntil: .6, drawn: [0, .38], lineLeaves: [.56, .8] },   // its first half is drawn as the section comes up
    { draw: mapTheConnections, holdUntil: .5, drawn: [.8, 1.36], lineLeaves: [1.56, 1.8] },
    { draw: writeTheThesis, holdUntil: .6, drawn: [1.95, 2.47], lineLeaves: [2.56, 2.8] },
    { draw: challengeIt, holdUntil: .56, drawn: [2.8, 3.38], lineLeaves: [3.52, 3.93] },
    { draw: execute, holdUntil: .6, drawn: [3.98, 4.5], lineLeaves: [4.56, 4.8] },
    { draw: manageThePosition, holdUntil: 1, drawn: [4.8, 5.36], lineLeaves: null },
  ];
  const LAST = STEPS.length - 1;
  const LINE_DRAINS = [.02, .3];          // the drop from the violet screen runs out at its top end
  const DECLINED_LEAVES = [3.54, 3.66];   // the declined part of the idea fades
  const BLOCK_TRAVELS = [3.62, 3.97];     // the approved block moves from step 4 to step 5
  const BUTTON_LANDS = .48;               // a step button goes to this place in its step, where the picture is finished
  const DRAWN_ON_ARRIVAL = .56;           // of step 1, before the section is pinned

  /* How much scrolling each step gets, compared with the first. The three with the most to read get more. The last
     one ends with the section, a little past its middle, so it gets more too: its picture has to finish before that. */
  const STEP_LENGTHS = [1, 1, 1.8, 2, 1.8, 1.3];
  const stepStarts = STEPS.map((_, step) => STEP_LENGTHS.slice(0, step).reduce((sum, length) => sum + length, 0));
  const scrollLengthAt = (story) => {
    const step = Math.min(LAST, Math.floor(story));
    return stepStarts[step] + (story - step) * STEP_LENGTHS[step];
  };
  const WHOLE_LENGTH = scrollLengthAt(STORY_LENGTH);
  /** From the scroll to the story. @param {number} share 0 to 1, of the pinned scrolling @returns {number} */
  const storyAtShare = (share) => {
    const scrolled = share * WHOLE_LENGTH;
    const step = Math.max(0, stepStarts.findLastIndex((start) => scrolled >= start));
    return step + (scrolled - stepStarts[step]) / STEP_LENGTHS[step];
  };
  /** And back. @param {number} story @returns {number} 0 to 1, of the pinned scrolling */
  const shareAtStory = (story) => scrollLengthAt(story) / WHOLE_LENGTH;

  /* The story has a top speed of its own, because one flick of the finger or the trackpad covers a whole step in less than
     a second. It then goes on for a moment after the page has stopped. */
  const DRAWING_PACES = [.36, .36, .23, .23, .23, .42];   // steps a second, while a step's picture is drawn
  const SLIDING_PACE = .42;        // and between two pictures
  const LAG_ALLOWED = .35;         // in steps; further behind than this, the story speeds up
  const CATCH_UP = .45;            // of that extra distance, each second
  const TURNS_BACK = .5;           // of the page's speed, when the page turns around before the story has caught up
  const LONGEST_STRIDE = 1.4;      // screens in one frame; longer is a jump, such as a step button, and the story goes along
  /* A screen reader moves the page without a wheel, finger, mouse or key, and starts to read at once. Then the picture must
     not trail. A flicked page can roll on for a few seconds, so an earlier touch still counts. */
  const INPUT_COUNTS_MS = 4000;
  let lastInput = -Infinity;
  for (const type of ['wheel', 'touchstart', 'touchmove', 'pointerdown', 'keydown']) {
    window.addEventListener(type, () => { lastInput = performance.now(); }, { passive: true, capture: true });
  }
  let storyNow = null;
  let lastWanted = 0;
  let lastTop = 0;
  /** The story to draw now. @param {number} wanted where the page is in the story @param {number} top the section's, in screens
      @param {Frame} frame @returns {number} */
  const paceStory = (wanted, top, { deltaSeconds, cameBack }) => {
    const moved = wanted - lastWanted;
    const isMovedByReader = moved !== 0 && performance.now() - lastInput > INPUT_COUNTS_MS;
    if (storyNow === null || cameBack || isMovedByReader || Math.abs(top - lastTop) > LONGEST_STRIDE) storyNow = wanted;
    const lag = wanted - storyNow;
    const drawing = STEPS.findIndex(({ drawn: [start, end] }) => storyNow >= start && storyNow < end);
    const pace = (drawing < 0 ? SLIDING_PACE : DRAWING_PACES[drawing]) + CATCH_UP * Math.max(0, Math.abs(lag) - LAG_ALLOWED);
    const farthest = pace * deltaSeconds;
    storyNow = clamp(storyNow + clamp(moved * lag < 0 ? moved * TURNS_BACK : lag, -farthest, farthest), 0, STORY_LENGTH);
    lastWanted = wanted;
    lastTop = top;
    return storyNow;
  };

  /** @param {number} story @param {number[]} span @returns {number} 0 to 1, at a steady pace */
  const shareOf = (story, [start, end]) => clamp((story - start) / (end - start));

  /** Which step is in view, in steps. @param {number} story @returns {number} */
  const viewAt = (story) => {
    const step = Math.floor(story);
    return step >= LAST ? LAST : step + smoothStep(STEPS[step].holdUntil, 1, story - step);
  };
  /** The story halfway through the travel away from a step, where the words change over. @param {number} step @returns {number} */
  const halfwayAfter = (step) => step + (1 + STEPS[step].holdUntil) / 2;

  const movingSketch = new Sketch(movingContext);
  /** Paint one step, moved sideways. @param {Sketch} sketch @param {number} step @param {Layout} layout
      @param {Moment} moment @param {number} offsetX @returns {number[] | null} the line's tip: x, y and size */
  const drawStep = (sketch, step, layout, moment, offsetX) => {
    sketch.width = layout.width;
    sketch.offsetX = offsetX;
    sketch.context.save();
    sketch.context.translate(offsetX, 0);
    const tip = STEPS[step].draw(sketch, layout, moment);
    sketch.context.restore();
    return tip ? [tip[0] + offsetX, tip[1], tip[2] ?? 1] : null;
  };

  /* ---- Where the words and the pictures go ---- */
  /** @type {Layout | null} */
  let layout = null;
  let measuredAt = '';     // the size `layout` was measured for; empty means measure again
  const measureAgain = () => { measuredAt = ''; Parallax.redraw(); };

  /** Splits the pinned screen between the title, the picture and the words. @param {number} width @param {number} height */
  const measurePinned = (width, height) => {
    const styles = { '--title-top': '', '--words-top': '', '--heading-size': '' };
    let band;
    if (width > WIDE_FROM) {
      const hasRoom = height >= 760;
      const headingSize = Math.min(clamp(width * .056, 40, 84), height * .115);
      const wordsTop = hasRoom ? height - 212 : height - 114 - Math.max(headingSize, 78);
      styles['--title-top'] = `${hasRoom ? 108 : 92}px`;
      styles['--heading-size'] = `${headingSize}px`;
      styles['--words-top'] = `${wordsTop}px`;
      band = { top: hasRoom ? 150 : 126, bottom: wordsTop - 24 };
    } else {
      const isPhone = width <= PHONE_UP_TO;
      const wordsTop = height - (isPhone ? 266 : 246);
      styles['--words-top'] = `${wordsTop}px`;
      band = isPhone ? { top: 136, bottom: wordsTop - 22 } : { top: 142, bottom: wordsTop - 24 };
    }
    for (const [name, value] of Object.entries(styles)) pinnedArea.style.setProperty(name, value);   // an empty value removes it
    layout = measure(movingSketch, width, band);
  };

  /* ---- Pinned ---- */
  let currentStep = -1;    // whose words show; -1 before the first drawing
  let turn = 0;            // the map in step 2 turns a little with the pointer, in degrees
  const POINTER_RESTS_MS = 900;

  /* A place in the pinned section, as one number that means the same in a window of any size: 0 to 1 from the first step to
     the last, below 0 while the section is still coming up, and above 1 while it is leaving. Outside 0 to 1 it counts screens. */
  /** @returns {number} */
  const readPlace = () => {
    const { top, height } = section.getBoundingClientRect();
    const screenHeight = pinnedArea.clientHeight;
    const distance = Math.max(1, height - screenHeight);
    if (top > 0) return -top / screenHeight;
    return -top <= distance ? -top / distance : 1 + (-top - distance) / screenHeight;
  };
  /** Where the page has to be for a place. @param {number} place @returns {number} pixels from the top of the page */
  const scrollTopAt = (place) => {
    const { top, height } = section.getBoundingClientRect();
    const screenHeight = pinnedArea.clientHeight;
    return top + window.scrollY + clamp(place) * (height - screenHeight) + (place - clamp(place)) * screenHeight;
  };
  let lastPlace = 0;       // where the reader was at the last drawing

  /** Exactly one step's words show at any time. @param {number} step */
  const showWords = (step) => {
    if (step === currentStep) return;
    if (currentStep >= 0) section.classList.add('has-changed');
    currentStep = step;
    items.forEach((item, i) => {
      item.classList.toggle('is-current', i === step);
      item.classList.toggle('is-past', i < step);
    });
    buttons.forEach((button, i) => {
      if (i === step) button.setAttribute('aria-current', 'step'); else button.removeAttribute('aria-current');
    });
  };

  /** @param {Frame} frame */
  const drawPinned = (frame) => {
    const { pixelRatio } = frame;
    const width = pinnedArea.clientWidth;
    const height = pinnedArea.clientHeight;
    const box = section.getBoundingClientRect();
    const top = box.top + frame.scrollLag;
    const story = paceStory(storyAtShare(clamp(-top / Math.max(1, box.height - height))), box.top / height, frame);
    lastPlace = readPlace();
    const cameUp = clamp(1 - top / height);   // 0 as the section enters from below, 1 when it is pinned

    Parallax.fitCanvas(movingPicture, pixelRatio);
    const size = `${width}x${height}`;
    if (size !== measuredAt) {
      measuredAt = size;
      measurePinned(width, height);
    }
    movingContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    movingContext.clearRect(0, 0, width, height);

    const view = viewAt(story);
    const viewX = Math.round(view * width * pixelRatio) / pixelRatio;
    const isPointerMoving = performance.now() - pointer.lastMoved < POINTER_RESTS_MS;
    turn += ((isPointerMoving ? pointer.fromCenterX * 1.5 : 0) - turn) * frame.ease(4);
    if (Math.abs(turn) < .002) turn = 0;

    const moments = STEPS.map(({ drawn }, step) => ({
      progress: step ? shareOf(story, drawn) : DRAWN_ON_ARRIVAL * smoothStep(.25, 1, cameUp) + (1 - DRAWN_ON_ARRIVAL) * shareOf(story, drawn),
      arriving: step ? 0 : 1,
      leaving: 0,
      seconds: frame.seconds,
      still: false,
      drained: smoothStep(...LINE_DRAINS, story),
      turn,
      rideX: null,
      declinedGone: smoothStep(...DECLINED_LEAVES, story),
      blockTravel: viewX > 3 * width ? shareOf(story, BLOCK_TRAVELS) : null,
    }));
    // The line first leaves one picture, then arrives in the next.
    STEPS.forEach(({ lineLeaves }, step) => {
      if (!lineLeaves) return;
      const crossed = shareOf(story, lineLeaves);
      moments[step].leaving = clamp(crossed * 2);
      moments[step + 1].arriving = clamp(crossed * 2 - 1);
    });
    // From step 2 to step 3 the line's tip rides along with the slide instead, so it never doubles back on screen.
    const [, map, write] = moments;
    const slid = story < 2 ? view - 1 : 0;   // from step 2 to step 3, 0 to 1
    if (slid > 0) {
      const [exitX] = makeView(layout, lineUpShare(map.progress, false), turn)(...layout.companies.companies.at(-1));
      map.rideX = mix(exitX, width + layout.page.right, slid);
      write.rideX = map.rideX;
      map.leaving = Math.min(.99, slid * 2.5);
      write.arriving = 0;
    } else if (story >= 2) {
      write.arriving = 1;
    }

    let tip = null;
    STEPS.forEach((_, step) => {
      const offsetX = step * width - viewX;
      if (Math.abs(offsetX) >= width) return;
      const stepTip = drawStep(movingSketch, step, layout, moments[step], offsetX);
      if (stepTip && (moments[step].leaving < 1 || step === LAST)) tip = stepTip;
    });
    if (tip) movingSketch.dot(tip[0], tip[1], TIP_RADIUS * tip[2], COLORS.text);

    // The words hold their place and change over halfway through the travel, so there is always exactly one to read.
    let step = 0;
    while (step < LAST && story >= halfwayAfter(step)) step += 1;
    showWords(step);
    buttons.forEach((button, i) => {
      const from = i ? halfwayAfter(i - 1) : 0;
      const to = i < LAST ? halfwayAfter(i) : STORY_LENGTH - .1;
      button.style.setProperty('--share', shareOf(story, [from, to]).toFixed(3));
    });
  };

  /* ---- Still ---- */
  const STILL_MOMENT = { progress: 1, arriving: 1, leaving: 0, seconds: 0, still: true, drained: 1, turn: 0, rideX: null, declinedGone: 0, blockTravel: null };
  const stillSketches = stillPictures.map((canvas) => new Sketch(canvas.getContext('2d')));
  /* On a short screen the pictures draw themselves as they come up. Only reduced motion keeps them still. */
  const QUICKEST_PICTURE = 1.8;   // seconds
  const THESIS = 2;               // the step whose page appears under the pen, while the pen draws its title rule
  const TITLE_DRAWS = .3;         // until when; the page is not in view much before
  const LINE_RUNS_OUT = .88;      // when the picture is complete and its line goes on to the edge of the screen
  const stillShares = stillPictures.map(() => Parallax.drawnByClimbing(QUICKEST_PICTURE));
  /** How far each picture was when it was last drawn, 0 to 1. @type {(number | null)[]} */
  const stillDrawn = stillPictures.map(() => null);
  /** @param {Frame} frame */
  const drawStill = (frame) => {
    const { pixelRatio, height: screenHeight } = frame;
    // The step being read: the last one to pass the middle of the screen. Kept for a change to the pinned version.
    currentStep = Math.max(0, items.findLastIndex((item) => item.getBoundingClientRect().top <= screenHeight / 2));
    const width = stillPictures[0].clientWidth;
    const height = stillPictures[0].clientHeight;
    const size = `${width}x${height}x${pixelRatio}`;
    if (size !== measuredAt) {
      measuredAt = size;
      layout = measure(stillSketches[0], width, { top: 26, bottom: height - 14 });
      stillDrawn.fill(null);
    }
    stillSketches.forEach((sketch, step) => {
      const share = frame.still ? 1 : stillShares[step](stillPictures[step].getBoundingClientRect(), frame);
      if (share === stillDrawn[step]) return;
      stillDrawn[step] = share;
      Parallax.fitCanvas(stillPictures[step], pixelRatio);
      sketch.context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      sketch.context.clearRect(0, 0, width, height);
      // Each picture stands alone, so the line runs out of it, except in the first two on a tall one.
      const leaving = layout.isTall && step < 2 ? 0 : 1;
      if (share === 1) {
        drawStep(sketch, step, layout, { ...STILL_MOMENT, leaving }, 0);
        return;
      }
      const runsOut = leaving * clamp((share - LINE_RUNS_OUT) / (1 - LINE_RUNS_OUT));
      const titleDrawn = step === THESIS ? clamp(share / TITLE_DRAWS) : 1;
      const begins = step === THESIS ? TITLE_DRAWS : 0;
      const progress = clamp((share - begins) / (LINE_RUNS_OUT - begins));
      const rideX = titleDrawn < 1 ? width + titleDrawn * layout.page.right : null;
      const tip = drawStep(sketch, step, layout, { ...STILL_MOMENT, still: false, progress, leaving: runsOut, rideX }, 0);
      if (tip) sketch.dot(tip[0], tip[1], TIP_RADIUS * tip[2], COLORS.text);
    });
  };

  /* ---- Pinned or still ---- */
  let isPinned = false;
  /* The height of the screen while a phone's toolbar shows. The toolbar shrinks as the visitor
     scrolls, so deciding by the current height could switch layouts in the middle of the story. */
  const screenRuler = document.createElement('div');
  screenRuler.style.cssText = 'position: absolute; top: 0; left: 0; width: 100%; visibility: hidden; pointer-events: none; height: 100vh; height: 100svh';
  section.append(screenRuler);
  const canPin = () => {
    const shortest = screenRuler.clientWidth > WIDE_FROM ? SHORTEST_PINNED.wide : SHORTEST_PINNED.narrow;
    return !reducedMotion.matches && screenRuler.clientHeight >= shortest;
  };
  /** Where the page has to be for a step's finished picture. @param {number} step @returns {number} pixels from the top of the page */
  const scrollTopOf = (step) => scrollTopAt(shareAtStory(step + BUTTON_LANDS));

  const spoken = Parallax.spokenWords(section);
  const placeSpokenWords = () => {
    const sectionTop = section.getBoundingClientRect().top + window.scrollY;
    spoken.place(items.map((words, step) => ({ words, at: scrollTopOf(step) - sectionTop })), pinnedArea.clientHeight);
  };

  const useMode = (pinned) => {
    isPinned = pinned;
    storyNow = null;       // the reader may have gone on while the pictures were still
    section.classList.remove('has-changed');
    section.classList.toggle('is-pinned', pinned);
    section.classList.toggle('is-still', !pinned);
    pinnedArea.removeAttribute('style');
    for (const item of items) item.classList.remove('is-current', 'is-past');
    for (const button of buttons) {
      button.removeAttribute('aria-current');
      button.removeAttribute('style');
    }
    currentStep = -1;
    if (pinned) placeSpokenWords(); else spoken.remove();
    measureAgain();
  };
  /* Whether the section is at the middle of the screen. The browser reports this after it has laid the page
     out again, so during a resize it still says where the visitor was before the opening above changed its height.
     Browsers take the 50% of the screen's height here, although the standard says width; how-buttons checks it. */
  let isReading = false;
  new IntersectionObserver((entries) => { isReading = entries.at(-1).isIntersecting; }, { rootMargin: '-50% 0px' }).observe(section);
  const screenSize = () => `${screenRuler.clientWidth}x${screenRuler.clientHeight}`;
  let chosenFor = screenSize();
  /** Pick the version that suits the screen and the visitor. Runs again when either changes. */
  const chooseMode = () => {
    const pinned = canPin();
    const isNewScreen = screenSize() !== chosenFor;   // a phone's toolbar that shrinks is not a new screen
    chosenFor = screenSize();
    if (pinned === isPinned) {
      // The section's length follows the window's height, so the same scroll position is now another place in it.
      if (pinned && isNewScreen) placeSpokenWords();
      if (pinned && isNewScreen && isReading && currentStep >= 0) window.scrollTo({ top: scrollTopAt(lastPlace), behavior: 'instant' });
      return;
    }
    // Someone reading a step stays at that step.
    const step = currentStep;
    useMode(pinned);
    if (!isReading || step < 0) return;
    if (pinned) window.scrollTo({ top: scrollTopOf(step), behavior: 'instant' });
    else items[step].scrollIntoView({ behavior: 'instant' });
  };
  useMode(canPin());
  reducedMotion.addEventListener('change', chooseMode);
  window.addEventListener('resize', chooseMode);
  // Words are measured in their real font, which can arrive after the first drawing.
  if (document.fonts) document.fonts.addEventListener('loadingdone', measureAgain);

  Parallax.onFrame(section, (frame) => (isPinned ? drawPinned(frame) : drawStill(frame)));

  /* ==== 5. The buttons ==== */
  const FADE_OUT_MS = 90;   // matches .is-jumping in how-it-works.css
  let jumpTimer = 0;
  const isFillingScreen = () => {
    const box = section.getBoundingClientRect();
    return box.top <= 1 && box.bottom >= pinnedArea.clientHeight - 1;
  };
  /** @param {number} step */
  const goToStep = (step) => {
    if (!isPinned) {
      items[step].scrollIntoView({ behavior: 'instant' });
      return;
    }
    window.clearTimeout(jumpTimer);
    pinnedArea.classList.remove('is-jumping');
    if (isFillingScreen() && Math.abs(step - currentStep) < 2) {
      window.scrollTo({ top: scrollTopOf(step), behavior: 'smooth' });
      return;
    }
    // Further away: fade out, jump, and fade in, so the steps between do not rush past.
    pinnedArea.classList.add('is-jumping');
    jumpTimer = window.setTimeout(() => {
      if (isPinned) window.scrollTo({ top: scrollTopOf(step), behavior: 'instant' });   // the screen can change shape during the fade
      window.requestAnimationFrame(() => pinnedArea.classList.remove('is-jumping'));
    }, FADE_OUT_MS);
  };
  buttons.forEach((button, step) => button.addEventListener('click', () => goToStep(step)));
  // A button reached with the keyboard from outside brings the picture into place.
  buttonRow.addEventListener('focusin', (event) => {
    if (!isPinned || !event.target.matches(':focus-visible') || isFillingScreen()) return;
    const isAbove = section.getBoundingClientRect().top > 1;
    window.scrollTo({ top: scrollTopOf(isAbove ? 0 : LAST), behavior: 'instant' });
  });
})();
