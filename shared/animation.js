/* Shared drawing code. One loop draws every section, so the page asks the browser
   for a frame only once.

   A section draws like this:

     const stop = Parallax.onFrame(section, (frame) => {
       // draw using frame.progress, frame.seconds and so on
     });

   Everything is plain JavaScript with one global name, Parallax, so the page also
   works when index.html is opened by double-clicking it. */
(() => {
  'use strict';

  /* ---- Small number helpers ---- */
  /** @param {number} value @param {number} [min] @param {number} [max] @returns {number} */
  const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
  /** @param {number} from @param {number} to @param {number} share 0 to 1 @returns {number} */
  const mix = (from, to, share) => from + (to - from) * share;
  /** 0 before `start`, 1 after `end`, and a soft curve between them.
      @param {number} start @param {number} end @param {number} value @returns {number} */
  const smoothStep = (start, end, value) => {
    const share = clamp((value - start) / (end - start));
    return share * share * (3 - 2 * share);
  };
  /** Repeatable random numbers, so made-up data looks the same on every visit.
      @param {number} seed @returns {() => number} each call gives the next number, 0 to 1 */
  const seededRandom = (seed) => () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };

  /* ---- What the visitor's device wants ---- */
  /** `matches` is true when the visitor asked for reduced motion. */
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  // The loop keeps its own copy: reading `matches` on every frame stops Chrome from sending the `change` event.
  let isMotionReduced = reducedMotion.matches;
  const touchOnly = window.matchMedia('(pointer: coarse)');
  const SMALL_SCREEN = 860;
  /** @returns {boolean} */
  const isSmallScreen = () => window.innerWidth <= SMALL_SCREEN;

  /* ---- Pointer ----
     x and y in pixels; fromCenterX and fromCenterY from -1 to 1, with up positive.
     `active` is false on touch screens and after 7 seconds without movement. */
  const POINTER_IDLE_MS = 7000;
  const pointer = {
    x: window.innerWidth / 2,
    y: window.innerHeight / 2,
    fromCenterX: 0,
    fromCenterY: 0,
    isDown: false,
    lastMoved: -Infinity,
    get active() { return performance.now() - this.lastMoved < POINTER_IDLE_MS; },
  };
  window.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch') return;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    pointer.fromCenterX = event.clientX / window.innerWidth * 2 - 1;
    pointer.fromCenterY = 1 - event.clientY / window.innerHeight * 2;
    pointer.lastMoved = performance.now();
  }, { passive: true });
  window.addEventListener('pointerdown', () => { pointer.isDown = true; }, { passive: true });
  for (const type of ['pointerup', 'pointercancel']) {
    window.addEventListener(type, () => { pointer.isDown = false; }, { passive: true });
  }
  document.documentElement.addEventListener('pointerleave', () => { pointer.lastMoved = -Infinity; });

  /* ---- Scroll glide ----
     A mouse wheel moves the page in jumps of about 100 pixels, and a flick of the finger
     moves it half a screen in a few frames. The drawings follow a spring instead, which
     turns both into one continuous glide and never overshoots. The page itself always
     scrolls normally. The glide is off for jumps longer than a screen or so, such as menu
     links. */
  const SPRING = 11;             // higher follows the page more closely
  const TOUCH_SPRING = 8;        // softer, because a flick is much faster than a wheel
  const LONGEST_GLIDE = 1.4;     // in screens
  const TURN_SHARE = .5;         // of the page's speed, for a drawing that was still behind when the page turned around
  const TURN_EASE = 22;          // higher turns the drawing around sooner
  const LONGEST_TOUCH_LAG = .9;  // in screens; on a very fast flick the drawings keep this distance and do not snap to the page
  let lastTarget = 0;
  let glidePosition = null;
  let glideSpeed = 0;
  let scrollLag = 0;             // how many pixels the drawings trail the page

  const moveGlide = (deltaSeconds) => {
    const target = window.scrollY;
    const isTouch = touchOnly.matches;
    const moved = target - lastTarget;
    lastTarget = target;
    const jumped = glidePosition === null || Math.abs(isTouch ? moved : target - glidePosition) > window.innerHeight * LONGEST_GLIDE;
    if (jumped || isMotionReduced) {
      glidePosition = target;
      glideSpeed = 0;
      scrollLag = 0;
      return;
    }
    const distance = glidePosition - target;
    if (moved * distance > 0 && deltaSeconds > 0) {
      /* The page turned around before the drawing had caught up. The spring would carry it on the old way for a moment,
         which looks like a freeze. Instead it turns too, and moves more slowly until the page meets it. */
      glideSpeed += (moved * TURN_SHARE / deltaSeconds - glideSpeed) * (1 - Math.exp(-deltaSeconds * TURN_EASE));
      glidePosition += glideSpeed * deltaSeconds;
      scrollLag = target - glidePosition;
      return;
    }
    const spring = isTouch ? TOUCH_SPRING : SPRING;
    const decay = Math.exp(-spring * deltaSeconds);
    const push = (glideSpeed + spring * distance) * deltaSeconds;
    glidePosition = target + (distance + push) * decay;
    glideSpeed = (glideSpeed - spring * push) * decay;
    const longestLag = window.innerHeight * LONGEST_TOUCH_LAG;
    if (isTouch && Math.abs(target - glidePosition) > longestLag) {
      glidePosition = target - Math.sign(target - glidePosition) * longestLag;
      /* Any faster, and the spring would carry the drawing past the page when the page stops, and then back. */
      const fastest = spring * longestLag;
      glideSpeed = deltaSeconds > 0 ? Math.max(-fastest, Math.min(fastest, moved / deltaSeconds)) : 0;
    }
    if (Math.abs(glidePosition - target) < 0.08 && Math.abs(glideSpeed) < 2) {
      glidePosition = target;
      glideSpeed = 0;
    }
    scrollLag = target - glidePosition;
  };

  /* ---- The drawing loop ---- */
  const OFFSCREEN_MARGIN = 50;   // pixels above or below the screen that still draw
  const LONGEST_STEP = 0.1;      // seconds, so a paused tab does not leap when it returns
  const MAX_PIXEL_RATIO = 2;     // sharper than this costs time and cannot be seen
  const FRAMES_TIMED = 400;
  const drawings = new Set();
  const frameTimes = [];         // milliseconds our own code took, newest last
  let needsDrawing = true;
  let previousTime = 0;

  /** With reduced motion the page draws only when something changed. Call this to say so. */
  const redraw = () => { needsDrawing = true; };

  /**
   * What a drawing is told on every frame.
   * @typedef {object} Frame
   * @property {number} seconds       time since the element was first on screen
   * @property {number} deltaSeconds  time since the last frame
   * @property {number} progress      0 to 1. For an element taller than the screen: 0 when its
   *   top meets the top of the screen, 1 when its bottom meets the bottom. For a shorter
   *   one: 0 as it enters from below, 1 as it leaves at the top
   * @property {number} scrollLag     pixels the drawing trails the page, already in `progress`
   * @property {boolean} cameBack     true on the first frame, and after the element was off the screen
   * @property {number} width         of the screen, in pixels
   * @property {number} height        of the screen, in pixels
   * @property {number} pixelRatio    of the screen, at most 2
   * @property {boolean} still        true with reduced motion: draw the finished picture
   * @property {(speed: number) => number} ease  the share of the way to move toward a target
   *   this frame, which gives the same motion at any frame rate
   */
  /**
   * Run `draw` on every frame while `element` is on screen. If `draw` throws an error, it is
   * reported and only that drawing stops.
   * @param {Element} element
   * @param {(frame: Frame) => void} draw
   * @returns {() => void} stops the drawing
   */
  const onFrame = (element, draw) => {
    const drawing = { element, draw, firstSeen: null, isAway: true };
    drawings.add(drawing);
    redraw();
    return () => { drawings.delete(drawing); };
  };

  const progressOf = (box, screenHeight) => {
    const pinnedDistance = box.height - screenHeight;
    const share = pinnedDistance > 1
      ? -(box.top + scrollLag) / pinnedDistance
      : (screenHeight - box.top - scrollLag) / (screenHeight + box.height);
    return clamp(share);
  };

  /* A screen too short to pin a picture, such as a phone on its side, scrolls past it instead. There the picture draws
     itself while it climbs from near the foot of the screen to the middle, and backward on the way down. */
  const CLIMB_STARTS = .85;      // of the screen's height
  /** @param {number} quickest the fewest seconds the picture takes, however fast the page scrolls
      @returns {(box: DOMRect, frame: Frame) => number} how far the picture has drawn, 0 to 1; call it on every frame */
  const drawnByClimbing = (quickest) => {
    let drawn = null;
    return (box, { height, deltaSeconds, scrollLag: lag }) => {
      const start = height * CLIMB_STARTS;
      const wanted = clamp((start - box.top - lag) / (start - (height - box.height) / 2));
      const isSeen = box.bottom > 0 && box.top < height;
      const longest = isSeen && drawn !== null ? deltaSeconds / quickest : 1;
      drawn = (drawn ?? wanted) + clamp(wanted - (drawn ?? wanted), -longest, longest);
      return drawn;
    };
  };

  const drawFrame = (now) => {
    window.requestAnimationFrame(drawFrame);
    const still = isMotionReduced;
    const deltaSeconds = Math.min(LONGEST_STEP, (now - previousTime) / 1000);
    previousTime = now;
    if (still && !needsDrawing) return;
    needsDrawing = false;

    const started = performance.now();
    moveGlide(deltaSeconds);
    const width = window.innerWidth;
    const height = window.innerHeight;
    for (const drawing of drawings) {
      const box = drawing.element.getBoundingClientRect();
      const cameBack = drawing.isAway;
      drawing.isAway = box.bottom < -OFFSCREEN_MARGIN || box.top > height + OFFSCREEN_MARGIN;
      if (drawing.isAway) continue;
      drawing.firstSeen ??= now;
      try {
        drawing.draw({
          seconds: (now - drawing.firstSeen) / 1000,
          deltaSeconds,
          progress: progressOf(box, height),
          scrollLag,
          cameBack,
          width,
          height,
          pixelRatio: Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO),
          still,
          ease: (speed) => (still ? 1 : 1 - Math.exp(-deltaSeconds * speed)),
        });
      } catch (error) {
        drawings.delete(drawing);
        console.error('A drawing stopped after an error:', drawing.element, error);
      }
    }
    frameTimes.push(performance.now() - started);
    if (frameTimes.length > FRAMES_TIMED) frameTimes.shift();
  };
  window.requestAnimationFrame(drawFrame);

  for (const type of ['scroll', 'resize']) window.addEventListener(type, redraw, { passive: true });
  reducedMotion.addEventListener('change', () => {
    isMotionReduced = reducedMotion.matches;
    redraw();
  });
  if (document.fonts) document.fonts.ready.then(redraw);   // text drawn before its font arrived needs redrawing

  /* ---- Canvas and logo ---- */
  /** Match a canvas to its size on the page.
      @param {HTMLCanvasElement} canvas @param {number} pixelRatio
      @returns {boolean} true when the size changed, which also clears the canvas */
  const fitCanvas = (canvas, pixelRatio) => {
    const width = Math.round(canvas.clientWidth * pixelRatio);
    const height = Math.round(canvas.clientHeight * pixelRatio);
    if (canvas.width === width && canvas.height === height) return false;
    canvas.width = width;
    canvas.height = height;
    return true;
  };
  /** The logo as flat shapes, [corners, color], in a box from 22,2 to 84,92.
      The first five shapes are the front piece. */
  const LOGO_SHAPES = [
    ['34,28 34,80 40,74 40,22', '#7659dd'],
    ['70,80 70,92 76,86 76,74', '#7659dd'],
    ['22,28 34,28 40,22 28,22', '#efe9ff'],
    ['34,80 70,80 76,74 40,74', '#e2d9ff'],
    ['22,28 34,28 34,80 70,80 70,92 22,92', '#bba7ff'],
    ['78,8 78,72 84,66 84,2', '#5a3fc4'],
    ['30,8 78,8 84,2 36,2', '#cbbbff'],
    ['30,8 78,8 78,72 66,72 66,20 30,20', '#8b6ff2'],
  ];

  window.Parallax = {
    clamp, mix, smoothStep, seededRandom,
    reducedMotion, isSmallScreen, pointer,
    onFrame, redraw, frameTimes, drawnByClimbing,
    fitCanvas, LOGO_SHAPES,
  };
})();
