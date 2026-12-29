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
  const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
  const mix = (from, to, share) => from + (to - from) * share;
  /** 0 before `start`, 1 after `end`, and a soft curve between them. */
  const smoothStep = (start, end, value) => {
    const share = clamp((value - start) / (end - start));
    return share * share * (3 - 2 * share);
  };
  /** Repeatable random numbers, so made-up data looks the same on every visit. */
  const seededRandom = (seed) => () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };

  /* ---- What the visitor's device wants ---- */
  /** `matches` is true when the visitor asked for reduced motion. */
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const touchOnly = window.matchMedia('(pointer: coarse)');
  const SMALL_SCREEN = 860;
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
     A mouse wheel moves the page in jumps of about 100 pixels. The drawings follow
     a spring instead, which turns those jumps into one continuous glide and never
     overshoots. The page itself always scrolls normally. The glide is off for touch,
     where scrolling is already continuous, and for jumps longer than a screen or so,
     such as menu links. */
  const SPRING = 11;             // higher follows the page more closely
  const LONGEST_GLIDE = 1.4;     // in screens
  let glidePosition = null;
  let glideSpeed = 0;
  let scrollLag = 0;             // how many pixels the drawings trail the page

  const moveGlide = (deltaSeconds) => {
    const target = window.scrollY;
    const jumped = glidePosition === null || Math.abs(target - glidePosition) > window.innerHeight * LONGEST_GLIDE;
    if (jumped || reducedMotion.matches || touchOnly.matches) {
      glidePosition = target;
      glideSpeed = 0;
      scrollLag = 0;
      return;
    }
    const distance = glidePosition - target;
    const decay = Math.exp(-SPRING * deltaSeconds);
    const push = (glideSpeed + SPRING * distance) * deltaSeconds;
    glidePosition = target + (distance + push) * decay;
    glideSpeed = (glideSpeed - SPRING * push) * decay;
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
   * Run `draw` on every frame while `element` is on screen.
   *
   * `draw` receives:
   *   seconds       time since the element was first on screen
   *   deltaSeconds  time since the last frame
   *   progress      0 to 1. For an element taller than the screen: 0 when its top meets
   *                 the top of the screen, 1 when its bottom meets the bottom. For a
   *                 shorter one: 0 as it enters from below, 1 as it leaves at the top.
   *   scrollLag     how many pixels the drawing trails the page, already in `progress`
   *   width, height, pixelRatio   of the screen
   *   still         true with reduced motion: draw the finished picture
   *   ease(speed)   the share of the way to move toward a target this frame. It gives the
   *                 same motion at any frame rate
   *
   * If `draw` throws an error, it is reported and only that drawing stops.
   * Returns a function that stops the drawing.
   */
  const onFrame = (element, draw) => {
    const drawing = { element, draw, firstSeen: null };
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

  const drawFrame = (now) => {
    window.requestAnimationFrame(drawFrame);
    const still = reducedMotion.matches;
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
      if (box.bottom < -OFFSCREEN_MARGIN || box.top > height + OFFSCREEN_MARGIN) continue;
      drawing.firstSeen ??= now;
      try {
        drawing.draw({
          seconds: (now - drawing.firstSeen) / 1000,
          deltaSeconds,
          progress: progressOf(box, height),
          scrollLag,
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
  reducedMotion.addEventListener('change', redraw);
  if (document.fonts) document.fonts.ready.then(redraw);   // text drawn before its font arrived needs redrawing

  /* ---- Canvas and logo ---- */
  /** Match a canvas to its size on the page. Returns true when the size changed. */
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
    onFrame, redraw, frameTimes,
    fitCanvas, LOGO_SHAPES,
  };
})();
