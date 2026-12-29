/* The closing sequence: the candlesticks, the pods and the contact section, which play as one.

   One day's prices become a quarter of candlesticks, those split into three pods, and their pieces build
   the logo. There are always 63 pieces, so nothing appears or disappears where one section takes over from
   the last. This file holds what the three share:

     1. Pieces     one bar, block or dot, and how to draw it
     2. Layout     the sizes that all three pictures agree on
     3. Scenes     which section shows, and drawing it
     4. Changes    a new window size, a turned phone, reduced motion

   Each section adds itself with Parallax.closingSequence.addScene. shared/animation.js explains the loop. */
(() => {
  'use strict';

  const { clamp, mix, onFrame, redraw, fitCanvas, reducedMotion } = Parallax;

  /* ==== 1. Pieces ==== */
  const PIECES = 63;
  const COLORS = { ink: '#17151c', soft: '#5f5c69', violet: '#6c4fd6', paper: '#fbfafc' };   // as in .theme-light

  /** Slow at both ends and quick in the middle. @param {number} share @returns {number} 0 to 1 */
  const glide = (share) => {
    const t = clamp(share);
    return t * t * t * (t * (t * 6 - 15) + 10);
  };

  /**
   * One piece of a picture, in pixels.
   * @typedef {object} Piece
   * @property {number} x           its middle
   * @property {number} top
   * @property {number} bottom
   * @property {number} width
   * @property {number} roundness   0 for square corners, 1 for fully round ones
   * @property {number} violet      0 for paper with a dark edge, 1 for solid violet
   * @property {number} [angle]     how far it leans, in radians
   * @property {number} [wickTop]     the thin line of a candlestick; without one, the piece's own top and bottom
   * @property {number} [wickBottom]
   */
  /** A piece on its way from one picture to the next. @param {Piece} from @param {Piece} to @param {number} share @returns {Piece} */
  const blendPieces = (from, to, share) => ({
    x: mix(from.x, to.x, share),
    top: mix(from.top, to.top, share),
    bottom: mix(from.bottom, to.bottom, share),
    width: mix(from.width, to.width, share),
    roundness: mix(from.roundness, to.roundness, share),
    violet: mix(from.violet, to.violet, share),
    angle: mix(from.angle ?? 0, to.angle ?? 0, share),
    wickTop: mix(from.wickTop ?? from.top, to.wickTop ?? to.top, share),
    wickBottom: mix(from.wickBottom ?? from.bottom, to.wickBottom ?? to.bottom, share),
  });
  /** @param {number} width of a piece @returns {number} how thick its edge is */
  const edgeWidth = (width) => clamp(width * .09, 1.15, 2);
  /** @param {CanvasRenderingContext2D} context @param {Piece} piece */
  const drawPiece = (context, piece) => {
    const { x, top, bottom, width, violet, angle = 0, wickTop = top, wickBottom = bottom } = piece;
    if (angle) {
      const middle = (top + bottom) / 2;
      context.save();
      context.translate(x, middle);
      context.rotate(angle);
      context.translate(-x, -middle);
      drawPiece(context, { ...piece, angle: 0 });
      context.restore();
      return;
    }
    const height = Math.max(1, bottom - top);
    const edge = edgeWidth(width);
    const radius = Math.min(width, height) / 2 * piece.roundness;
    const outline = (left, upper, boxWidth, boxHeight) => {
      context.beginPath();
      if (radius > .3) context.roundRect(left, upper, boxWidth, boxHeight, radius);
      else context.rect(left, upper, boxWidth, boxHeight);
    };
    if (wickTop < top - .5 || wickBottom > bottom + .5) {
      context.strokeStyle = violet > .5 ? COLORS.violet : COLORS.ink;
      context.lineWidth = edge;
      context.beginPath();
      context.moveTo(x, wickTop);
      context.lineTo(x, wickBottom);
      context.stroke();
    }
    if (violet < 1) {
      outline(x - width / 2 + edge / 2, top + edge / 2, Math.max(.5, width - edge), Math.max(.5, height - edge));
      context.fillStyle = COLORS.paper;
      context.fill();
      context.globalAlpha = 1 - violet;
      context.strokeStyle = COLORS.ink;
      context.lineWidth = edge;
      context.stroke();
    }
    if (violet > 0) {
      context.globalAlpha = violet;
      outline(x - width / 2, top, width, height);
      context.fillStyle = COLORS.violet;
      context.fill();
    }
    context.globalAlpha = 1;
  };

  /* ==== 2. Layout ==== */
  const NARROW_UP_TO = 700;                             // pixels; matches the three sections' styles
  const SHORTEST_PINNED = { wide: 540, narrow: 620 };   // pixels, as in "How it works"; a shorter screen shows the still pictures

  /* Follows the page's margins, and the height of the screen while a phone's toolbar shows. That toolbar shrinks as
     the visitor scrolls, so counting in the current height would move the story by itself. */
  const screenRuler = document.createElement('div');
  screenRuler.className = 'page-margin';
  screenRuler.style.cssText = 'position: absolute; top: 0; left: 0; width: 100%; visibility: hidden; pointer-events: none; height: 100vh; height: 100svh';

  /**
   * The sizes that the three pictures share, in pixels.
   * @typedef {object} Layout
   * @property {number} width          of the picture
   * @property {number} screenHeight
   * @property {boolean} isNarrow      phones: the pods stand one under the other
   * @property {number} margin         at both sides of the page
   * @property {number} pageWidth      between the margins, at most 1280
   * @property {number} columnGap      between the three groups
   * @property {number} columnWidth
   * @property {number} headingFoot    where the words above the pods end; pods.js measures it
   */
  /** @returns {Layout} */
  const measureScreen = () => {
    const width = screenRuler.clientWidth;
    const isNarrow = width <= NARROW_UP_TO;
    const margin = parseFloat(getComputedStyle(screenRuler).paddingLeft);
    const pageWidth = Math.min(1280, width - 2 * margin);
    const columnGap = isNarrow ? 26 : Math.min(120, width * .08);
    return {
      width, screenHeight: screenRuler.clientHeight, isNarrow, margin, pageWidth, columnGap,
      columnWidth: (pageWidth - 2 * columnGap) / 3, headingFoot: 0,
    };
  };

  /* ==== 3. Scenes ==== */
  /**
   * What a scene is told when it draws.
   * @typedef {object} Moment
   * @property {number} story       screens scrolled since the section reached the top of the screen
   * @property {number} seconds     a running clock for movement that does not follow the scroll; 0 in a still picture
   * @property {boolean} isPinned   false when the page scrolls past the picture, with all its words beside it
   * @property {boolean} isMoving   false for the finished, still picture
   * @property {number} width       of the picture, in pixels
   * @property {number} height      of the picture, in pixels
   * @property {Layout} layout
   * @property {(speed: number) => number} ease  see Frame in animation.js
   */
  /**
   * @typedef {object} Scene
   * @property {HTMLElement} section
   * @property {number} length       of its story, in screens
   * @property {number} restsAt      a place in its story with a finished picture and all its words
   * @property {number} [startsAt]   where its story starts on a short screen; 0 unless given
   * @property {{ words: Element, at: number, isFirst?: boolean }[]} spoken  its words and where in its story they show; see spoken-words.js
   * @property {(context: CanvasRenderingContext2D, moment: Moment) => void} draw
   * @property {(layout: Layout) => void} [measure]  places its words
   * @property {() => void} [clear]  takes away every style the script gave its words
   */
  /** In page order. @type {(Scene & { canvas: HTMLCanvasElement, context: CanvasRenderingContext2D, drawnFor: string,
        shareDrawn: ReturnType<typeof Parallax.drawnByClimbing>, copies: ReturnType<typeof Parallax.spokenWords> })[]} */
  const scenes = [];
  let layout = null;
  let mode = 'plain';        // 'pinned', 'still', or 'plain': only the words, as without scripts
  let hasFailed = false;

  const QUICKEST_PICTURE = 2.4;   // seconds, on a short screen, where each picture draws itself as it comes up

  /** How far a scene's story is, in screens. @param {number} top of its section @param {number} [scrollLag] @returns {number} */
  const storyAt = (top, scrollLag = 0) => -(top + scrollLag) / layout.screenHeight;

  /** Add a section, in page order. Its picture starts with the others, once the page has loaded. @param {Scene} scene */
  const addScene = (scene) => {
    const { section, length, restsAt } = scene;
    const canvas = section.querySelector('canvas');
    scenes.push({
      ...scene, canvas, context: canvas.getContext('2d'), drawnFor: '',
      shareDrawn: Parallax.drawnByClimbing(QUICKEST_PICTURE), copies: Parallax.spokenWords(section),
    });
    section.style.setProperty('--story-length', length);
    section.style.setProperty('--rests-at', restsAt);
  };

  const drawScene = (scene, story, { pixelRatio, ease, still }) => {
    const { canvas, context } = scene;
    const isPinned = mode === 'pinned';
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (still) {   // a still picture needs drawing only once for each size
      const size = `${width}x${height}x${pixelRatio}`;
      if (size === scene.drawnFor) return;
      scene.drawnFor = size;
    }
    fitCanvas(canvas, pixelRatio);
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    context.clearRect(0, 0, width, height);
    context.save();      // so each picture starts with the browser's own line styles, and joins the last one exactly
    scene.draw(context, { story, seconds: still ? 0 : performance.now() / 1000, isPinned, isMoving: !still, width, height, layout, ease });
    context.restore();
  };

  /* Where the reader is, for a change of screen: which section, how far its story was while pinned, and which
     part of the section is at the middle of the screen while still. */
  let place = { index: 0, story: null, share: 0 };

  /** @param {Frame} frame */
  const playScenes = (frame) => {
    const { screenHeight } = layout;
    const boxes = scenes.map(({ section }) => section.getBoundingClientRect());
    const isOnScreen = ({ top, bottom }) => bottom > 0 && top < frame.height;
    if (mode === 'still') {
      const index = Math.max(0, boxes.findLastIndex(({ top }) => top <= screenHeight / 2));
      place = { index, story: index === place.index ? place.story : null, share: (screenHeight / 2 - boxes[index].top) / boxes[index].height };
      scenes.forEach((scene, i) => {
        const { canvas, startsAt = 0, restsAt, shareDrawn } = scene;
        const share = frame.still ? 1 : shareDrawn(canvas.getBoundingClientRect(), frame);
        if (isOnScreen(boxes[i])) drawScene(scene, mix(startsAt, restsAt, share), frame);
      });
      return;
    }
    /* Exactly one section shows. They change places when the drawing gets there, not the page, because a fast
       scroll is ahead of the drawing for a moment. Meanwhile the picture is held on the screen. */
    const stories = boxes.map(({ top }) => storyAt(top, frame.scrollLag));
    const live = Math.max(0, stories.findLastIndex((story) => story > 0));
    const index = Math.max(0, boxes.findLastIndex(({ top }) => top <= 0));
    place = { index, story: storyAt(boxes[index].top), share: 0 };
    scenes.forEach((scene, i) => {
      const isBeforeStart = i > 0 && boxes[i].top > 0;
      const isPastEnd = i < scenes.length - 1 && boxes[i].bottom < screenHeight;
      scene.section.classList.toggle('is-live', i === live);
      scene.section.classList.toggle('is-held', i === live && (isBeforeStart || isPastEnd));
    });
    if (isOnScreen(boxes[live]) || scenes[live].section.classList.contains('is-held')) drawScene(scenes[live], stories[live], frame);
  };

  /* ==== 4. Changes ==== */
  const measure = () => {
    layout = measureScreen();
    for (const scene of scenes) {
      scene.drawnFor = '';
      scene.measure?.(layout);
      const { screenHeight } = layout;
      if (mode === 'pinned') scene.copies.place(scene.spoken.map((part) => ({ ...part, at: part.at * screenHeight })), screenHeight);
    }
    redraw();
  };
  const useMode = (newMode) => {
    mode = newMode;
    for (const { section, clear, copies } of scenes) {
      if (mode !== 'pinned') copies.remove();
      section.classList.remove('is-live', 'is-held');
      section.classList.toggle('is-pinned', mode === 'pinned');
      section.classList.toggle('is-still', mode === 'still');
      clear?.();
    }
    if (mode !== 'plain') measure();
  };
  /** Do some of the work. If it fails, show the plain sections: words that wait to appear would stay hidden. @param {() => void} work */
  const orShowWords = (work) => {
    try {
      work();
    } catch (error) {
      hasFailed = true;
      useMode('plain');
      throw error;
    }
  };
  const modeForScreen = () => {
    const shortest = screenRuler.clientWidth > NARROW_UP_TO ? SHORTEST_PINNED.wide : SHORTEST_PINNED.narrow;
    return !reducedMotion.matches && screenRuler.clientHeight >= shortest ? 'pinned' : 'still';
  };

  const screenSize = () => `${screenRuler.clientWidth}x${screenRuler.clientHeight}`;
  let measuredFor = '';
  /* The sections at the middle of the screen. During a resize this still says where the visitor was before the
     sections above changed their height; how-it-works.js explains why. */
  const sectionsBeingRead = new Set();
  const readingWatcher = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting) sectionsBeingRead.add(target); else sectionsBeingRead.delete(target);
    }
  }, { rootMargin: '-50% 0px' });

  /** Someone reading a picture stays at that picture. @param {typeof place} before @param {boolean} wasPinned */
  const keepPlace = ({ index, story, share }, wasPinned) => {
    const { section, restsAt } = scenes[index];
    const { screenHeight } = layout;
    const box = section.getBoundingClientRect();
    let wanted;      // for the section's top, in pixels from the top of the screen
    if (mode === 'pinned') wanted = -(story ?? restsAt) * screenHeight;
    else if (wasPinned) wanted = Math.max(0, -story * screenHeight);
    else wanted = screenHeight / 2 - share * box.height;
    window.scrollTo({ top: window.scrollY + box.top - wanted, behavior: 'instant' });
  };
  /** Pick the version that suits the screen and the visitor. Runs again when either changes. */
  const onChange = () => {
    if (hasFailed) return;
    const newMode = modeForScreen();
    if (newMode === mode && screenSize() === measuredFor) return;   // a phone's toolbar that shrinks is not a new screen
    measuredFor = screenSize();
    const before = place;
    const wasPinned = mode === 'pinned';
    const isReading = sectionsBeingRead.size > 0;
    orShowWords(() => {
      if (newMode === mode) measure(); else useMode(newMode);
      if (isReading) keepPlace(before, wasPinned);
    });
  };

  // The three sections' scripts have run by now, and the page has not yet gone to a section named in the address.
  document.addEventListener('DOMContentLoaded', () => {
    if (!scenes.length || scenes.some(({ context }) => !context)) return;   // a browser that cannot draw shows the words alone
    const main = scenes[0].section.parentElement;
    main.append(screenRuler);
    for (const { section } of scenes) readingWatcher.observe(section);
    onChange();
    // The loop follows the whole page, not one section: after a jump, a section that is off screen may still need to let go.
    onFrame(main, (frame) => { if (mode !== 'plain') orShowWords(() => playScenes(frame)); });
    window.addEventListener('resize', onChange);
    reducedMotion.addEventListener('change', onChange);
    // Words are measured in their real font, which can arrive after the first drawing.
    if (document.fonts) document.fonts.addEventListener('loadingdone', () => { if (mode !== 'plain' && screenSize() === measuredFor) orShowWords(measure); });
  });

  Parallax.closingSequence = { PIECES, COLORS, glide, blendPieces, edgeWidth, drawPiece, addScene };
})();
