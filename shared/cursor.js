/* The solid arrow: a white pointer with a block of depth behind it, in the logo's violets.

   Its tip is exactly where the real pointer is. The depth runs back toward a point below the middle of the
   screen, or of the card under the pointer, so moving the mouse shows the arrow from another side.

   The normal pointer is hidden only while the arrow shows. It comes back over text fields, while text is being
   selected, while something is dragged, behind a right-click menu and outside the window, and it stays on touch
   screens, with reduced motion, in high-contrast mode, or if this script fails.

   A part of the page with data-cursor="card" gives the arrow a middle of its own.
   The file has three parts: 1. The arrow, 2. What is under the pointer, 3. The pointer.
   shared/animation.js explains the loop. */
(() => {
  'use strict';

  const { clamp, mix, onFrame, reducedMotion } = Parallax;

  /* ==== 1. The arrow ==== */
  /** @typedef {[number, number]} Point across and down from the tip, in pixels */
  const TIP = [0, 0];
  const LEFT = [0, 24];
  const NOTCH = [7.3, 18];
  const RIGHT = [17, 17];
  // The four sides of the block. `facing` points straight out of a side; the colors are the logo's.
  const SIDES = [
    { from: TIP, to: LEFT, facing: [-1, 0], color: '#9d82f0' },
    { from: LEFT, to: NOTCH, facing: [.63, .77], color: '#5a3fc4' },
    { from: NOTCH, to: RIGHT, facing: [.1, .99], color: '#8b6ff2' },
    { from: RIGHT, to: TIP, facing: [.71, -.71], color: '#bba7ff' },
  ];
  const MOST_SIDES_SEEN = 3;
  const INK = '#17151c';
  const WHITE = '#ffffff';
  const PRESSED_DEPTH = 2;             // pixels
  const DEPTH_OVER_LINKS = 16;         // at least this deep over links and buttons
  const DEPTH_OVER_LINKS_IN_CARDS = 11;

  /** @param {number} value @returns {number} */
  const round = (value) => Math.round(value * 100) / 100;
  /** @param {Point[]} points @returns {string} a closed SVG path */
  const pathOf = (points) => `M${points.map(([x, y]) => `${round(x)} ${round(y)}`).join('L')}Z`;
  const FACE = pathOf([TIP, LEFT, NOTCH, RIGHT]);

  /** @param {string} tag @param {Record<string, string | number>} attributes @param {Element} parent @returns {SVGElement} */
  const createSvg = (tag, attributes, parent) => {
    const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    parent.append(element);
    return element;
  };
  const layer = document.createElement('div');
  layer.className = 'drawn-arrow';
  layer.setAttribute('aria-hidden', 'true');
  const svg = createSvg('svg', { focusable: 'false' }, layer);
  // From back to front: a pale rim, used over filled buttons only, the dark outline, the sides, and the white face.
  const rim = createSvg('path', { fill: 'none', stroke: WHITE, 'stroke-width': 6.6 }, svg);
  const outline = createSvg('path', { fill: INK, stroke: INK, 'stroke-width': 2.7 }, svg);
  const sides = Array.from({ length: MOST_SIDES_SEEN }, () => createSvg('path', { 'stroke-width': .5 }, svg));
  createSvg('path', { fill: WHITE, stroke: WHITE, 'stroke-width': .3, d: FACE }, svg);
  document.body.append(layer);

  /** @param {Point} depth from the front of the block to its back @param {boolean} hasRim */
  const drawArrow = ([depthX, depthY], hasRim) => {
    const alongDepth = ({ from, to }) => (from[0] + to[0]) * depthX + (from[1] + to[1]) * depthY;
    const seen = SIDES
      .filter(({ facing }) => facing[0] * depthX + facing[1] * depthY > .02)
      .sort((one, other) => alongDepth(one) - alongDepth(other));      // a side further along the depth lies over the others
    let whole = FACE;
    sides.forEach((path, i) => {
      if (!seen[i]) {
        path.setAttribute('d', '');
        return;
      }
      const { from, to, color } = seen[i];
      const shape = pathOf([from, to, [to[0] + depthX, to[1] + depthY], [from[0] + depthX, from[1] + depthY]]);
      whole += shape;
      path.setAttribute('d', shape);
      path.setAttribute('fill', color);
      path.setAttribute('stroke', color);
    });
    outline.setAttribute('d', whole);
    rim.setAttribute('d', hasRim ? whole : '');
  };

  /** Where the back of the block is, seen from a place on the screen.
      @param {number} x @param {number} y @param {Surroundings} surroundings @returns {Point} */
  const depthAt = (x, y, { card, isPressable }) => {
    const area = card ? card.getBoundingClientRect() : { left: 0, top: 0, width: document.documentElement.clientWidth, height: window.innerHeight };
    const aside = clamp((area.left + area.width / 2 - x) / (area.width / 2), -1, 1);    // 1 at the left edge, -1 at the right
    const down = clamp((y - area.top) / area.height);
    const lean = Math.sin(aside * Math.PI / 2) * (aside > 0 ? 66 : 48) * mix(.8, 1.1, down) * Math.PI / 180;
    let depth = mix(8, 13, Math.abs(aside) ** 1.5) + mix(1.5, 0, down);
    if (isPressable) depth = card ? Math.max(DEPTH_OVER_LINKS_IN_CARDS, depth) : Math.max(DEPTH_OVER_LINKS, depth * 1.35);
    if (isDown) depth = PRESSED_DEPTH;
    return [Math.sin(lean) * depth, Math.cos(lean) * depth];
  };

  /* ==== 2. What is under the pointer ==== */
  const BUTTON_TYPES = '[type="button"], [type="submit"], [type="reset"], [type="checkbox"], [type="radio"]';
  const PRESSABLE = `a[href], button:not(:disabled), summary, label[for], [role="button"], input:is(${BUTTON_TYPES}):not(:disabled)`;
  const TEXT_FIELD = `input:not(${BUTTON_TYPES}), textarea, select, [contenteditable]:not([contenteditable="false"])`;

  /**
   * @typedef {object} Surroundings
   * @property {Element | null} card       with a middle of its own
   * @property {boolean} isPressable       a link or a button
   * @property {boolean} isFilled          one with a background, where the dark outline needs a rim
   */
  /** @param {Element} element @returns {Surroundings} */
  const lookAround = (element) => {
    const control = element.closest(PRESSABLE);
    let isFilled = false;
    if (control) {   // read every time, because some buttons fill only once they are pointed at
      const { backgroundImage, backgroundColor } = window.getComputedStyle(control);
      isFilled = backgroundImage !== 'none' || !/^rgba\(.*, 0\)$/.test(backgroundColor);
    }
    return { card: element.closest('[data-cursor="card"]'), isPressable: Boolean(control), isFilled };
  };

  /* ==== 3. The pointer ==== */
  /** Where the mouse is, or null when it is away or the normal pointer has to show until it moves. @type {{ x: number, y: number } | null} */
  let place = null;
  let isDown = false;
  let canSelect = false;       // the button went down on plain text, so moving may select it
  let isSelecting = false;
  let isAllowed = false;       // on this device, with these settings
  let hasFailed = false;

  /* The depth follows the mouse at once. Only a change of state, such as reaching a link or pressing, is
     softened: what is left of the old depth fades out. */
  let last = null;             // what was drawn last, while the arrow shows
  let leftover = [0, 0];
  let fadeSpeed = 0;
  const STILL = () => 0;
  /** @param {Surroundings} now @param {Point} depth @param {(speed: number) => number} ease @returns {Point} */
  const softenChange = (now, depth, ease) => {
    if (last && (last.card !== now.card || last.isPressable !== now.isPressable || last.isDown !== isDown)) {
      leftover = [last.depth[0] - depth[0], last.depth[1] - depth[1]];
      if (isDown) fadeSpeed = 43;
      else if (last.isDown) fadeSpeed = 19;
      else fadeSpeed = last.card !== now.card ? 12 : 16;
    }
    const share = 1 - ease(fadeSpeed);
    leftover = leftover.map((value) => (Math.abs(value * share) < .04 ? 0 : value * share));
    return [depth[0] + leftover[0], depth[1] + leftover[1]];
  };

  const showNormalPointer = () => {
    if (!last) return;
    last = null;
    leftover = [0, 0];
    document.documentElement.classList.remove('has-drawn-arrow');
  };

  /** @param {(speed: number) => number} ease how far a change of state fades, from the loop's frame */
  const update = (ease) => {
    // Nothing is found outside the window, which the mouse can leave with its button held down.
    const element = isAllowed && place && !isSelecting ? document.elementFromPoint(place.x, place.y) : null;
    if (!element || element.closest(TEXT_FIELD)) {
      showNormalPointer();
      return;
    }
    const { x, y } = place;
    const now = lookAround(element);
    const depth = softenChange(now, depthAt(x, y, now), ease);
    svg.style.transform = `translate(${x}px, ${y}px) scale(${1 / window.visualViewport.scale})`;   // the same size while zoomed in with two fingers
    if (!last || last.depth[0] !== depth[0] || last.depth[1] !== depth[1] || last.isFilled !== now.isFilled) drawArrow(depth, now.isFilled);
    if (!last) document.documentElement.classList.add('has-drawn-arrow');
    last = { ...now, isDown, depth };
  };
  /** An error must never leave the visitor without a pointer. @param {(speed: number) => number} ease */
  const updateSafely = (ease) => {
    if (hasFailed) return;
    try {
      update(ease);
    } catch (error) {
      hasFailed = true;
      showNormalPointer();
      console.error('The drawn arrow stopped after an error:', error);
    }
  };

  /** Follow the mouse. A finger has no pointer. @param {PointerEvent} event */
  const moveTo = (event) => { place = event.pointerType === 'touch' ? null : { x: event.clientX, y: event.clientY }; };
  const letGo = () => {
    isDown = false;
    canSelect = false;
    isSelecting = false;
  };
  /** The normal pointer shows until the mouse moves again. */
  const pause = () => {
    letGo();
    place = null;
    updateSafely(STILL);
  };

  const listen = (target, type, handle) => target.addEventListener(type, handle, { passive: true, capture: true });
  listen(window, 'pointermove', (event) => {
    moveTo(event);
    if (!(event.buttons & 1)) letGo();
    else if (canSelect && !window.getSelection().isCollapsed) isSelecting = true;
    updateSafely(STILL);
  });
  listen(window, 'pointerdown', (event) => {
    moveTo(event);
    if (event.button === 0) {
      isDown = true;
      canSelect = !event.target.closest(`${PRESSABLE}, ${TEXT_FIELD}`);
    }
    updateSafely(STILL);
  });
  listen(window, 'pointerup', (event) => {
    if (place) moveTo(event);
    letGo();
    updateSafely(STILL);
  });
  for (const type of ['pointercancel', 'dragstart', 'contextmenu']) listen(window, type, pause);
  document.documentElement.addEventListener('pointerleave', pause);
  window.addEventListener('blur', pause);
  // The page can change under a mouse that does not move, so every frame looks again.
  onFrame(layer, ({ ease }) => updateSafely(ease));

  /* ---- Where the arrow is allowed ----
     Each setting is read once here and after that only from its own event. Reading reduced motion at any other
     moment can stop Chrome from telling the page that it changed. */
  const settings = [
    { query: window.matchMedia('(hover: hover) and (pointer: fine)'), wanted: true },
    { query: window.matchMedia('(forced-colors: active)'), wanted: false },
    { query: reducedMotion, wanted: false },
  ];
  const fits = settings.map(({ query, wanted }) => query.matches === wanted);
  isAllowed = fits.every(Boolean);
  settings.forEach(({ query, wanted }, i) => query.addEventListener('change', ({ matches }) => {
    fits[i] = matches === wanted;
    isAllowed = fits.every(Boolean);
    updateSafely(STILL);
  }));
})();
