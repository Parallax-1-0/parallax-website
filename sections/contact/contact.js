/* Contact: the 63 pieces of the three pods fly together and become the bricks of the logo, beside the words.

   shared/closing-sequence.js explains pieces, and how this section and the two before it play as one. */
(() => {
  'use strict';

  const section = document.getElementById('contact');
  if (!section) return;
  const pinnedArea = section.querySelector('.pinned-area');
  const words = section.querySelector('.words');

  const { clamp, mix, smoothStep, pointer, LOGO_SHAPES, closingSequence } = Parallax;
  const { PIECES, COLORS, glide, edgeWidth } = closingSequence;

  /* ---- Settings, in screens of the story ---- */
  const STORY_LENGTH = 1.3;
  const RESTS_AT = 1.18;            // where the Contact links land, with the logo finished
  const LINES_LEAVE = [.02, .16];
  const FIRST_LEAVES = .10;
  const LAST_LEAVES_AFTER = .36;    // the logo is built from its foot up
  const FLIGHT = .52;
  const WORDS_APPEAR = .74;
  const LOGO_WHOLE = [.985, 1.03];  // the bricks give way to one solid logo
  const FRONT_SHAPES = 5;           // the first five shapes of the logo are its front part
  const LOGO = { left: 22, top: 2, width: 62, height: 90 };   // the box of LOGO_SHAPES

  /* ---- The bricks ---- */
  /** @param {string} hex @returns {number[]} red, green and blue */
  const toRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const PAPER = toRgb(COLORS.paper);
  const VIOLET = toRgb(COLORS.violet);
  const mixColors = (from, to, share) => from.map((value, i) => mix(value, to[i], share));

  /** The faces of the logo as four-sided shapes: which logo shape they belong to, and their corners clockwise from the top left. */
  const FACES = [
    [4, [22, 28], [34, 28], [34, 92], [22, 92]],
    [4, [34, 80], [70, 80], [70, 92], [34, 92]],
    [7, [30, 8], [78, 8], [78, 20], [30, 20]],
    [7, [66, 20], [78, 20], [78, 72], [66, 72]],
    [0, [34, 28], [40, 22], [40, 74], [34, 80]],
    [1, [70, 80], [76, 74], [76, 86], [70, 92]],
    [2, [28, 22], [40, 22], [34, 28], [22, 28]],
    [3, [40, 74], [76, 74], [70, 80], [34, 80]],
    [5, [78, 8], [84, 2], [84, 66], [78, 72]],
    [6, [36, 2], [84, 2], [78, 8], [30, 8]],
  ].map(([shape, ...corners]) => ({ corners, color: toRgb(LOGO_SHAPES[shape][1]) }));

  const distance = ([x, y], [otherX, otherY]) => Math.hypot(otherX - x, otherY - y);
  const between = (from, to, share) => [mix(from[0], to[0], share), mix(from[1], to[1], share)];
  /** How many bricks each face gets: a share of the 63 that fits its size, and at least one. @returns {number[]} */
  const countBricks = () => {
    const sizes = FACES.map(({ corners: [a, b, c, d] }) => Math.abs((a[0] - c[0]) * (b[1] - d[1]) - (b[0] - d[0]) * (a[1] - c[1])) / 2);
    const total = sizes.reduce((sum, size) => sum + size, 0);
    const wanted = sizes.map((size) => size / total * PIECES);
    const counts = wanted.map((count) => Math.max(1, Math.floor(count)));
    const spare = () => PIECES - counts.reduce((sum, count) => sum + count, 0);
    while (spare() > 0) {
      const missing = wanted.map((count, i) => count - counts[i]);
      counts[missing.indexOf(Math.max(...missing))] += 1;
    }
    while (spare() < 0) counts[counts.indexOf(Math.max(...counts))] -= 1;
    return counts;
  };
  /** @typedef {{ corners: number[][], color: number[], middle: number[] }} Brick */
  /** The faces, cut across their longer side. @type {Brick[]} */
  const BRICKS = (() => {
    const counts = countBricks();
    return FACES.flatMap(({ corners: [a, b, c, d], color }, face) => {
      const isWide = distance(a, b) > distance(a, d);
      return Array.from({ length: counts[face] }, (_, i) => {
        const [start, end] = [i / counts[face], (i + 1) / counts[face]];
        const corners = isWide
          ? [between(a, b, start), between(a, b, end), between(d, c, end), between(d, c, start)]
          : [between(a, d, start), between(b, c, start), between(b, c, end), between(a, d, end)];
        return { corners, color, middle: [0, 1].map((axis) => corners.reduce((sum, corner) => sum + corner[axis], 0) / 4) };
      });
    });
  })();

  /* ---- Where the logo stands ---- */
  let logo = { left: 0, top: 0, scale: 1 };
  /** Which brick each piece becomes. Decided once for each layout, when the pieces are about to fly. @type {number[] | null} */
  let brickFor = null;
  // As in contact.css: on narrow screens the logo stands above the words, except on a phone on its side.
  const isStacked = window.matchMedia('(max-width: 700px) and (max-aspect-ratio: 5/4)');
  /** @param {Layout} layout */
  const measure = ({ width, pageWidth, margin }) => {
    const height = pinnedArea.clientHeight;
    brickFor = null;
    if (isStacked.matches) {
      const top = 56;
      const free = height - words.offsetHeight - Math.max(48, height * .07) - top - 44;
      logo = { scale: Math.min(free, width * 1.05) / LOGO.height, left: margin, top };
      return;
    }
    const logoHeight = Math.min(height * .66, pageWidth * (width <= 700 ? .34 : .42));   // smaller on a phone on its side, clear of the email address
    const scale = logoHeight / LOGO.height;
    logo = { scale, left: (width + pageWidth) / 2 - LOGO.width * scale - pageWidth * .04, top: (height - logoHeight) / 2 };
  };
  /** From the logo's own numbers to the screen. @param {number[]} point @returns {number[]} */
  const onScreen = ([x, y]) => [logo.left + (x - LOGO.left) * logo.scale, logo.top + (y - LOGO.top) * logo.scale];

  /** Left goes to left and right to right, so few paths cross. @param {Piece[]} pieces @returns {number[]} */
  const matchBricks = (pieces) => {
    const fromLeft = pieces.map((_, i) => i).sort((one, other) => pieces[one].x - pieces[other].x);
    const bricks = BRICKS.map((_, i) => i).sort((one, other) => BRICKS[one].middle[0] - BRICKS[other].middle[0] || BRICKS[one].middle[1] - BRICKS[other].middle[1]);
    const matches = [];
    fromLeft.forEach((piece, i) => { matches[piece] = bricks[i]; });
    return matches;
  };

  /* ---- Drawing ---- */
  /** A four-sided shape with softened corners; with the full radius a square becomes a dot.
      @param {CanvasRenderingContext2D} context @param {number[][]} corners @param {number} radius */
  const outlineShape = (context, corners, radius) => {
    context.beginPath();
    if (radius < .4) {
      corners.forEach(([x, y], i) => { if (i) context.lineTo(x, y); else context.moveTo(x, y); });
    } else {
      context.moveTo(...between(corners[0], corners[3], .5));
      corners.forEach((corner, i) => context.arcTo(...corner, ...corners[(i + 1) % 4], radius));
    }
    context.closePath();
  };
  const turned = ([x, y], angle) => [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)];

  /** One piece on its way to its brick. @param {CanvasRenderingContext2D} context @param {Piece} piece @param {number} index @param {number} story @param {number} height of the picture */
  const drawFlight = (context, piece, index, story, height) => {
    const brick = BRICKS[brickFor[index]];
    const fromFoot = 1 - (brick.middle[1] - LOGO.top) / LOGO.height;
    const flown = glide((story - FIRST_LEAVES - LAST_LEAVES_AFTER * fromFoot) / FLIGHT);
    const reshaped = glide(flown * 1.55);
    const inFlight = Math.sin(Math.PI * flown);

    const edge = edgeWidth(piece.width);
    const edgeShows = (1 - piece.violet) * (1 - smoothStep(.15, .75, flown));
    const inset = edge / 2 * edgeShows;   // a dark edge lies inside the piece, as in drawPiece
    const halfWidth = Math.max(.25, piece.width / 2 - inset);
    const halfHeight = Math.max(.25, Math.max(1, piece.bottom - piece.top) / 2 - inset);
    const target = onScreen(brick.middle);
    const lean = inFlight * (target[0] > piece.x ? .32 : -.32) * (.7 + .6 * (index * 7 % 10) / 10);
    const x = mix(piece.x, target[0], flown);
    const y = mix((piece.top + piece.bottom) / 2, target[1], flown) - inFlight * height * .05;
    const corners = [[-halfWidth, -halfHeight], [halfWidth, -halfHeight], [halfWidth, halfHeight], [-halfWidth, halfHeight]].map((corner, i) => {
      const end = onScreen(brick.corners[i]);
      const [shiftX, shiftY] = turned(between(turned(corner, piece.angle ?? 0), [end[0] - target[0], end[1] - target[1]], reshaped), lean);
      return [x + shiftX, y + shiftY];
    });

    outlineShape(context, corners, Math.min(halfWidth, halfHeight) * piece.roundness * (1 - clamp(flown * 1.6)));
    context.fillStyle = `rgb(${mixColors(mixColors(PAPER, VIOLET, piece.violet), brick.color, clamp(flown * 1.25)).map(Math.round)})`;
    context.fill();
    if (flown > .8) {   // closes the seams between settled bricks
      context.globalAlpha = smoothStep(.8, 1, flown);
      context.strokeStyle = context.fillStyle;
      context.lineWidth = .9;
      context.stroke();
    }
    if (edgeShows > .01) {
      context.globalAlpha = edgeShows;
      context.strokeStyle = COLORS.ink;
      context.lineWidth = edge;
      context.stroke();
    }
    context.globalAlpha = 1;
  };

  /* The finished logo: its two parts lie at two depths, and shift a little with the pointer. */
  let shiftX = 0;
  let shiftY = 0;
  const SHAPES = LOGO_SHAPES.map(([corners, color], i) => ({ color, isFront: i < FRONT_SHAPES, corners: corners.split(' ').map((corner) => corner.split(',').map(Number)) }));
  const BACK_TO_FRONT = [...SHAPES.filter(({ isFront }) => !isFront), ...SHAPES.filter(({ isFront }) => isFront)];
  /** @param {CanvasRenderingContext2D} context @param {number} opacity @param {Moment} moment */
  const drawLogo = (context, opacity, { isMoving, ease }) => {
    const follows = isMoving && pointer.active ? 1 : 0;
    shiftX += (pointer.fromCenterX * follows - shiftX) * ease(4);
    shiftY += (pointer.fromCenterY * follows - shiftY) * ease(4);
    context.globalAlpha = opacity;
    for (const { corners, color, isFront } of BACK_TO_FRONT) {
      const depth = (isFront ? 1 : -1) * logo.scale * .55 * opacity;
      outlineShape(context, corners.map(onScreen).map(([x, y]) => [x + shiftX * depth, y - shiftY * depth]), 0);
      context.fillStyle = color;
      context.fill();
    }
    context.globalAlpha = 1;
  };

  const GATHERED_SIZE = .6;
  /** On a short screen the words already stand beside the logo. There the pieces start close together where the logo will
      be, so none flies across the words. @param {Piece} piece @param {Moment} moment @returns {Piece} */
  const gatherPiece = (piece, { width, height }) => {
    const x = logo.left + clamp(piece.x / width) * LOGO.width * logo.scale;
    const middle = logo.top + clamp((piece.top + piece.bottom) / 2 / height) * LOGO.height * logo.scale;
    const half = (piece.bottom - piece.top) / 2 * GATHERED_SIZE;
    return { ...piece, x, top: middle - half, bottom: middle + half, width: piece.width * GATHERED_SIZE };
  };

  /** @param {CanvasRenderingContext2D} context @param {Moment} moment */
  const draw = (context, moment) => {
    const { story, seconds, isPinned, isMoving, height } = moment;
    words.classList.toggle('is-shown', story > WORDS_APPEAR);
    const whole = isMoving ? smoothStep(...LOGO_WHOLE, story) : 1;
    if (whole < 1) {
      const pods = closingSequence.podPieces(seconds);
      const pieces = isPinned ? pods : pods.map((piece) => gatherPiece(piece, moment));
      brickFor ??= matchBricks(pieces);
      if (isPinned) closingSequence.drawPodLines(context, 1 - smoothStep(...LINES_LEAVE, story));
      pieces.forEach((piece, i) => drawFlight(context, piece, i, story, height));
    }
    if (whole > 0) drawLogo(context, whole, moment);
  };

  // A link reached with the Tab key where the words do not show brings them into view. This asks where the page is,
  // not for is-shown, which stays from an earlier visit while the section is off screen.
  words.addEventListener('focusin', () => {
    const story = -section.getBoundingClientRect().top / pinnedArea.clientHeight;
    if (section.classList.contains('is-pinned') && story <= WORDS_APPEAR) section.scrollIntoView({ behavior: 'instant' });
  });

  const spoken = [{ words: words.querySelector('h2'), at: RESTS_AT, isFirst: true }];   // the links after it are then on the screen
  closingSequence.addScene({ section, length: STORY_LENGTH, restsAt: RESTS_AT, spoken, draw, measure, clear: () => words.classList.remove('is-shown') });
})();
