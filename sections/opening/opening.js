/* Opening: the logo, made of points, breaks into a noisy signal. A window clears the
   noise, the clean line forms the logo again, and the screen turns violet.

   Everything is read from the scroll position alone, so scrolling back up plays it
   backwards. The timing was tuned with a mouse wheel over several rounds: after changing
   any of it, run the smoothness check in mockup/tools/smooth-opening.mjs.
   shared/animation.js explains how to draw. */
(() => {
  'use strict';

  const opening = document.getElementById('opening');
  const header = document.querySelector('.site-header');
  if (!opening || !header) return;

  const find = (selector) => opening.querySelector(selector);
  const pinnedArea = find('.pinned-area');
  const firstScreen = find('.first-screen');
  const canvas = find('canvas');
  const [leftEdge, rightEdge] = opening.querySelectorAll('.window-edge');
  const noiseLabel = find('.noise-label');
  const signalLabel = find('.signal-label');
  const words = find('.words');
  const title = find('h1');
  const headline = find('.headline');
  const pictureNote = find('.picture-note');
  const scrollHint = find('.scroll-hint');
  const statement = find('.statement');
  const statementText = find('.statement-text');
  const statementLogo = find('.statement-logo');
  const [logoFront, logoBack] = statementLogo.children;
  const colorLogo = header.querySelector('.site-logo-color');
  const whiteLogo = header.querySelector('.site-logo-white');

  const { clamp, mix, smoothStep, seededRandom, reducedMotion, pointer, LOGO_SHAPES } = Parallax;
  const FULL_TURN = Math.PI * 2;

  // Without WebGL the page keeps its still picture and both screens of words.
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false });
  if (!gl) return;

  /* ---- Settings ---- */
  const HEADER_HEIGHT = 96;      // --header-height in shared/page.css; no point is drawn behind the header
  const SHORTEST_PINNED = 560;   // pixels; a shorter screen has no room to pin the words and the drawing
  const WIDE_FROM = 900;         // wider than this, words and logo stand side by side; matches opening.css
  const PHONE_UP_TO = 600;       // matches opening.css
  // On these screens the violet statement's logo stands above its words, not beside them; matches opening.css.
  const logoAboveStatement = window.matchMedia(`(max-width: ${WIDE_FROM}px) and (orientation: portrait)`);
  const REDUCED_SCREENS = 1.6;   // height of the first screen with reduced motion; matches opening.css
  const POINTS = Parallax.isSmallScreen() ? 14000 : 21000;
  const RESTORE_WAIT_MS = 2000;  // how long to wait for lost WebGL before showing the still picture

  /* The story, in hundredths of a screen of scrolling on a wide screen: [start, end]. Narrow screens scroll a
     quarter further for the same story, because a flick of the finger is much faster than a wheel. Each stage lasts several
     clicks of a mouse wheel. Shorter than about half a screen, and it jumps instead of moving. */
  const STORY_LENGTH = { wide: 400, narrow: 372 };   // played over the 500vh and 572vh in opening.css
  const UNPINNED_LENGTH = 118;                       // the same story, up to the clear window
  const STAGES = {
    loosen: [0, 40],               // the first touch of scroll shakes the points
    apart: [2, 100],               // the logo comes apart into noisy prices
    windowAppears: [84, 124],
    windowDrifts: [104, 176],      // it crosses the market while the reader looks
    windowOpens: [168, 226],       // to the full width, so all the noise clears
    squeeze: [222, 290],           // the clean line draws in and pours out the logo's foot
    rise: [268, 338],              // the line rises and leaves the whole logo behind
    wordsLeave: [280, 304],
    wordsLeaveNarrow: [256, 280],
    violet: [318, 386],            // the violet screen comes up
    violetNarrow: [262, 356],
    hintLeaves: [5, 20],
    noteAppears: [76, 90],
    noteLeaves: [222, 240],
  };

  /** How far a stage has gone, 0 to 1, at a steady pace.
      @param {number} story @param {number[]} stage @returns {number} */
  const shareOf = (story, [start, end]) => clamp((story - start) / (end - start));
  /** The same with a soft start and end. @param {number} story @param {number[]} stage @returns {number} */
  const softShareOf = (story, stage) => smoothStep(0, 1, shareOf(story, stage));
  /** Soft at both ends but steady through the middle half, so the fastest moment is slower.
      @param {number} story @param {number[]} stage @returns {number} */
  const evenShareOf = (story, stage) => {
    const share = shareOf(story, stage);
    const ramp = 0.25;
    const pace = 1 / (1 - ramp);
    if (share < ramp) return pace * share * share / (2 * ramp);
    if (share > 1 - ramp) return 1 - pace * (1 - share) * (1 - share) / (2 * ramp);
    return pace * (share - ramp / 2);
  };

  /* ---- The points, moved by the graphics card ----
     This program places one point. It runs for every point on every frame.
     mockup/tools/smooth-opening.mjs finds the stages by the names apart, win, squeeze,
     rise and level: change them there too. */
  const POINT_PROGRAM = `#version 300 es
precision highp float;
in vec4 point;        /* place along the market 0 to 1, noise, a random number, piece of the logo (1 front, -1 back) */
in vec2 logoPlace;    /* place in the logo, in logo heights from its center */
in vec4 logoColor;    /* color in the logo, and its strength when white */
uniform vec2 screen;          /* size in pixels */
uniform float pixelRatio;
uniform float time;           /* seconds */
uniform float sway;           /* slow drift of the market line */
uniform vec2 tilt;            /* the logo's two pieces shift apart a little with the pointer */
uniform vec2 touch;           /* where the points loosen, in pixels */
uniform float touchStrength;
uniform float touchReach;     /* in pixels */
uniform float loosen, apart, squeeze, rise;   /* how far each stage has gone, 0 to 1 */
uniform float level;          /* top edge of the violet screen, in pixels from the top */
uniform vec3 win;             /* the clear window: left, right, softness of its edges */
uniform vec2 market;          /* the market line: center and wave height, in screen heights */
uniform vec2 spread;          /* how far noise reaches up and down, in screen heights */
uniform vec3 logoStart, logoEnd;   /* the two logos: center x, center y, height */
uniform float pointScale;
out vec4 color;
const float FULL_TURN = 6.28318530718;

float wave(float along) {
  return .070 * sin(FULL_TURN * (1.55 * along + .012 * sway))
    + .036 * sin(FULL_TURN * (3.7 * along - .010 * sway) + 1.)
    + .012 * sin(FULL_TURN * (7.9 * along + .008 * sway));
}
/* starts and stops with no jolt in speed or in acceleration */
float glide(float share) {
  share = clamp(share, 0., 1.);
  return share * share * share * (share * (share * 6. - 15.) + 10.);
}
float marketLine(float along) { return market.x + market.y * wave(along); }

void main() {
  float along = point.x, noise = point.y, chance = point.z;
  float chanceA = fract(chance * 91.7), chanceB = fract(chance * 37.3), chanceC = fract(chance * 13.1);
  vec2 shift = tilt * point.w;

  /* 1. the logo, loosened a little near the pointer */
  vec2 place = logoStart.xy + (logoPlace + shift) * logoStart.z;
  float nearness = 1. - smoothstep(0., 1., distance(place, touch) / touchReach);
  nearness *= nearness * touchStrength;
  float turn = FULL_TURN * chanceA + time * (.35 + .5 * chanceB) * (chanceC < .5 ? 1. : -1.);
  place += vec2(cos(turn), sin(turn)) * nearness * touchReach * (.08 + .85 * chanceB * chanceB);
  place += vec2(sin(time * 1.3 + chance * 80.), cos(time * 1.1 + chance * 130.)) * .35;
  /* the first touch of scroll shakes every point a little, and some of them a lot */
  place += vec2(cos(FULL_TURN * chanceA), sin(FULL_TURN * chanceA)) * loosen * logoStart.z
    * (.004 + .085 * chanceB * chanceB * chanceB * chanceB);

  /* 2. it comes apart: down to the height of the market first, then out along it */
  float distanceToGo = clamp(abs(along * screen.x - place.x) / (.75 * screen.x), 0., 1.);
  /* neighbors leave together, so it opens like cloth and not like static */
  float gone = clamp(apart * 1.42 - .42 * (.16 * chanceC + .56 * (1. - distanceToGo) + .28 * (logoPlace.y + .5)), 0., 1.);
  float downShare = glide(gone / .94), alongShare = glide((gone - .03) / .97);
  float x = mix(place.x, along * screen.x, alongShare);
  float cleared = win.z > .5 ? smoothstep(win.x, win.x + win.z, x) * (1. - smoothstep(win.y - win.z, win.y, x)) : 0.;
  float offLine = noise * (.55 + .45 * abs(sin(5. * along + .7))) * (noise < 0. ? spread.x : spread.y)
    + .0015 * sin(time * 1.7 + chance * 90.);
  float grain = (chanceA - .5) * 2.2;
  float y = mix(place.y, (marketLine(x / screen.x) + offLine * (1. - cleared * .99)) * screen.y + grain * cleared, downShare)
    + pow(sin(gone * 3.14159), 2.) * (chanceB - .5) * .07 * screen.y;
  place = vec2(x, y);
  float logoShare = 1. - glide(gone);
  vec3 violet = vec3(.620, .541, .922), pale = vec3(.949, .922, 1.);
  vec3 tint = mix(mix(violet, pale, cleared), mix(logoColor.rgb, violet, nearness * .7), logoShare);
  float strength = mix(mix(.85, 1., cleared), 1., logoShare);

  /* 3. the clean line draws in to the width of the logo and pours out the logo's foot below it,
     then rises and leaves the rest behind. It never drops. */
  if (squeeze > 0.) {
    vec2 target = logoEnd.xy + (logoPlace + shift) * logoEnd.z;
    float halfWidth = .3445 * logoEnd.z;
    float lineLeft = mix(0., logoEnd.x - halfWidth, squeeze), lineRight = mix(screen.x, logoEnd.x + halfWidth, squeeze);
    float lineX = mix(along * screen.x, target.x, squeeze);
    float waveHeight = market.y * mix(1., .34, squeeze) * screen.y, dip = .125 * waveHeight;
    float base = mix(mix(market.x * screen.y, logoEnd.y + .32 * logoEnd.z, squeeze), logoEnd.y - .5 * logoEnd.z - dip - 6., rise);
    float lineY = base + waveHeight * wave((lineX - lineLeft) / (lineRight - lineLeft)) + grain;
    float pour = smoothstep(0., 1., (squeeze - .25) / .75 * 1.5 - .5 * chanceB), fall = max(target.y - lineY, 0.) * pour;
    float leftLine = smoothstep(0., 26., fall);
    place = vec2(lineX, lineY + fall);
    tint = mix(pale, logoColor.rgb, leftLine);
    strength = 1.;
    logoShare = leftLine;
  }

  /* 4. below the violet edge the points turn white and settle into the solid logo that the page shows there */
  float below = place.y - level;
  tint = mix(tint, vec3(1.), smoothstep(-1., 1., below));
  strength *= 1. - smoothstep(6., 84., below);

  gl_Position = vec4(place.x / screen.x * 2. - 1., 1. - place.y / screen.y * 2., 0, 1);
  gl_PointSize = (1.5 + 2. * chance * chance)
    * mix(clamp(screen.y / 900., 1., 1.3), 1.2 * clamp((squeeze > 0. ? logoEnd.z : logoStart.z) * pointScale, .6, 1.4), logoShare) * pixelRatio;
  color = vec4(tint, strength);
}`;
  /* This one colors a point: a small soft disc. */
  const COLOR_PROGRAM = `#version 300 es
precision mediump float;
in vec4 color;
out vec4 result;
void main() {
  float strength = color.a * smoothstep(.5, .32, length(gl_PointCoord - .5));
  if (strength < .01) discard;
  result = vec4(color.rgb, strength);
}`;

  /* ---- Where each point belongs ----
     An even scatter over the logo's faces. Left to right order is the same in the logo and in
     the market, so the logo is pulled open into prices and nothing has to cross over. The small
     jitter keeps the scatter from lining up into stripes. */
  const NUMBERS_PER_POINT = 10;
  /** @returns {Float32Array} ten numbers for each point, in the order POINT_PROGRAM reads them */
  const makePoints = () => {
    const random = seededRandom(11);
    const strengthWhenWhite = [.55, .55, .8, .8, 1, .42, .68, .96];   // one for each logo shape
    const faces = LOGO_SHAPES.map(([corners, color], index) => ({
      corners: corners.split(' ').map((corner) => corner.split(',').map(Number)),
      color: [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16) / 255),
      strength: strengthWhenWhite[index],
      piece: index < 5 ? 1 : -1,
    }));
    const isInside = (corners, x, y) => {
      let inside = false;
      for (let i = 0, j = corners.length - 1; i < corners.length; j = i, i += 1) {
        const [ax, ay] = corners[i];
        const [bx, by] = corners[j];
        if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
      }
      return inside;
    };
    const bellCurve = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(FULL_TURN * random());

    // The two long decimals step through the box so that the tries spread evenly over it.
    const points = [];
    let tries = 0;
    while (points.length < POINTS) {
      tries += 1;
      const x = 22 + ((tries * .7548776662) % 1) * 62 + (random() - .5) * .34;
      const y = 2 + ((tries * .5698402909) % 1) * 90 + (random() - .5) * .34;
      const face = faces.findLast(({ corners }) => isInside(corners, x, y));   // the last shape lies on top
      if (face) points.push({ x, y, face, order: x + (random() - .5) * 16 });
    }
    points.sort((a, b) => a.order - b.order);

    const numbers = new Float32Array(POINTS * NUMBERS_PER_POINT);
    points.forEach(({ x, y, face }, index) => numbers.set([
      (index + random()) / POINTS * 1.01 - .005, clamp(bellCurve() / 2.6, -1, 1), random(), face.piece,
      (x - 53) / 90, (y - 47) / 90,
      ...face.color, face.strength,
    ], index * NUMBERS_PER_POINT));
    return numbers;
  };
  const pointNumbers = makePoints();

  /* ---- Getting the graphics card ready ---- */
  let program = null;
  const settings = new Map();   // where the program keeps each setting
  /** Give the program one setting. @param {string} name @param {...number} values */
  const set = (name, ...values) => {
    if (!settings.has(name)) settings.set(name, gl.getUniformLocation(program, name));
    gl[`uniform${values.length}f`](settings.get(name), ...values);
  };
  /** @returns {boolean} false when the graphics card refused the program */
  const preparePoints = () => {
    settings.clear();
    program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, POINT_PROGRAM], [gl.FRAGMENT_SHADER, COLOR_PROGRAM]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        console.error('The opening keeps its still picture:', gl.getShaderInfoLog(shader));
        return false;
      }
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error('The opening keeps its still picture:', gl.getProgramInfoLog(program));
      return false;
    }
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, pointNumbers, gl.STATIC_DRAW);
    const bytes = Float32Array.BYTES_PER_ELEMENT;
    let start = 0;
    for (const [name, size] of [['point', 4], ['logoPlace', 2], ['logoColor', 4]]) {
      const input = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(input);
      gl.vertexAttribPointer(input, size, gl.FLOAT, false, NUMBERS_PER_POINT * bytes, start * bytes);
      start += size;
    }
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    return true;
  };
  if (!preparePoints()) return;

  /* ---- Pinned, reduced or still ---- */
  let hasPoints = true;
  let isPinned = false;
  let isReduced = false;   // reduced motion on a screen tall enough for two still pictures
  /** Sizes and places in pixels, and shares of the screen's height for the market.
      @type {{ isWide: boolean, marketTop: number, marketBottom: number, marketCenter: number, waveHeight: number,
        noiseUp: number, noiseDown: number, halfWindow: number, logoStart: number[], logoEnd: number[],
        statementTop: number, textStart: number, headerLogoTop: number, headerLogoHeight: number } | null} */
  let layout = null;
  let measuredAt = '';   // the screen size that `layout` was measured for; empty means measure again
  const measureAgain = () => { measuredAt = ''; Parallax.redraw(); };

  const scriptStyled = [words, pictureNote, scrollHint, statement, statementText, statementLogo, colorLogo, whiteLogo];
  /* The height of the screen while a phone's toolbar shows. The toolbar shrinks as the visitor
     scrolls, so deciding by the current height could switch layouts in the middle of the story. */
  const screenRuler = document.createElement('div');
  screenRuler.style.cssText = 'position: absolute; top: 0; width: 0; visibility: hidden; height: 100vh; height: 100svh';
  opening.append(screenRuler);

  const spoken = Parallax.spokenWords(opening);
  const firstWords = [...words.querySelectorAll('h1, .intro-text')];
  const lastWords = [...statementText.querySelectorAll('h2, p')];
  const placeSpokenWords = () => {
    const screenHeight = screenRuler.offsetHeight;
    spoken.place([
      ...firstWords.map((part) => ({ words: part, at: 0, isFirst: true })),
      ...lastWords.map((part) => ({ words: part, at: opening.offsetHeight - screenHeight })),
    ], screenHeight);
  };

  /** Pick the version of the opening that suits the screen and the visitor. Runs again when either changes. */
  const chooseMode = () => {
    const isTallEnough = screenRuler.offsetHeight >= SHORTEST_PINNED;
    isPinned = hasPoints && isTallEnough && !reducedMotion.matches;
    isReduced = hasPoints && isTallEnough && reducedMotion.matches;
    opening.classList.toggle('has-points', hasPoints);
    opening.classList.toggle('is-pinned', isPinned);
    opening.classList.toggle('is-reduced', isReduced);
    document.documentElement.classList.toggle('opening-is-pinned', isPinned);
    // When pinned, the canvas lies over the violet screen too, so the logo can cross its edge.
    const canvasHome = isPinned ? pinnedArea : firstScreen;
    if (canvas.parentElement !== canvasHome) canvasHome.append(canvas);
    if (!isPinned) {
      header.classList.remove('is-over-violet');
      for (const element of scriptStyled) element.removeAttribute('style');
      for (const piece of [logoFront, logoBack]) piece.removeAttribute('transform');
    }
    if (isPinned) placeSpokenWords(); else spoken.remove();
    measureAgain();
  };
  chooseMode();
  reducedMotion.addEventListener('change', chooseMode);
  window.addEventListener('resize', chooseMode);
  // Measure again as each font arrives. On a slow connection the headline's own font can come seconds before the others.
  document.fonts?.forEach((font) => font.loaded.then(measureAgain, () => {}));

  /* A browser can take WebGL away, for example from a tab in the background on an iPhone.
     It usually gives it back, so wait a moment before settling for the still picture. */
  let restoreTimer = 0;
  const waitForPoints = () => {
    window.clearTimeout(restoreTimer);
    if (document.hidden || !hasPoints) return;
    restoreTimer = window.setTimeout(() => {
      console.warn('The opening shows its still picture: the browser took WebGL away and did not give it back.');
      hasPoints = false;
      chooseMode();
    }, RESTORE_WAIT_MS);
  };
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();   // asks the browser to give it back
    waitForPoints();
  });
  canvas.addEventListener('webglcontextrestored', () => {
    window.clearTimeout(restoreTimer);
    if (!hasPoints) return;   // the page already changed to the still picture; do not move it again
    hasPoints = preparePoints();
    chooseMode();
  });
  document.addEventListener('visibilitychange', () => { if (gl.isContextLost()) waitForPoints(); });

  /* ---- Where things sit ----
     The logo and the market both go below the words, whatever size those are. */
  /** Fills in `layout`. @param {number} width @param {number} height of the first screen, in pixels */
  const measure = (width, height) => {
    const isWide = width > WIDE_FROM;
    const isPhone = width <= PHONE_UP_TO;

    title.style.fontSize = '';
    if (isWide && (isPinned || isReduced)) {   // make the headline exactly as wide as the page
      const size = parseFloat(getComputedStyle(title).fontSize);
      title.style.fontSize = `${Math.min(128, size * words.clientWidth / (headline.offsetWidth - .075 * size))}px`;
    }

    const wordsEnd = words.offsetTop + words.offsetHeight;
    const fold = isReduced ? height / REDUCED_SCREENS : height;
    const logoFoot = fold - (isPinned ? (isWide ? 40 : 84) : 52);

    // The market
    const marketBottom = Math.min(isReduced ? height : .925 * height, pictureNote.offsetTop - 20);
    const marketTop = isReduced   // then the market lies under the first logo
      ? fold + 24
      : Math.min(Math.max(wordsEnd + 30, isPinned ? .44 * height : 0), marketBottom - .2 * height);
    const room = (marketBottom - marketTop - 26) / height;
    const shape = isPhone   // of the market, in screen heights: waves, noise, resting place, and all of it together
      ? { wave: .75, up: .12, down: .12, middle: .5, full: .417 }
      : { wave: 1, up: .12, down: .135, middle: .4828, full: .493 };
    const scale = Math.min(1, room / shape.full);

    // The first logo
    const logoTop = isWide ? title.offsetTop + words.offsetTop + title.offsetHeight + 38 : wordsEnd + 26;
    const logoHeight = Math.min(logoFoot - logoTop, .68 * fold, width * 1.1);
    const screenHeight = window.innerHeight;
    const isBesideWords = !isPinned && !isReduced && width > screenHeight;   // a phone on its side, or a short window
    const logoStart = isBesideWords
      ? [width * .81, 100 + (screenHeight - 124) / 2, Math.min(screenHeight - 124, width * .42)]
      : [width * (isWide ? .74 : .5), isWide ? logoTop + logoHeight / 2 : (logoTop + logoFoot) / 2, logoHeight];

    // The logo in the violet statement
    const statementTop = statementText.offsetTop;
    const isAbove = logoAboveStatement.matches;
    const endHeight = isAbove ? Math.min(.4 * height, statementTop - HEADER_HEIGHT - 56) : .64 * height;
    const logoEnd = isAbove
      ? [width * .5, HEADER_HEIGHT + (statementTop - HEADER_HEIGHT) / 2 + 4, endHeight]
      : [width * .74, .52 * height, endHeight];

    layout = {
      isWide,
      marketTop,
      marketBottom,
      marketCenter: (marketTop + 26 + marketBottom) / 2 / height + (shape.middle - .5) * room,
      waveHeight: shape.wave * scale,
      noiseUp: shape.up * scale,
      noiseDown: shape.down * scale,
      halfWindow: width * (isPhone ? .27 : .13),
      logoStart,
      logoEnd,
      statementTop,
      textStart: words.offsetLeft + parseFloat(getComputedStyle(words).paddingLeft),
      headerLogoTop: colorLogo.getBoundingClientRect().top - firstScreen.getBoundingClientRect().top,
      headerLogoHeight: colorLogo.offsetHeight,
    };
    if (isPinned) {
      statementLogo.style.cssText = `left:${logoEnd[0]}px;top:${logoEnd[1]}px;bottom:auto;height:${endHeight}px;translate:-50% -50%`;
    }
  };

  /* ---- Touch ----
     A sideways drag or a tap moves the window and loosens the logo. Up and down stays ordinary scrolling. */
  const TAP_DISTANCE = 8;        // pixels
  const TOUCH_LASTS_MS = 3000;
  const finger = { x: 0, y: 0, startX: 0, startY: 0, isDown: false, isDragging: false, activeUntil: 0 };
  const placeFinger = (event) => {
    finger.x = event.clientX;
    finger.y = event.clientY;
    finger.activeUntil = performance.now() + TOUCH_LASTS_MS;
  };
  const onTouch = (type, act) => pinnedArea.addEventListener(type, (event) => {
    if (event.pointerType === 'touch' && !event.target.closest('a')) act(event);
  }, { passive: true });
  onTouch('pointerdown', (event) => {
    finger.startX = event.clientX;
    finger.startY = event.clientY;
    finger.isDown = true;
    finger.isDragging = false;
  });
  onTouch('pointermove', (event) => {
    if (!finger.isDown) return;
    const sideways = Math.abs(event.clientX - finger.startX);
    if (sideways > TAP_DISTANCE && sideways > Math.abs(event.clientY - finger.startY)) finger.isDragging = true;
    if (finger.isDragging) placeFinger(event);
  });
  onTouch('pointerup', (event) => {
    const moved = Math.hypot(event.clientX - finger.startX, event.clientY - finger.startY);
    if (finger.isDragging || moved < TAP_DISTANCE) placeFinger(event);
    finger.isDown = false;
    finger.isDragging = false;
  });
  onTouch('pointercancel', () => {
    finger.isDown = false;
    finger.isDragging = false;
    finger.activeUntil = 0;
  });

  /* ---- One frame ---- */
  const pixels = (value) => `${value.toFixed(1)}px`;
  let touch = null;         // where the points loosen: { x, y }
  let touchStrength = 0;    // 0 when it wanders by itself, 1 when the visitor leads it
  let tilt = [0, 0];
  let windowX = null;       // where the visitor's pointer has taken the window
  let windowHeld = 0;       // 0 when the window follows the scroll, 1 when it follows the pointer
  let scrolledAt = { story: 0, x: 0, y: 0 };   // where the pointer rested when the page last scrolled

  /* `frame` is the Frame that shared/animation.js describes. `story` is how far the story has gone,
     `time` is in seconds, and `visitor` is what findVisitor returns. */
  /** Where the visitor is pointing over the drawing, or null.
      @param {Frame} frame @param {DOMRect} box of the first screen @param {number} height
      @returns {{ x: number, y: number, screenX: number, screenY: number } | null} */
  const findVisitor = (frame, box, height) => {
    const isFinger = performance.now() < finger.activeUntil;
    const source = isFinger ? finger : pointer;
    const x = source.x - box.left;
    const y = source.y - box.top;
    const isThere = !frame.still && (isFinger || pointer.active) && y > HEADER_HEIGHT && y < height && source.y > 0;
    return isThere ? { x, y, screenX: source.x, screenY: source.y, isFinger } : null;
  };

  /** Loosened points: around the pointer, or a small spot wandering over the logo by itself.
      @param {Frame} frame @param {object | null} visitor @param {number} time */
  const moveTouch = (frame, visitor, time) => {
    const [logoX, logoY, logoHeight] = layout.logoStart;
    const wanderX = logoX + logoHeight * .3 * Math.sin(time * .31 + .9);
    const wanderY = logoY - logoHeight * .36 * Math.cos(time * .23);
    touch ??= { x: wanderX, y: wanderY };
    touchStrength += ((visitor ? 1 : 0) - touchStrength) * frame.ease(3);
    touch.x += ((visitor ? visitor.x : wanderX) - touch.x) * frame.ease(visitor ? 9 : 2);
    touch.y += ((visitor ? visitor.y : wanderY) - touch.y) * frame.ease(visitor ? 9 : 2);
    const tiltX = visitor ? (visitor.screenX / window.innerWidth * 2 - 1) * .012 : 0;
    const tiltY = visitor ? (visitor.screenY / window.innerHeight * 2 - 1) * .005 : 0;
    tilt = [tilt[0] + (tiltX - tilt[0]) * frame.ease(4), tilt[1] + (tiltY - tilt[1]) * frame.ease(4)];
  };

  const POINTER_LEADS_AFTER = 4;   // pixels
  /** Whether the visitor moved the pointer since the page last scrolled. A pointer that only rests on the market must not
      hold the window: then scrolling would move nothing for almost half a screen. A finger never rests there: it counts only
      for a moment after a tap or a sideways drag, so it always leads.
      @param {object | null} visitor @param {number} story @returns {boolean} */
  const isPointerLeading = (visitor, story) => {
    if (!visitor) return false;
    if (visitor.isFinger) return true;
    if (story !== scrolledAt.story) scrolledAt = { story, x: visitor.screenX, y: visitor.screenY };
    return Math.hypot(visitor.screenX - scrolledAt.x, visitor.screenY - scrolledAt.y) > POINTER_LEADS_AFTER;
  };

  /** The clear window: it crosses the market as you scroll, or goes where the visitor moves the pointer.
      @param {Frame} frame @param {object | null} visitor @param {number} story @param {number} time @param {number} width
      @returns {number[]} its left side, right side and softness, in pixels */
  const moveWindow = (frame, visitor, story, time, width) => {
    const { halfWindow, marketTop, marketBottom, textStart } = layout;
    const lowest = Math.min(halfWindow + (width > PHONE_UP_TO ? 24 : 0), width / 2);
    const highest = width - lowest;
    const appeared = frame.still ? 1 : softShareOf(story, STAGES.windowAppears);
    const opened = frame.still ? 0 : evenShareOf(story, STAGES.windowOpens);
    const byScroll = frame.still
      ? .62 * width
      : clamp(width * mix(.30, .68, softShareOf(story, STAGES.windowDrifts)) + .012 * width * Math.sin(time * .6), lowest, highest);
    const isLed = isPointerLeading(visitor, story);
    windowX ??= byScroll;
    windowX += ((isLed ? clamp(visitor.x, lowest, highest) : byScroll) - windowX) * frame.ease(isLed ? 7 : 2.2);
    windowHeld = clamp(windowHeld + (isLed ? 1 : -1) * frame.deltaSeconds / .7);

    const center = mix(byScroll, windowX, smoothStep(0, 1, windowHeld));
    const half = halfWindow * appeared;
    const pastScreen = halfWindow * .45 + 40;
    const left = mix(center - half, -pastScreen, opened);
    const right = mix(center + half, width + pastScreen, opened);
    const softness = mix(half, halfWindow, opened) * .42;

    const edgeOpacity = .75 * (appeared * (1 - smoothStep(.5, 1, opened)));
    for (const [edge, x] of [[leftEdge, left], [rightEdge, right]]) {
      edge.style.opacity = edgeOpacity;
      edge.style.height = pixels(marketBottom - marketTop + 8);
      edge.style.transform = `translate(${pixels(x)},${pixels(marketTop)})`;
    }
    const labelOpacity = smoothStep(.5, 1, appeared) * (1 - smoothStep(.5, 1, opened));
    const labelTop = pixels(marketTop + 3);
    signalLabel.style.opacity = labelOpacity;
    signalLabel.style.transform = `translate(${pixels(Math.max(textStart, left + 14))},${labelTop})`;
    noiseLabel.style.opacity = labelOpacity * smoothStep(textStart + 44, textStart + 66, left) * (1 - smoothStep(0, .6, opened));
    noiseLabel.style.transform = `translate(${pixels(left - 14 - noiseLabel.offsetWidth)},${labelTop})`;
    return [left, right, appeared > 0 ? Math.max(softness, .6) : 0];
  };

  /** Violet: one straight edge that comes up from the foot of the screen and brings the statement with it.
      @param {number} story @param {number} height @returns {number} the edge, in pixels from the top */
  const moveStatement = (story, height) => {
    const { isWide, statementTop, headerLogoTop, headerLogoHeight } = layout;
    const level = mix(height + 4, -4, evenShareOf(story, isWide ? STAGES.violet : STAGES.violetNarrow));
    statement.style.clipPath = `inset(${pixels(clamp(level, 0, height))} 0 0 0)`;
    // The statement rides up just under the edge and eases to a stop at its place, so the edge never cuts a letter.
    const toGo = (level + 36 - statementTop) / 26;
    statementText.style.transform = `translateY(${pixels(26 * (toGo > 20 ? toGo : Math.log1p(Math.exp(toGo))))})`;
    const [tiltX, tiltY] = tilt;
    logoFront.setAttribute('transform', `translate(${(tiltX * 90).toFixed(2)} ${(tiltY * 90).toFixed(2)})`);
    logoBack.setAttribute('transform', `translate(${(-tiltX * 90).toFixed(2)} ${(-tiltY * 90).toFixed(2)})`);

    // The header's logo turns white from its foot up, where the edge passes behind it.
    const cut = clamp(level - headerLogoTop, 0, headerLogoHeight);
    whiteLogo.style.clipPath = `inset(${pixels(cut)} 0 0 0)`;
    colorLogo.style.clipPath = `inset(0 0 ${pixels(headerLogoHeight - cut)} 0)`;
    header.classList.toggle('is-over-violet', level < HEADER_HEIGHT / 2);
    return level;
  };

  /** The headline, the hint and the note. @param {number} story */
  const moveWords = (story) => {
    const left = softShareOf(story, layout.isWide ? STAGES.wordsLeave : STAGES.wordsLeaveNarrow);
    words.style.opacity = 1 - left;
    words.style.transform = `translateY(${pixels(-18 * left)})`;
    words.style.visibility = left >= 1 ? 'hidden' : '';   // so the hidden buttons cannot be reached with Tab
    scrollHint.style.opacity = 1 - softShareOf(story, STAGES.hintLeaves);
    pictureNote.style.opacity = softShareOf(story, STAGES.noteAppears) * (1 - softShareOf(story, STAGES.noteLeaves));
  };

  /** @param {Frame} frame @param {number} story @param {number} time @param {number} width @param {number} height
      @param {number[]} clearWindow from moveWindow @param {number} level from moveStatement */
  const drawPoints = (frame, story, time, width, height, clearWindow, level) => {
    const { pixelRatio } = frame;
    Parallax.fitCanvas(canvas, pixelRatio);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.SCISSOR_TEST);   // nothing is ever drawn behind the header
    gl.scissor(0, 0, canvas.width, Math.max(0, canvas.height - Math.round(HEADER_HEIGHT * pixelRatio)));

    set('screen', width, height);
    set('pixelRatio', pixelRatio);
    set('time', time);
    set('sway', 2.6 * Math.sin(time * .25));
    set('tilt', ...tilt);
    set('touch', touch.x, touch.y);
    set('touchStrength', mix(.42, 1, touchStrength));
    set('touchReach', layout.logoStart[2] * mix(.2, .3, touchStrength));
    set('loosen', Math.sin(shareOf(story, STAGES.loosen) * Math.PI / 2));
    set('apart', shareOf(story, STAGES.apart));
    set('squeeze', evenShareOf(story, STAGES.squeeze));
    set('rise', evenShareOf(story, STAGES.rise));
    set('level', level);
    set('win', ...clearWindow);
    set('market', layout.marketCenter, layout.waveHeight);
    set('spread', layout.noiseUp, layout.noiseDown);
    set('logoStart', ...layout.logoStart);
    set('logoEnd', ...layout.logoEnd);
    set('pointScale', Math.sqrt(21000 / POINTS) / 560);
    gl.drawArrays(gl.POINTS, 0, POINTS);
    if (frame.still) {   // reduced motion: the logo stands in the first screen, and the market is a second still below it
      set('apart', 1);
      set('loosen', 0);
      gl.drawArrays(gl.POINTS, 0, POINTS);
    }
  };

  Parallax.onFrame(opening, (frame) => {
    if (!hasPoints) return;
    const width = firstScreen.clientWidth;
    const height = firstScreen.clientHeight;
    const size = `${width}x${height}`;
    if (size !== measuredAt) {
      measuredAt = size;
      measure(width, height);
    }
    const box = firstScreen.getBoundingClientRect();
    const time = frame.still ? 0 : frame.seconds;
    // How far the story has gone. Unpinned, it runs until the market has reached the top of the screen.
    let story = 0;
    if (!frame.still) {
      story = isPinned
        ? frame.progress * (layout.isWide ? STORY_LENGTH.wide : STORY_LENGTH.narrow)
        : UNPINNED_LENGTH * clamp(-box.top / (layout.marketTop - 10));
    }

    const visitor = findVisitor(frame, box, height);
    moveTouch(frame, visitor, time);
    const clearWindow = moveWindow(frame, visitor, story, time, width);
    let level = height + 99;   // off the screen
    if (isPinned) {
      level = moveStatement(story, height);
      moveWords(story);
    }
    drawPoints(frame, story, time, width, height, clearWindow, level);
  });
})();
