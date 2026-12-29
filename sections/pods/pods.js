/* Pods: the three groups of candlesticks become three pictures, one for each pod. Every picture is made of 21
   pieces. The arm always moves; the other two move while pointed at, and on touch screens by themselves.

     1. Robotic arm    for Frontier: it sorts blocks
     2. Price gaps     for Value macro: how far a price is from what it is worth
     3. Crowd          for Social arbitrage: something spreads among people
     4. The section    where the pictures and words stand, and when each appears

   shared/closing-sequence.js explains pieces, and how this section and its neighbors play as one. */
(() => {
  'use strict';

  const section = document.getElementById('pods');
  if (!section) return;
  const pinnedArea = section.querySelector('.pinned-area');
  const heading = section.querySelector('.heading');
  const pods = [...section.querySelectorAll('.pods li')];

  const { clamp, mix, smoothStep, closingSequence } = Parallax;
  const { PIECES, COLORS, glide, blendPieces, drawPiece } = closingSequence;

  const EACH = PIECES / 3;      // pieces in one picture
  /**
   * The space for one picture, in pixels.
   * @typedef {object} Box
   * @property {number} left
   * @property {number} bottom
   * @property {number} width
   * @property {number} height
   */

  /* ==== 1. Robotic arm ====
     Counted in units of the picture's height: x from its left edge, y up from the ground. Two violet blocks move
     among three stacks, always to the empty one. Six moves bring both home, so the motion never has to jump back. */
  const BLOCK = .12;
  const UPPER_ARM = .50;
  const FOREARM = .46;
  const SHOULDER = [.17, .29];
  const STACKS = [.50, .72, .94];     // where the stacks stand; they are 1, 2 and 3 blocks high
  const TRAVEL_HEIGHT = .76;
  const GRIP = .13;                   // from the wrist down to the middle of a held block
  const MOVE_SECONDS = 6.4;
  const RESTING_ARM = 4;              // seconds into the first move, for the still picture
  const ARM_WIDTH = 1.02;             // of the whole picture
  /** Each move: from a stack, to a stack, the block that travels, and the stack where the other one waits. */
  const MOVES = [[1, 2, 0, 0], [0, 1, 1, 2], [2, 0, 0, 1], [1, 2, 1, 0], [0, 1, 0, 2], [2, 0, 1, 1]];

  const topOfStack = (stack) => BLOCK * (stack + 1);
  /** Where the wrist, the gripper and both violet blocks are. @param {number} time in seconds */
  const armAt = (time) => {
    const movesDone = Math.floor(time / MOVE_SECONDS);
    const seconds = time - movesDone * MOVE_SECONDS;   // not time % MOVE_SECONDS, which can round to the other side of a move's end
    const move = movesDone % MOVES.length;
    const during = (start, end) => glide((seconds - start) / (end - start));
    const [from, to, moving, waitingAt] = MOVES[move];
    const lastStack = MOVES[(move + MOVES.length - 1) % MOVES.length][1];
    // Over to the block, down, close, up, across, down, open, up.
    const x = mix(mix(STACKS[lastStack], STACKS[from], during(0, 1.3)), STACKS[to], during(2.9, 4.5));
    const reachesDown = during(1.1, 2) * (1 - during(2.3, 3.1));
    const setsDown = during(4.3, 5.2) * (1 - during(5.5, 6.4));
    const y = TRAVEL_HEIGHT - reachesDown * (TRAVEL_HEIGHT - topOfStack(from) - BLOCK / 2 - GRIP) - setsDown * (TRAVEL_HEIGHT - topOfStack(to) - BLOCK / 2 - GRIP);
    const closed = during(2, 2.3) * (1 - during(5.2, 5.5));
    const onStack = (stack) => [STACKS[stack], topOfStack(stack) + BLOCK / 2];
    const blocks = [];
    if (seconds <= 2.15) blocks[moving] = onStack(from);
    else if (seconds < 5.35) blocks[moving] = [x, y - GRIP];
    else blocks[moving] = onStack(to);
    blocks[1 - moving] = onStack(waitingAt);
    return { x, y, closed, blocks };
  };

  /** @typedef {{ x: number, y: number, width: number, height: number, roundness: number, violet: number, angle?: number }} ArmPart  y is its middle */
  const part = (x, y, width, height, violet = 0) => ({ x, y, width, height, roundness: 0, violet });
  const disc = ([x, y], size, violet) => ({ x, y, width: size, height: size, roundness: 1, violet });
  const block = ([x, y], violet) => part(x, y, BLOCK * .94, BLOCK * .94, violet);
  const limb = ([fromX, fromY], [toX, toY], width) => ({
    x: (fromX + toX) / 2, y: (fromY + toY) / 2, width, height: Math.hypot(toX - fromX, toY - fromY),
    roundness: 1, violet: 0, angle: Math.atan2(toX - fromX, toY - fromY),
  });
  /** The 21 parts of the picture; later ones lie on top. @param {number} time @returns {ArmPart[]} */
  const armParts = (time) => {
    const { x, y, closed, blocks } = armAt(time);
    // The elbow is where the two halves of the arm meet: a triangle with three known sides.
    const [shoulderX, shoulderY] = SHOULDER;
    const reachX = x - shoulderX;
    const reachY = y - shoulderY;
    const reach = Math.min(UPPER_ARM + FOREARM - .002, Math.hypot(reachX, reachY));
    const along = (reach * reach + UPPER_ARM * UPPER_ARM - FOREARM * FOREARM) / (2 * reach);
    const aside = Math.sqrt(Math.max(0, UPPER_ARM * UPPER_ARM - along * along));
    const elbow = [shoulderX + (reachX * along - reachY * aside) / reach, shoulderY + (reachY * along + reachX * aside) / reach];
    const wrist = [x, y];
    const finger = BLOCK * mix(.72, .56, closed);   // from the middle of the gripper
    return [
      ...STACKS.flatMap((stackX, stack) => Array.from({ length: stack + 1 }, (_, i) => block([stackX, BLOCK * (i + .5)], 0))),
      block(blocks[0], 1), block(blocks[1], 1),
      part(shoulderX, .025, .34, .05), part(shoulderX, .16, .15, .22),
      limb(SHOULDER, elbow, .115), limb(elbow, wrist, .085),
      disc(SHOULDER, .17, 0), disc(SHOULDER, .07, 1), disc(elbow, .14, 0), disc(elbow, .055, 1), disc(wrist, .10, 0),
      part(x, y - .055, BLOCK * 1.6, .032), part(x - finger, y - .105, .026, .10), part(x + finger, y - .105, .026, .10),
      disc(wrist, .04, 1),
    ];
  };
  /** @param {Box} box @param {number} time @returns {Piece[]} */
  const drawArm = (box, time) => {
    const size = Math.min(box.height, box.width / ARM_WIDTH);
    const left = box.left + (box.width - size * ARM_WIDTH) / 2;
    return armParts(time).map(({ x, y, width, height, roundness, violet, angle = 0 }) => {
      const middle = box.bottom - y * size;
      return { x: left + x * size, top: middle - height * size / 2, bottom: middle + height * size / 2, width: width * size, roundness, violet, angle };
    });
  };
  /** Which candlestick becomes which part: left stays left, so few paths cross. @type {number[]} */
  const CANDLE_FOR_PART = (() => {
    const resting = armParts(RESTING_ARM);
    const candleFor = [];
    resting.map((_, i) => i).sort((one, other) => resting[one].x - resting[other].x).forEach((partIndex, candle) => { candleFor[partIndex] = candle; });
    return candleFor;
  })();

  /* ==== 2. Price gaps ====
     A slanted line shows what something is worth, and bars measure how far its price is from that. Below it is violet. */
  /** @param {number} share along the line, 0 to 1 @returns {number} of the picture's height */
  const worthAt = (share) => .40 + .16 * share;
  const BARS_SPAN = [.2, .88];        // no bar ever reaches below or above this part of the picture's height
  const priceAt = (share, drift) => worthAt(share) + .30 * Math.sin(share * 7.6 + .5 + drift) * (.55 + .45 * share);
  /** @param {Box} box @param {number} seconds @param {number} interest 0 to 1, how much the visitor points at it @returns {Piece[]} */
  const drawGaps = (box, seconds, interest) => Array.from({ length: EACH }, (_, i) => {
    const share = i / (EACH - 1);
    const price = priceAt(share, interest * Math.sin(seconds * .7) * .9);
    const worth = worthAt(share);
    const low = Math.min(price, worth);
    const high = Math.max(price, worth, low + .012);
    return {
      x: box.left + box.width * (i + .5) / EACH, top: box.bottom - box.height * high, bottom: box.bottom - box.height * low,
      width: box.width / EACH * .62, roundness: 0, violet: smoothStep(.004, -.004, price - worth),
    };
  });

  /* ==== 3. Crowd ====
     People stand like the seeds of a sunflower, and violet spreads among them from the middle. */
  const SEED_ANGLE = 2.39996;   // radians from one seed to the next
  /** @param {Box} box @param {number} seconds @param {number} interest @returns {Piece[]} */
  const drawCrowd = (box, seconds, interest) => {
    const radius = Math.min(box.width, box.height) / 2 * .94;
    const size = radius * 1.77 / Math.sqrt(EACH) * .62;
    const spread = .52 + .34 * Math.sin(seconds * 1.1) * interest;
    const middleX = box.left + box.width / 2;
    const stretch = Math.min(1.35, box.width / box.height);
    return Array.from({ length: EACH }, (_, i) => {
      const distance = Math.sqrt((i + .5) / EACH);
      const y = box.bottom - box.height / 2 + radius * distance * Math.sin(i * SEED_ANGLE);
      return {
        x: middleX + radius * distance * Math.cos(i * SEED_ANGLE) * stretch, top: y - size / 2, bottom: y + size / 2, width: size,
        roundness: 1, violet: 1 - smoothStep(spread - .08, spread + .08, distance),
      };
    });
  };

  /* ==== 4. The section ==== */
  const STORY_LENGTH = 1.8;
  const RESTS_AT = 1.36;
  const HEADING_FROM = .22;
  const WORDS_LEAVE = 1.46;        // the pictures stay, for the contact section to pick up
  const FIRST_POD = 0;             // when the first group starts to change: at once, because a wait here looks like a freeze
  const POD_CHANGES = .52;         // how long each piece takes
  /** The groups change one after the other. On phones they have to pass each other to reach their rows, so there
      they go nearly together and the words wait. @param {number} pod @param {boolean} isNarrow @returns {number} */
  const podStarts = (pod, isNarrow) => FIRST_POD + pod * (isNarrow ? .05 : .26);
  const wordsStart = (pod, isNarrow) => (isNarrow ? .62 + pod * .16 : podStarts(pod, isNarrow) + .40);

  const TALLEST_GAP = .22;         // of the screen, between the heading and the pictures

  /** @type {Box[]} */
  let boxes = [];
  /** Place the words and the pictures. @param {Layout} layout */
  const measure = (layout) => {
    const { isNarrow, width, pageWidth, columnGap, columnWidth } = layout;
    const height = pinnedArea.clientHeight;
    const pageLeft = (width - pageWidth) / 2;
    const place = (item, left, top, itemWidth) => Object.assign(item.style, { left: `${left}px`, top: `${top}px`, width: `${itemWidth}px` });
    heading.style.top = '';
    const headingTop = heading.offsetTop;
    const headingFoot = headingTop + heading.offsetHeight;
    layout.headingFoot = headingFoot;

    if (isNarrow) {
      const TALLEST = [190, 100, 150];   // pixels; the arm is as wide as it is tall, so it needs the most height
      const SHARES = [1.42, .6, .98];     // of the height that the words leave free
      const WORDS_BELOW = 8;       // pixels from a picture to its words
      const ROW_GAP = 22;          // pixels in a row besides the picture and the words
      const rowsTop = headingFoot + 22;
      const rowsHeight = height - rowsTop - 14;
      pods.forEach((pod) => place(pod, pageLeft, 0, pageWidth));
      const wordHeights = pods.map((pod) => pod.offsetHeight);
      const free = (rowsHeight - wordHeights.reduce((sum, words) => sum + words + ROW_GAP, 0)) / 3;
      const pictureHeights = SHARES.map((share, i) => Math.min(TALLEST[i], free * share));
      const unused = (3 * free - pictureHeights.reduce((sum, picture) => sum + picture, 0)) / 3;   // on tall phones, more air between the rows
      const rows = wordHeights.map((words, i) => pictureHeights[i] + words + ROW_GAP + unused);
      let rowTop = rowsTop;
      boxes = pods.map((pod, i) => {
        const pictureHeight = pictureHeights[i];
        const foot = rowTop + pictureHeight;
        place(pod, pageLeft, foot + WORDS_BELOW, pageWidth);
        // The bars are flat, so here they fill their whole space, without the air they have on wide screens.
        const [low, high] = i === 1 ? BARS_SPAN : [0, 1];
        const boxHeight = pictureHeight / (high - low);
        const area = { left: 0, top: rowTop, right: width, bottom: rowTop + rows[i] };
        rowTop += rows[i];
        return { left: pageLeft, bottom: foot + boxHeight * low, width: pageWidth, height: boxHeight, area };
      });
      return;
    }

    const bottom = height * .67;
    const pictureHeight = Math.min(height * .36, columnWidth * 1.05, 340);
    // On tall screens the heading comes down toward the pictures, but stays clear of the candlesticks before them.
    const emptyBelow = bottom - pictureHeight - headingFoot - height * TALLEST_GAP;
    const candlesTop = closingSequence.partedTop(height, layout);
    const down = Math.max(0, Math.min(emptyBelow, candlesTop - 24 - headingFoot));
    if (down) heading.style.top = `${headingTop + down}px`;
    layout.headingFoot = headingFoot + down;
    boxes = pods.map((pod, i) => {
      const left = pageLeft + i * (columnWidth + columnGap);
      place(pod, left, bottom + 30, columnWidth);
      return {
        left, bottom, width: columnWidth, height: pictureHeight,
        area: { left, top: bottom - pictureHeight, right: left + columnWidth, bottom: bottom + 150 },
      };
    });
  };

  /* Pointing at a pod makes its picture livelier. A touch screen has no pointer to do that with. */
  const cannotPoint = window.matchMedia('(hover: none)');
  let pointedAt = -1;
  const interest = [0, 0, 0];
  section.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch') return;
    const picture = pinnedArea.getBoundingClientRect();
    const x = event.clientX - picture.left;
    const y = event.clientY - picture.top;
    pointedAt = boxes.findIndex(({ area }) => x > area.left && x < area.right && y > area.top && y < area.bottom);
  });
  section.addEventListener('pointerleave', () => { pointedAt = -1; });

  /* The arm has its own clock: it runs faster when pointed at, and stands still while nobody can see it. */
  const LONGEST_STEP = .1;   // seconds
  let armTime = RESTING_ARM;
  let lastSeconds = null;
  const armClock = (seconds) => {
    if (!seconds) return RESTING_ARM;
    if (lastSeconds !== null) armTime += clamp(seconds - lastSeconds, 0, LONGEST_STEP) * (1 + interest[0] * .8);
    lastSeconds = seconds;
    return armTime;
  };

  /** All 63 pieces of the three pictures. @param {number} seconds @returns {Piece[]} */
  const podPieces = (seconds) => [
    ...drawArm(boxes[0], armClock(seconds)),
    ...drawGaps(boxes[1], seconds, interest[1]),
    ...drawCrowd(boxes[2], seconds, interest[2]),
  ];

  /** The line that belongs to a picture: the ground under the arm, or what the price is worth. The crowd has none.
      @param {CanvasRenderingContext2D} context @param {number} pod @param {number} drawn 0 to 1; it also fades in */
  const drawLine = (context, pod, drawn) => {
    if (drawn <= 0 || pod === 2) return;
    const { left, bottom, width, height } = boxes[pod];
    context.save();
    context.globalAlpha = drawn;
    context.strokeStyle = COLORS.ink;
    context.lineWidth = 1.5;
    context.lineCap = 'round';
    context.beginPath();
    context.moveTo(left, pod === 0 ? bottom : bottom - height * worthAt(0));
    context.lineTo(left + width * drawn, pod === 0 ? bottom : bottom - height * worthAt(drawn));
    context.stroke();
    context.restore();
  };
  /** @param {CanvasRenderingContext2D} context @param {number} drawn 0 to 1 */
  const drawPodLines = (context, drawn) => boxes.forEach((_, pod) => drawLine(context, pod, drawn));

  /** On a short screen the words are there from the start. So each group of candlesticks starts inside its own picture's
      box, clear of the words. @param {Piece[]} candles of one group @param {Box} box @returns {Piece[]} */
  const fitInBox = (candles, { left, bottom, width, height }) => {
    const firstX = Math.min(...candles.map(({ x }) => x));
    const lastX = Math.max(...candles.map(({ x }) => x));
    const highest = Math.min(...candles.map(({ wickTop }) => wickTop));
    const lowest = Math.max(...candles.map(({ wickBottom }) => wickBottom));
    const scale = Math.min(1, height / (lowest - highest));
    const down = (y) => bottom - (lowest - y) * scale;
    return candles.map((candle) => ({
      ...candle, x: left + (candle.x - firstX) / (lastX - firstX) * width,
      top: down(candle.top), bottom: down(candle.bottom), wickTop: down(candle.wickTop), wickBottom: down(candle.wickBottom),
    }));
  };

  /** @param {CanvasRenderingContext2D} context @param {Moment} moment */
  const draw = (context, { story, seconds, isPinned, isMoving, width, height, layout, ease }) => {
    const { isNarrow } = layout;
    const wordsStay = story < WORDS_LEAVE;
    heading.classList.toggle('is-shown', story > HEADING_FROM && wordsStay);
    pods.forEach((pod, i) => pod.classList.toggle('is-shown', story > wordsStart(i, isNarrow) && wordsStay));

    interest.forEach((now, pod) => {
      if (cannotPoint.matches) interest[pod] = isMoving && pod > 0 ? 1 : 0;   // the arm keeps its own calm pace
      else interest[pod] += ((isMoving && pointedAt === pod ? 1 : 0) - now) * ease(5);
    });
    const pieces = podPieces(seconds);
    let candles = isMoving ? closingSequence.partedPieces(width, height, seconds, layout) : null;
    if (candles && !isPinned) candles = boxes.flatMap((box, pod) => fitInBox(candles.slice(pod * EACH, (pod + 1) * EACH), box));
    pods.forEach((_, pod) => {
      const start = podStarts(pod, isNarrow);
      drawLine(context, pod, isMoving ? glide((story - start - .36) / .32) : 1);
      for (let i = 0; i < EACH; i += 1) {
        const piece = pieces[pod * EACH + i];
        const candle = candles?.[pod * EACH + (pod ? i : CANDLE_FOR_PART[i])];
        drawPiece(context, candle ? blendPieces(candle, piece, glide((story - start - i * .006) / POD_CHANGES)) : piece);
      }
    });
  };

  const clear = () => {
    for (const item of [heading, ...pods]) {
      item.removeAttribute('style');
      item.classList.remove('is-shown');
    }
  };

  Object.assign(closingSequence, { podPieces, drawPodLines });
  const spoken = [...heading.querySelectorAll('h2, p'), ...pods].map((words) => ({ words, at: RESTS_AT }));
  closingSequence.addScene({ section, length: STORY_LENGTH, restsAt: RESTS_AT, spoken, draw, measure, clear });
})();
