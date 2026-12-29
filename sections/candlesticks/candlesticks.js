/* Candlesticks: one day's price line folds into a single candlestick, the view pulls back to a quarter of
   them, and the quarter parts into three groups, one for each pod.

   Everything follows the scroll position alone, so scrolling back up plays it backwards. The prices are made up.
   shared/closing-sequence.js explains how this section and the next two play as one. */
(() => {
  'use strict';

  const section = document.getElementById('candlesticks');
  if (!section) return;
  const captions = [...section.querySelectorAll('.captions p')];

  const { clamp, mix, smoothStep, seededRandom, closingSequence } = Parallax;
  const { PIECES, COLORS, glide } = closingSequence;

  /* ---- Settings ----
     The story is counted in screens scrolled since the section reached the top. */
  const LINE_DRAWS = [-.55, .22];
  const LINE_FOLDS = [.26, .66];
  const VIEW_PULLS_BACK = [.68, 1.26];
  const STORY_LENGTH = 2.05;
  const QUARTER_PARTS = [1.44, STORY_LENGTH];  // to the very end, where the pods start: a wait here looks like a freeze
  const RESTS_AT = 1.35;                       // the whole quarter, before it parts
  const CAPTIONS_FROM = [-Infinity, .5, .94];  // when each caption takes over from the last
  const CAPTIONS_LEAVE = 1.64;
  const CAPTIONS_SPOKEN = [.05, .70, 1.35];    // more than half a screen apart, or a screen reader has no need to scroll to the next

  const DAYS = PIECES;                         // trading days in a quarter
  const MIDDLE_DAY = 31;
  const GROUP = 21;                            // days in each of the three groups

  /** @param {number} story @param {number[]} span start and end @returns {number} 0 to 1 */
  const shareOf = (story, [start, end]) => clamp((story - start) / (end - start));

  /* ---- The prices ---- */
  /** @typedef {{ open: number, close: number, high: number, low: number }} Day */
  const random = seededRandom(29);
  /** @returns {number} a random number around 0; large ones are rare */
  const randomMove = () => (random() + random() + random() + random() - 2) / .58;

  /** 63 made-up days. The level wanders up and down and ends near where it began. @returns {Day[]} */
  const makeDays = () => {
    const days = [];
    let lastClose = 0;
    for (let i = 0; i < DAYS; i += 1) {
      const target = 2.7 * Math.sin(i / DAYS * Math.PI * 2 * 1.5 + .2) - 1.1 * Math.sin(i / DAYS * Math.PI * 2 * 3.1 + .5) + .9 * Math.sin(i * .83);
      const open = lastClose + randomMove() * .12;
      const close = mix(open, target, .42) + randomMove() * .62;
      const high = Math.max(open, close) + Math.abs(randomMove()) * .42 + .08;
      const low = Math.min(open, close) - Math.abs(randomMove()) * .42 - .08;
      days.push({ open, close, high, low });
      lastClose = close;
    }
    return days;
  };
  const days = makeDays();

  /** The middle day, minute by minute: a walk from its open to its close that touches its high and its low once.
      Also fits that day and the next one to the walk. @returns {number[][]} points of [share of the day, price] */
  const makeMiddleDay = () => {
    const MINUTES = 340;
    const day = days[MIDDLE_DAY];
    day.close = day.open + 1.15;
    day.high = day.close + .52;
    day.low = day.open - .60;
    const nextDay = days[MIDDLE_DAY + 1];
    nextDay.open = day.close + .05;
    nextDay.high = Math.max(nextDay.high, nextDay.open + .1);
    nextDay.low = Math.min(nextDay.low, nextDay.open - .1);

    const turns = [[0, day.open], [.10, day.open + .22], [.27, day.low], [.40, day.open + .35], [.50, day.open + .12], [.74, day.high], [.86, day.close - .28], [1, day.close]];
    const walk = [];
    let wobble = 0;
    for (let i = 0; i <= MINUTES; i += 1) {
      const time = i / MINUTES;
      let turn = 0;
      while (turn < turns.length - 2 && time > turns[turn + 1][0]) turn += 1;
      const [from, to] = [turns[turn], turns[turn + 1]];
      const share = (time - from[0]) / (to[0] - from[0]);
      wobble = wobble * .86 + randomMove() * .055;
      const isInside = time > .02 && time < .98;   // the wobble is almost gone at the turns, and gone at both ends
      walk.push([time, mix(from[1], to[1], share * share * (3 - 2 * share)) + wobble * Math.min(1, Math.sin(Math.PI * share) * 1.6 + (isInside ? .25 : 0))]);
    }
    day.high = Math.max(...walk.map(([, price]) => price));
    day.low = Math.min(...walk.map(([, price]) => price));
    return walk;
  };
  const middleDay = makeMiddleDay();

  /** @param {Day[]} some @returns {{ size: number, middle: number }} the prices they span */
  const rangeOf = (some) => {
    const high = Math.max(...some.map((day) => day.high));
    const low = Math.min(...some.map((day) => day.low));
    return { size: high - low, middle: (high + low) / 2 };
  };
  const QUARTER_RANGE = rangeOf(days);
  const DAY_RANGE = rangeOf([days[MIDDLE_DAY]]);
  const GROUP_RANGES = [0, 1, 2].map((group) => rangeOf(days.slice(group * GROUP, (group + 1) * GROUP)));

  /** A day that is still trading: its close moves a little. @param {number} i @param {number} seconds @param {number} amount 0 to 1 @returns {Day} */
  const tradingDay = (i, seconds, amount) => {
    const { open, close, high, low } = days[i];
    if (!amount) return days[i];
    const now = close + amount * (.34 * Math.sin(seconds * 1.1 + i) + .20 * Math.sin(seconds * 2.7 + i * 2));
    return { open, close: now, high: Math.max(high, now + .05), low: Math.min(low, now - .05) };
  };
  const isLastOfGroup = (i) => (i + 1) % GROUP === 0;

  /* ---- Where things stand ---- */
  const CANDLE_WIDTH = .62;                    // of the space for one day
  /** The picture's own sizes. @param {number} height @param {Layout} layout */
  const placePicture = (height, { isNarrow, headingFoot }) => {
    const foot = isNarrow ? 150 : 140;         // room for the captions
    const middleY = (height - foot) / 2 + (isNarrow ? 18 : 14);
    const room = (height - foot) * (isNarrow ? .72 : .74);
    // On short screens the parted groups shrink a little, to stay clear of the words that appear above them.
    const partedRoom = Math.min(room * .62, 2 * (middleY - headingFoot - 14));
    return { foot, middleY, room, partedRoom };
  };
  /** The middle of a day once the quarter has parted: three columns, the same as the pods'. @param {number} i @param {number} width @param {Layout} layout */
  const partedX = (i, width, { columnGap, columnWidth }) => {
    const group = Math.floor(i / GROUP);
    return width / 2 + (group - 1) * (columnWidth + columnGap) + (i - group * GROUP - 10) * columnWidth / GROUP;
  };

  /** Where the parted groups begin if nothing is in their way. @param {number} height @param {Layout} layout @returns {number} */
  const partedTop = (height, layout) => {
    const { middleY, partedRoom } = placePicture(height, { ...layout, headingFoot: -Infinity });
    return middleY - partedRoom / 2;
  };

  /** The 63 candlesticks once they have parted, for the pods to start from.
      @param {number} width @param {number} height @param {number} seconds @param {Layout} layout @returns {Piece[]} */
  const partedPieces = (width, height, seconds, layout) => {
    const { middleY, partedRoom } = placePicture(height, layout);
    return days.map((_, i) => {
      const { open, close, high, low } = tradingDay(i, seconds, isLastOfGroup(i) ? 1 : 0);
      const range = GROUP_RANGES[Math.floor(i / GROUP)];
      const y = (price) => middleY - (price - range.middle) * partedRoom / range.size;
      return {
        x: partedX(i, width, layout), top: Math.min(y(open), y(close)), bottom: Math.max(y(open), y(close)), wickTop: y(high), wickBottom: y(low),
        width: layout.columnWidth / GROUP * CANDLE_WIDTH, roundness: 0, violet: close >= open ? 1 : 0,
      };
    });
  };

  /* ---- Drawing ---- */
  /** @param {CanvasRenderingContext2D} context @param {number} x @param {Day} day its prices as heights on the screen @param {number} width @param {boolean} isUp @param {number} opacity */
  const drawCandle = (context, x, { open, close, high, low }, width, isUp, opacity) => {
    const top = Math.min(open, close);
    const height = Math.max(1, Math.abs(open - close));
    const edge = clamp(width * .055, 1.15, 2.5);
    context.globalAlpha = opacity;
    context.strokeStyle = isUp ? COLORS.violet : COLORS.ink;
    context.lineWidth = edge;
    context.beginPath();
    context.moveTo(x, high);
    context.lineTo(x, low);
    context.stroke();
    context.fillStyle = isUp ? COLORS.violet : COLORS.paper;
    context.fillRect(x - width / 2, top, width, height);
    if (!isUp) context.strokeRect(x - width / 2 + edge / 2, top + edge / 2, Math.max(.5, width - edge), Math.max(.5, height - edge));
    context.globalAlpha = 1;
  };

  /** The middle day as a line, with a dot at its newest price.
      @param {CanvasRenderingContext2D} context @param {number} x @param {(price: number) => number} yOf @param {number} drawn 0 to 1 @param {number} folded 0 to 1 @param {number} width @param {boolean} isNarrow */
  const drawDayLine = (context, x, yOf, drawn, folded, width, isNarrow) => {
    const last = middleDay.length - 1;
    const reached = drawn * last;
    const whole = Math.floor(reached);
    context.save();
    context.globalAlpha = 1 - smoothStep(.86, 1, folded);
    context.strokeStyle = COLORS.violet;
    context.lineWidth = isNarrow ? 2 : 2.75;
    context.lineJoin = 'round';
    context.lineCap = 'round';
    context.beginPath();
    let tipX = 0;
    let tipY = 0;
    for (let i = 0; i <= Math.min(whole + 1, last); i += 1) {
      const share = i > whole ? reached - whole : 1;   // the newest piece is only partly drawn
      const [time, price] = middleDay[i];
      const [timeBefore, priceBefore] = middleDay[Math.max(0, i - 1)];
      tipX = x + (mix(timeBefore, time, share) - .5) * width;
      tipY = yOf(mix(priceBefore, price, share));
      if (i) context.lineTo(tipX, tipY); else context.moveTo(tipX, tipY);
    }
    context.stroke();
    context.fillStyle = COLORS.violet;
    context.globalAlpha *= 1 - smoothStep(.1, .5, folded);
    context.beginPath();
    context.arc(tipX, tipY, isNarrow ? 4.5 : 6, 0, 2 * Math.PI);
    context.fill();
    context.restore();
  };

  /** The names of a candlestick's parts, while it is large.
      @param {CanvasRenderingContext2D} context @param {number} x @param {(price: number) => number} yOf @param {number} bodyWidth @param {number} opacity @param {boolean} isNarrow */
  const drawLabels = (context, x, yOf, bodyWidth, opacity, isNarrow) => {
    const { open, close, high, low } = days[MIDDLE_DAY];
    context.font = `400 ${isNarrow ? 14 : 16}px Inter, system-ui, sans-serif`;
    context.textBaseline = 'middle';
    context.globalAlpha = opacity;
    context.lineWidth = 1;
    context.strokeStyle = '#bdb8c9';
    context.fillStyle = COLORS.soft;
    for (const [word, price, side, isAtWick] of [['High', high, 1, true], ['Close', close, 1, false], ['Open', open, -1, false], ['Low', low, -1, true]]) {
      const from = x + side * (isAtWick ? 10 : bodyWidth / 2 + 10);
      const to = x + side * (bodyWidth / 2 + (isNarrow ? 26 : 44));
      context.beginPath();
      context.moveTo(from, yOf(price));
      context.lineTo(to, yOf(price));
      context.stroke();
      context.textAlign = side > 0 ? 'left' : 'right';
      context.fillText(word, to + side * 8, yOf(price));
    }
    context.globalAlpha = 1;
  };

  /** Thin the drawing out above the captions, so nothing ever runs through them. */
  const fadeFoot = (context, width, height, footTop) => {
    context.save();
    context.globalCompositeOperation = 'destination-out';
    const fade = context.createLinearGradient(0, footTop - 46, 0, footTop + 6);
    fade.addColorStop(0, 'rgba(0, 0, 0, 0)');
    fade.addColorStop(1, '#000');
    context.fillStyle = fade;
    context.fillRect(0, footTop - 46, width, height - footTop + 46);
    context.restore();
  };

  /** @param {CanvasRenderingContext2D} context @param {Moment} moment */
  const draw = (context, { story, seconds, isPinned, width, height, layout }) => {
    const { isNarrow, margin, columnWidth } = layout;
    const { foot, middleY, room, partedRoom } = placePicture(height, layout);
    const drawn = smoothStep(0, 1, shareOf(story, LINE_DRAWS));
    const folded = glide(shareOf(story, LINE_FOLDS));
    const pulledBack = shareOf(story, VIEW_PULLS_BACK);
    const zoom = glide(pulledBack);
    const parted = glide(shareOf(story, QUARTER_PARTS));

    // The view: from one day to all of them. Both directions shrink by a steady ratio, as a camera pulling back would.
    const daySpace = Math.min(width * .42, 230);
    const quarterSpace = (width - 2 * margin) / DAYS;
    const space = daySpace * (quarterSpace / daySpace) ** zoom;
    const dayScale = room / DAY_RANGE.size;
    const quarterScale = room / QUARTER_RANGE.size;
    const scale = dayScale * (quarterScale / dayScale) ** zoom;
    const middlePrice = mix(DAY_RANGE.middle, QUARTER_RANGE.middle, (1 / scale - 1 / dayScale) / (1 / quarterScale - 1 / dayScale));

    const xOf = (i) => mix(width / 2 + (i - MIDDLE_DAY) * space, partedX(i, width, layout), parted);
    const yOf = (price, i) => {
      const range = GROUP_RANGES[Math.floor(i / GROUP)];
      return mix(middleY - (price - middlePrice) * scale, middleY - (price - range.middle) * partedRoom / range.size, parted);
    };
    const bodyWidth = mix(space, columnWidth / GROUP, parted) * CANDLE_WIDTH;

    // The other days appear from the middle outward.
    for (let i = 0; i < DAYS && pulledBack > 0; i += 1) {
      const x = xOf(i);
      const shown = smoothStep(0, 1, clamp((pulledBack - .04 - Math.abs(i - MIDDLE_DAY) * .0125) / .2));
      if (i === MIDDLE_DAY || x < -space || x > width + space || shown <= 0) continue;
      // The last day of the quarter is still trading, and later the last of each group.
      const day = tradingDay(i, seconds, i === DAYS - 1 ? 1 : isLastOfGroup(i) ? parted : 0);
      const middle = (day.open + day.close) / 2;
      const y = (price) => yOf(mix(middle, price, shown), i);
      drawCandle(context, x, { open: y(day.open), close: y(day.close), high: y(day.high), low: y(day.low) }, bodyWidth, day.close >= day.open, shown);
    }

    // The middle day: a line, then a candlestick.
    const x = xOf(MIDDLE_DAY);
    const y = (price) => yOf(price, MIDDLE_DAY);
    const closed = smoothStep(.62, 1, folded);
    if (closed > 0) {
      const { open, close, high, low } = days[MIDDLE_DAY];
      drawCandle(context, x, { open: y(open), close: y(close), high: y(high), low: y(low) }, Math.max(1, bodyWidth * closed), true, smoothStep(.55, .9, folded));
    }
    if (folded < 1 && drawn > 0) drawDayLine(context, x, y, drawn, folded, mix(width - 2 * margin - (isNarrow ? 0 : 120), 0, folded), isNarrow);
    const labelled = smoothStep(.70, 1, folded) * (1 - smoothStep(.02, .20, pulledBack));
    if (labelled > 0) drawLabels(context, x, y, bodyWidth, labelled, isNarrow);
    fadeFoot(context, width, height, height - foot + (isNarrow ? 6 : 0));

    if (!isPinned) return;
    const hasLeft = story > CAPTIONS_LEAVE;
    const caption = hasLeft ? -1 : CAPTIONS_FROM.findLastIndex((from) => story >= from);
    captions.forEach((words, i) => words.classList.toggle('is-current', i === caption));
    section.classList.toggle('has-parted', hasLeft);
  };

  const clear = () => {
    section.classList.remove('has-parted');
    for (const words of captions) words.classList.remove('is-current');
  };

  Object.assign(closingSequence, { partedPieces, partedTop });
  closingSequence.addScene({ section, length: STORY_LENGTH, startsAt: LINE_DRAWS[0], restsAt: RESTS_AT, spoken: captions.map((words, i) => ({ words, at: CAPTIONS_SPOKEN[i] })), draw, clear });
})();
