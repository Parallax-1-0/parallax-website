// Checks the page in a private copy of Chrome. Needs Node 22 or later and Google Chrome on a Mac.
//
//   node checks/check-page.mjs                    run every check
//   node checks/check-page.mjs --pictures FOLDER  also save a picture of each section at each size
//   node checks/check-page.mjs --only NAME        run one group: sizes, reduced-motion, links, loop,
//                                                 violet-statement, opening-fallbacks, opening-1440x860
//                                                 (or another size) or timing
//
// It ends with "All checks passed", or lists what failed and returns an error code.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = dirname(dirname(fileURLToPath(import.meta.url)));
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SECTIONS = ['opening', 'how-it-works', 'what-we-build', 'candlesticks', 'pods', 'contact'];   // page order
const MENU = ['contact'];          // the sections the header links to, in order
const OPENING_LINKS = ['contact', 'how-it-works'];   // the two buttons under the headline
const SHORT_SCREENS = [[844, 390], [375, 553]];   // a phone on its side and a small iPhone: too short to pin the opening
const SIDEWAYS_SCREENS = [[900, 560], [610, 600]];   // narrow, but wider than tall, and just tall enough to pin the opening
const SIZES = [[1440, 860], [1920, 1080], [1024, 700], [390, 844]];
const PHONE_WIDTH = 700;          // narrower than this is treated as a touch phone
const TIMED_SCROLL_MS = 2500;     // how long the timing check takes to scroll through the opening
const MAX_FRAME_MS = 4;           // our own code's share of a frame, from the build plan
const NARROW_WIDTH = 900;         // the opening is shorter up to here, as in sections/opening/opening.css
// The opening's length, and where its violet screen is halfway up, in screens of scrolling. From the approved mockup.
const OPENING_WIDE = { length: 4, violetHalfway: 3.52 };
const OPENING_NARROW = { length: 3.72, violetHalfway: 3.09 };
const RESTORE_WAIT_MS = 2000;     // how long the opening waits for WebGL to come back
const SETTLE_MS = 400;            // for fonts and the first drawing, after the page has loaded
const BROWSERS_AT_ONCE = 4;       // with many more, pages load too slowly and the checks time out
const ANSWER_LIMIT_MS = 15_000;
const TIME_LIMIT_MS = 90_000;
const FILE_TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png' };

const pictureFlag = process.argv.indexOf('--pictures');
const pictureFolder = pictureFlag > 0 ? resolve(process.argv[pictureFlag + 1] ?? 'pictures') : null;
const onlyFlag = process.argv.indexOf('--only');
const onlyGroup = onlyFlag > 0 ? process.argv[onlyFlag + 1] : null;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/* ---- Results ---- */
const failures = [];
let checksRun = 0;
const check = (name, passed, detail = '') => {
  checksRun += 1;
  if (passed) return;
  failures.push(name);
  console.log(`FAIL  ${name}${detail === '' ? '' : `: ${detail}`}`);
};

/* ---- A small web server, so addresses behave as they do on the live site ---- */
const server = createServer(async (request, response) => {
  try {
    const path = normalize(decodeURIComponent(new URL(request.url, 'http://localhost').pathname));
    const file = join(SITE, path === '/' ? 'index.html' : path);
    if (!file.startsWith(SITE + sep)) throw new Error(`outside the site: ${path}`);
    const body = await readFile(file);
    response.writeHead(200, { 'content-type': FILE_TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    response.end(body);
  } catch {   // a missing file; the page's error list names it
    response.writeHead(404).end();
  }
});

/* ---- Chrome ---- */
const browsers = [];
/** Open a private copy of Chrome. Each group of checks has its own, so groups can run side by side. */
const openBrowser = async () => {
  if (!existsSync(CHROME)) throw new Error(`Google Chrome was not found at ${CHROME}`);
  const profile = mkdtempSync(join(tmpdir(), 'parallax-check-'));
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', '--disable-background-networking', 'about:blank'], { stdio: 'ignore' });
  browsers.push({ chrome, profile });
  const portFile = join(profile, 'DevToolsActivePort');
  for (let tries = 0; tries < 100 && !existsSync(portFile); tries += 1) await sleep(100);
  await sleep(100);
  const port = readFileSync(portFile, 'utf8').split('\n')[0];
  const tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const socket = new WebSocket(tabs.find((tab) => tab.type === 'page').webSocketDebuggerUrl);
  await new Promise((opened, failed) => { socket.onopen = opened; socket.onerror = failed; });

  const waiting = new Map();
  let lastId = 0;
  let loaded = () => {};
  const browser = { problems: [] };   // errors the page reported since the last visit

  const send = (method, params = {}) => new Promise((done, failed) => {
    lastId += 1;
    const timer = setTimeout(() => failed(new Error(`Chrome did not answer ${method}: ${JSON.stringify(params).slice(0, 200)}`)), ANSWER_LIMIT_MS);
    waiting.set(lastId, { done, failed, timer });
    socket.send(JSON.stringify({ id: lastId, method, params }));
  });
  socket.onmessage = ({ data }) => {
    const { id, method, params, result, error } = JSON.parse(data);
    if (id) {
      const { done, failed, timer } = waiting.get(id);
      clearTimeout(timer);
      waiting.delete(id);
      if (error) failed(new Error(error.message)); else done(result);
    } else if (method === 'Page.loadEventFired') {
      loaded();
    } else if (method === 'Runtime.exceptionThrown') {
      browser.problems.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
    } else if (method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(params.type)) {
      browser.problems.push(params.args.map((arg) => arg.value ?? arg.description).join(' '));
    } else if (method === 'Log.entryAdded' && params.entry.level === 'error') {
      browser.problems.push(`${params.entry.text} ${params.entry.url ?? ''}`);
    }
  };

  /** Run code in the page and return its value. */
  const inPage = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  const open = async (address) => {
    const load = new Promise((done, failed) => {
      const timer = setTimeout(() => failed(new Error(`${address} did not finish loading`)), ANSWER_LIMIT_MS);
      loaded = () => { clearTimeout(timer); done(); };
    });
    await send('Page.navigate', { url: address });
    await load;
  };

  Object.assign(browser, {
    close: () => chrome.kill(),
    send,
    inPage,
    setScreen: async (width, height) => {
      const phone = width < PHONE_WIDTH;
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: phone });
      await send('Emulation.setTouchEmulationEnabled', { enabled: phone });
    },
    setReducedMotion: (on) => send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: on ? 'reduce' : 'no-preference' }] }),
    /** Run code before the page's own on every visit. Returns a function that stops it. */
    addEarlyScript: async (source) => {
      const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source });
      return () => send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    },
    setScripts: (on) => send('Emulation.setScriptExecutionDisabled', { value: !on }),
    visit: async (address) => {
      await open('about:blank');      // so an address that differs only by #name still loads
      browser.problems = [];
      await open(address);
      await sleep(SETTLE_MS);
    },
    pressKey: async (key, code) => {
      const text = key === 'Enter' ? '\r' : undefined;
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: code, text });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code });
    },
    takePicture: async (name) => {
      if (!pictureFolder) return;
      mkdirSync(pictureFolder, { recursive: true });
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(pictureFolder, `${name}.png`), Buffer.from(data, 'base64'));
    },
    /** Wait until the page has stopped scrolling, then return how far a section's top is from
        the top of the screen. It waits here, not in the page, where timers stop with scripts off. */
    topOf: async (id) => {
      let last = null;
      for (let steady = 0; steady < 5;) {
        const position = await inPage('scrollY');
        steady = position === last ? steady + 1 : 0;
        last = position;
        await sleep(40);
      }
      return inPage(`Math.round(document.getElementById('${id}').getBoundingClientRect().top)`);
    },
  });
  for (const domain of ['Runtime', 'Page', 'Log']) await send(`${domain}.enable`);
  await browser.setReducedMotion(false);
  await browser.setScreen(1440, 860);
  return browser;
};

const finish = async (code) => {
  server.close();
  for (const { chrome } of browsers) chrome.kill();
  await sleep(400);
  for (const { profile } of browsers) rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
  process.exit(code);
};

/* ---- The checks ---- */
const checkLayout = async (browser, home, width, height, mode) => {
  const name = `${width}x${height}${mode}`;
  await browser.setScreen(width, height);
  await browser.visit(home);
  check(`${name}: no errors`, browser.problems.length === 0, browser.problems.join(' | '));
  const page = await browser.inPage(`({
    order: [...document.querySelectorAll('main > section')].map((section) => section.id),
    unnamed: [...document.querySelectorAll('main > section')].filter((section) => !section.getAttribute('aria-label') && !document.getElementById(section.getAttribute('aria-labelledby'))?.textContent.trim()).map((section) => section.id),
    titles: document.querySelectorAll('h1').length,
    contentWidth: document.documentElement.scrollWidth,
    trademark: document.querySelector('footer').innerText.includes('NVIDIA Corporation'),
    menu: [...document.querySelectorAll('header nav a')].map((link) => {
      const box = link.getBoundingClientRect();
      return box.height >= 44 && box.left >= 0 && box.right <= innerWidth && box.top >= 0;
    }),
  })`);
  check(`${name}: sections in page order`, page.order.join() === SECTIONS.join(), page.order.join());
  check(`${name}: every section has a name`, page.unnamed.length === 0, page.unnamed.join());
  check(`${name}: one main heading`, page.titles === 1, page.titles);
  check(`${name}: no sideways scrolling`, page.contentWidth <= width, page.contentWidth);
  check(`${name}: NVIDIA trademark line in the footer`, page.trademark);
  check(`${name}: menu fits and is easy to tap`, page.menu.length === MENU.length && page.menu.every(Boolean), page.menu.join());

  for (const id of SECTIONS) {
    await browser.inPage(`document.getElementById('${id}').scrollIntoView({ behavior: 'instant' })`);
    await sleep(150);
    await browser.takePicture(`${name}-${id}`);
  }
  await browser.inPage(`scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })`);
  await sleep(150);
  await browser.takePicture(`${name}-footer`);
};

const checkMenuLinks = async (browser, home) => {
  await browser.visit(home);
  for (const id of MENU) {
    await browser.inPage(`document.querySelector('header a[href="#${id}"]').click()`);
    const top = await browser.topOf(id);
    check(`menu link lands on ${id}`, Math.abs(top) <= 1, `${top}px away`);
    check(`menu link puts #${id} in the address`, await browser.inPage('location.hash') === `#${id}`);
  }
};

const checkKeyboard = async (browser, home) => {
  await browser.visit(home);
  const stops = [];
  const expected = ['#main', '#opening', ...[...MENU, ...OPENING_LINKS].map((id) => `#${id}`)];
  for (let press = 0; press < expected.length; press += 1) {
    await browser.pressKey('Tab', 9);
    stops.push(await browser.inPage('document.activeElement.getAttribute("href")'));
    if (press === 0) {
      check('"Skip to content" shows when focused', await browser.inPage('document.activeElement.getBoundingClientRect().top >= 0'));
      await browser.takePicture('keyboard-skip-link');
    }
    check(`Tab stop ${press + 1} has a visible outline`, await browser.inPage('getComputedStyle(document.activeElement).outlineStyle === "solid"'));
  }
  check('Tab order', stops.join(' ') === expected.join(' '), stops.join(' '));
  await browser.pressKey('Enter', 13);
  check('Enter on "How it works" lands on how-it-works', Math.abs(await browser.topOf('how-it-works')) <= 1);
  await browser.visit(home);
  for (let press = 0; press <= expected.indexOf('#contact'); press += 1) await browser.pressKey('Tab', 9);
  await browser.pressKey('Enter', 13);
  check('Enter on Contact lands on contact', Math.abs(await browser.topOf('contact')) <= 1);
  await browser.visit(home);
  await browser.pressKey('Tab', 9);
  await browser.pressKey('Enter', 13);
  check('"Skip to content" moves focus past the menu', await browser.inPage('document.activeElement.id') === 'main', await browser.inPage('document.activeElement.outerHTML.slice(0, 80)'));
};

const checkOldContactLink = async (browser, contact, mode) => {
  await browser.visit(contact);
  await sleep(300);
  const address = await browser.inPage('location.pathname + location.hash');
  check(`old contact link reaches the contact section${mode}`, address === '/index.html#contact', address);
  check(`old contact link lands on the section${mode}`, Math.abs(await browser.topOf('contact')) <= 1);
};

/** Later sections get much taller when their scripts start. The old contact link must still land right. */
const checkLateGrowth = async (browser, contact) => {
  const stop = await browser.addEarlyScript(`addEventListener('DOMContentLoaded', () => { const opening = document.getElementById('opening'); if (opening) opening.style.height = '900vh'; })`);
  await browser.visit(contact);
  const top = await browser.topOf('contact');
  check('old contact link still lands when sections grow while loading', Math.abs(top) <= 1, `${top}px away`);
  await stop();
};

/** The header must stay while the opening is pinned and leave with it. */
const checkHeaderTrack = async (browser, home) => {
  await browser.visit(home);
  const tops = await browser.inPage(`(async () => {
    document.documentElement.style.setProperty('--opening-length', '500vh');
    document.getElementById('opening').style.height = '500vh';
    const found = [];
    for (const screens of [0, 2, 4, 4.05, 5]) {
      scrollTo({ top: innerHeight * screens, behavior: 'instant' });
      await new Promise(requestAnimationFrame);
      found.push(Math.round(document.querySelector('header').getBoundingClientRect().top / innerHeight * 100));
    }
    return found;
  })()`);
  check('header stays for a pinned opening, then leaves with it', tops.join() === '0,0,0,-5,-100', tops.join());
};

/* ---- The opening ---- */
/** What the opening shows right now. `points` counts the pixels its points cover, read straight
    after a drawing, because the browser clears the canvas once it has been shown. */
const READ_OPENING = `new Promise((done) => {
  const stop = Parallax.onFrame(document.getElementById('opening'), () => {
    stop();
    const find = (selector) => document.querySelector(selector);
    const canvas = find('#opening canvas');
    const gl = canvas.getContext('webgl2');
    const seen = new Uint32Array(canvas.width * canvas.height);   // one number for each pixel; 0 is empty
    if (gl && !gl.isContextLost()) gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(seen.buffer));
    const headerStart = seen.length - Math.floor(find('header').offsetHeight * Parallax.clamp(devicePixelRatio, 1, 2)) * canvas.width;   // rows run from the foot up
    let points = 0, behindHeader = 0;
    for (let index = 0; index < seen.length; index += 1) if (seen[index]) { points += 1; if (index >= headerStart) behindHeader += 1; }
    const words = getComputedStyle(find('#opening .words'));
    const ratio = canvas.width / canvas.clientWidth, place = canvas.getBoundingClientRect(), buttons = find('#opening .intro-buttons').getBoundingClientRect();
    let overButtons = 0;
    for (let y = Math.ceil((place.bottom - buttons.bottom) * ratio); y < (place.bottom - buttons.top) * ratio; y += 1) {
      for (const button of document.querySelectorAll('#opening .button')) {
        const { left, right } = button.getBoundingClientRect();
        for (let x = Math.ceil(left * ratio); x < right * ratio; x += 1) if (seen[y * canvas.width + x]) overButtons += 1;
      }
    }
    const cut = (selector) => getComputedStyle(find(selector)).clipPath;
    done({
      points, behindHeader, overButtons,
      wordsShow: words.visibility === 'visible' && Number(words.opacity) === 1,
      wordsHidden: words.visibility === 'hidden',
      statementTop: Math.round(parseFloat(cut('.statement').slice(6)) || 0),   // of the violet screen, in pixels
      whiteCut: Math.round(parseFloat(cut('.site-logo-white').slice(6)) || 0),
      colorCut: cut('.site-logo-color'),
      overViolet: find('header').classList.contains('is-over-violet'),
      menuColor: getComputedStyle(find('.site-menu a')).color,
      headerTop: Math.round(find('header').getBoundingClientRect().top),
    });
  });
})`;
/** Jump to a place in the opening, in screens of scrolling, and wait until the drawing has caught up. */
const scrollOpening = async (browser, screens) => {
  await browser.inPage(`scrollTo({ top: innerHeight * ${screens}, behavior: 'instant' })`);
  await browser.inPage(`new Promise((done) => {
    let settled = 0;
    const stop = Parallax.onFrame(document.getElementById('opening'), (frame) => {
      settled = frame.scrollLag === 0 ? settled + 1 : 0;
      if (settled === 3) { stop(); done(); }
    });
  })`);
  return browser.inPage(READ_OPENING);
};
const looksLikeStart = (seen) => seen.points > 1000 && seen.behindHeader === 0 && seen.overButtons === 0 && seen.wordsShow && !seen.overViolet && seen.colorCut === 'inset(0px)' && seen.headerTop === 0;

/** Both words of the opening, and which picture it shows, without the pinned version. */
const READ_UNPINNED = `(() => {
  const find = (selector) => document.querySelector(selector);
  const shows = (selector) => { const box = find(selector).getBoundingClientRect(); const style = getComputedStyle(find(selector)); return box.width > 0 && box.height > 0 && style.visibility === 'visible' && Number(style.opacity) > 0 && style.clipPath === 'none'; };
  const first = find('.first-screen').getBoundingClientRect(), statement = find('.statement').getBoundingClientRect();
  return {
    words: ['#opening h1', '.intro-text', '.intro-buttons', '.picture-note', '.statement', '.statement-text'].every(shows),
    apart: Math.round(statement.top) >= Math.round(first.bottom),
    stillPicture: shows('.still-picture'),
    canvas: shows('#opening canvas'),
    pinned: getComputedStyle(find('.pinned-area')).position === 'sticky',
    headerStays: find('.site-header-track').offsetHeight > find('header').offsetHeight,
  };
})()`;
const checkUnpinned = async (browser, name, picture) => {
  const seen = await browser.inPage(READ_UNPINNED);
  check(`${name}: all the opening's words show, one screen under the other`, seen.words && seen.apart, JSON.stringify(seen));
  check(`${name}: the opening shows ${picture === 'still' ? 'its still picture' : 'the points'}`, seen.stillPicture === (picture === 'still') && seen.canvas === (picture === 'points'), JSON.stringify(seen));
  check(`${name}: the opening is not pinned`, !seen.pinned && !seen.headerStays, JSON.stringify(seen));
};

/** The whole story, down and back up, at one size. */
const checkOpening = async (browser, home, width, height) => {
  const name = `opening ${width}x${height}`;
  const { length, violetHalfway } = width > NARROW_WIDTH ? OPENING_WIDE : OPENING_NARROW;
  await browser.setScreen(width, height);
  await browser.visit(home);
  const scrolled = await browser.inPage(`(document.getElementById('opening').offsetHeight - innerHeight) / innerHeight`);
  check(`${name}: scrolls for ${length} screens`, Math.abs(scrolled - length) < 0.01, scrolled);

  // Safari on iPhone colors its own bars from the pinned area, so it needs the dark color itself.
  const barColor = await browser.inPage(`getComputedStyle(document.querySelector('#opening .pinned-area')).backgroundColor`);
  check(`${name}: gives Safari's bars the dark color`, barColor === 'rgb(13, 12, 17)', barColor);
  const start = await scrollOpening(browser, 0);
  check(`${name}: starts with the logo and the words`, looksLikeStart(start), JSON.stringify(start));
  await browser.takePicture(`${name}-0`);
  for (const screens of [0.5, 1, 1.5, 2.25, 2.6]) {
    const seen = await scrollOpening(browser, screens);
    check(`${name}: draws its points at ${screens} screens, clear of the header`, seen.points > 1000 && seen.behindHeader === 0 && seen.headerTop === 0, JSON.stringify(seen));
    await browser.takePicture(`${name}-${screens}`);
  }
  const halfway = await scrollOpening(browser, violetHalfway);
  check(`${name}: the violet screen is halfway up at ${violetHalfway} screens`, Math.abs(halfway.statementTop - height / 2) <= 2, `${halfway.statementTop} of ${height}`);
  await browser.takePicture(`${name}-violet-halfway`);
  const end = await scrollOpening(browser, length);
  check(`${name}: ends on the violet statement`, end.statementTop === 0 && end.wordsHidden, JSON.stringify(end));
  check(`${name}: the header is white over violet`, end.whiteCut === 0 && end.overViolet && end.menuColor === 'rgb(255, 255, 255)' && end.headerTop === 0, JSON.stringify(end));
  await browser.takePicture(`${name}-end`);
  const leaving = await scrollOpening(browser, length + 0.05);
  check(`${name}: the header leaves with the opening`, Math.abs(leaving.headerTop + height * 0.05) <= 1, leaving.headerTop);

  const back = await scrollOpening(browser, violetHalfway);
  check(`${name}: scrolling up takes the violet screen back down`, Math.abs(back.statementTop - height / 2) <= 2 && !back.overViolet, JSON.stringify(back));
  const again = await scrollOpening(browser, 0);
  check(`${name}: scrolling up rebuilds the logo`, looksLikeStart(again) && Math.abs(again.points / start.points - 1) < 0.05, JSON.stringify(again));
  check(`${name}: no errors`, browser.problems.length === 0, browser.problems.join(' | '));
};

/** Hidden buttons must not take the keyboard's focus. */
const checkHiddenButtons = async (browser, home) => {
  await browser.visit(home);
  await scrollOpening(browser, OPENING_WIDE.length);
  const reachable = await browser.inPage(`[...document.querySelectorAll('#opening a')].filter((link) => { link.focus({ preventScroll: true }); return document.activeElement === link; }).length`);
  check('opening: its hidden buttons cannot be reached with Tab', reachable === 0, reachable);
};

const checkNoWebGL = async (browser, home) => {
  const stop = await browser.addEarlyScript(`HTMLCanvasElement.prototype.getContext = () => null`);
  for (const [width, height] of SIZES) {
    const name = `no WebGL ${width}x${height}`;
    await browser.setScreen(width, height);
    await browser.visit(home);
    await checkUnpinned(browser, name, 'still');
    check(`${name}: no errors`, browser.problems.length === 0, browser.problems.join(' | '));
    await browser.takePicture(name);
  }
  await stop();
};

/** A phone can take WebGL away while its tab is in the background. */
const checkLostWebGL = async (browser, home) => {
  await browser.setScreen(1440, 860);
  await browser.visit(home);
  const keepLoser = `window.loser = document.querySelector('#opening canvas').getContext('webgl2').getExtension('WEBGL_lose_context')`;
  await browser.inPage(`${keepLoser}; loser.loseContext()`);
  await sleep(300);
  await browser.inPage('loser.restoreContext()');
  const restored = await scrollOpening(browser, 0);
  check('lost WebGL: the points come back when the browser gives it back', looksLikeStart(restored), JSON.stringify(restored));
  await browser.inPage('loser.loseContext()');
  await sleep(RESTORE_WAIT_MS + 500);
  await checkUnpinned(browser, 'lost WebGL for good', 'still');
};

const checkShortScreens = async (browser, home) => {
  for (const [width, height] of SHORT_SCREENS) {
    const name = `short screen ${width}x${height}`;
    await browser.setScreen(width, height);
    await browser.visit(home);
    await checkUnpinned(browser, name, 'points');
    const seen = await browser.inPage(READ_OPENING);
    check(`${name}: the logo is clear of the words`, seen.points > 1000 && seen.behindHeader === 0 && seen.overButtons === 0, JSON.stringify(seen));
    check(`${name}: no errors and no sideways scrolling`, browser.problems.length === 0 && await browser.inPage('document.documentElement.scrollWidth') <= width, browser.problems.join(' | '));
    await browser.takePicture(name);
  }
};

/** The violet statement's logo must stand clear of its words and the header at the end of the story. */
const checkStatementLogo = async (browser, home) => {
  for (const [width, height] of [...SIZES, ...SIDEWAYS_SCREENS]) {
    const name = `violet statement ${width}x${height}`;
    await browser.setScreen(width, height);
    await browser.visit(home);
    const { length } = width > NARROW_WIDTH ? OPENING_WIDE : OPENING_NARROW;
    const end = await scrollOpening(browser, length);
    const seen = await browser.inPage(`(() => {
      const box = (item) => { const { left, right, top, bottom } = item.getBoundingClientRect(); return { left, right, top, bottom }; };
      const textBox = (item) => { const range = document.createRange(); range.selectNodeContents(item); return box(range); };   // the letters, not the empty space beside them
      const logo = box(document.querySelector('#opening .statement-logo'));
      const words = [...document.querySelectorAll('#opening h2 span, #opening .statement p')].map(textBox);
      return {
        logo,
        overWords: words.filter((word) => logo.left < word.right && logo.right > word.left && logo.top < word.bottom && logo.bottom > word.top).length,
        headerFoot: document.querySelector('header').getBoundingClientRect().bottom,
      };
    })()`);
    const { logo, overWords, headerFoot } = seen;
    check(`${name}: the opening is pinned and ends on it`, end.statementTop === 0 && end.wordsHidden && end.headerTop === 0, JSON.stringify(end));
    check(`${name}: its logo is clear of the words and the header, and on the screen`, logo.bottom - logo.top > 100 && overWords === 0 && logo.top >= headerFoot && logo.bottom <= height && logo.left >= 0 && logo.right <= width, JSON.stringify(seen));
    check(`${name}: no errors`, browser.problems.length === 0, browser.problems.join(' | '));
  }
};

const checkReducedOpening = async (browser, home) => {
  for (const [width, height] of SIZES) {
    const name = `reduced motion ${width}x${height}`;
    await browser.setScreen(width, height);
    await browser.visit(home);
    await checkUnpinned(browser, name, 'points');
    const seen = await browser.inPage(READ_OPENING);
    check(`${name}: the opening draws its still points, clear of the words`, seen.points > 1000 && seen.behindHeader === 0 && seen.overButtons === 0, JSON.stringify(seen));
  }
};

const checkDrawingLoop = async (browser, home) => {
  await browser.visit(home);
  const seen = await browser.inPage(`(async () => {
    const wait = (ms) => new Promise((done) => setTimeout(done, ms));
    const opening = document.getElementById('opening');
    const progress = [];
    let offscreen = 0;
    Parallax.onFrame(opening, () => { throw new Error('made to fail by the check'); });
    const stop = Parallax.onFrame(opening, (frame) => progress.push(frame.progress));
    Parallax.onFrame(document.getElementById('contact'), () => { offscreen += 1; });
    opening.style.height = '300vh';
    await wait(200);
    const top = progress.at(-1);
    scrollTo({ top: innerHeight * 2, behavior: 'instant' });
    await wait(400);
    const bottom = progress.at(-1);
    scrollTo({ top: 0, behavior: 'instant' });
    await wait(400);
    const back = progress.at(-1);
    stop();
    await wait(100);
    const count = progress.length;
    await wait(200);
    return { top, bottom, back, offscreen, stopped: count === progress.length };
  })()`);
  check('progress runs from 0 to 1 and back', seen.top === 0 && seen.bottom === 1 && seen.back === 0, JSON.stringify(seen));
  check('a section off screen does not draw', seen.offscreen === 0, seen.offscreen);
  check('a drawing can be stopped', seen.stopped);
  check('a failing drawing is reported once and does not stop the others', browser.problems.length === 1 && browser.problems[0].includes('A drawing stopped'), browser.problems.join(' | '));
};

/** One click of a mouse wheel must reach the drawings as a glide, not a jump, and never overshoot. */
const checkGlide = async (browser, home) => {
  await browser.visit(home);
  const { travel, target } = await browser.inPage(`(async () => {
    const travel = [];
    const opening = document.getElementById('opening');
    opening.style.height = '300vh';
    Parallax.onFrame(opening, (frame) => travel.push(scrollY - frame.scrollLag));
    await new Promise((done) => setTimeout(done, 200));
    travel.length = 0;
    scrollBy({ top: 100, behavior: 'instant' });
    await new Promise((done) => setTimeout(done, 1500));
    return { travel, target: scrollY };
  })()`);
  const steps = travel.slice(1).map((position, index) => position - travel[index]);
  const largest = Math.max(travel[0], ...steps);
  check('a wheel click glides', largest > 0 && largest < target * 0.5, `largest step ${largest} of ${target}`);
  check('the glide never overshoots and arrives', steps.every((step) => step >= 0) && travel.at(-1) === target, `ended at ${travel.at(-1)} of ${target}`);
};

const checkStillDrawing = async (browser, home) => {
  await browser.visit(home);
  const drawn = await browser.inPage(`(async () => {
    const wait = (ms) => new Promise((done) => setTimeout(done, ms));
    let count = 0, still = false;
    Parallax.onFrame(document.getElementById('opening'), (frame) => { count += 1; still = frame.still; });
    await wait(300);
    const first = count;
    await wait(500);
    const idle = count;
    scrollTo(0, 50);
    await wait(200);
    return { first, idle, after: count, still };
  })()`);
  check('reduced motion: draws a still picture, then only after a change', drawn.still && drawn.first > 0 && drawn.idle === drawn.first && drawn.after > drawn.idle, JSON.stringify(drawn));
  check('reduced motion: menu links jump without gliding', await browser.inPage('getComputedStyle(document.documentElement).scrollBehavior') === 'auto');
};

/** Runs alone, after the others: other work on the computer would make the numbers worse. */
const checkFrameTime = async (browser, home) => {
  for (const [width, height] of SIZES) {
    await browser.setScreen(width, height);
    await browser.visit(home);
    // Scroll through the whole opening, the heaviest drawing on the page, while the frames are timed.
    await browser.inPage(`new Promise((done) => {
      Parallax.frameTimes.length = 0;
      const started = performance.now(), end = document.getElementById('opening').offsetHeight - innerHeight;
      const scroll = () => {
        const share = Math.min(1, (performance.now() - started) / ${TIMED_SCROLL_MS});
        scrollTo({ top: end * share, behavior: 'instant' });
        if (share < 1) requestAnimationFrame(scroll); else done();
      };
      scroll();
    })`);
    const times = await browser.inPage('[...Parallax.frameTimes].sort((a, b) => a - b)');
    const slowest = times[Math.floor(times.length * 0.95)];   // all but the slowest 1 in 20
    check(`${width}x${height}: own code under ${MAX_FRAME_MS} ms a frame`, slowest < MAX_FRAME_MS, `${slowest} ms over ${times.length} frames`);
  }
};

const checkScriptsOff = async (browser, home, contact) => {
  await browser.setScripts(false);
  await browser.visit(home);
  const words = await browser.inPage(`[...document.querySelectorAll('main > section')].filter((section) => section.innerText.trim() && getComputedStyle(section).visibility === 'visible').length`);
  check('scripts off: every section shows its words', words === SECTIONS.length, words);
  await checkUnpinned(browser, 'scripts off', 'still');
  await browser.takePicture('scripts-off');
  await checkOldContactLink(browser, contact, ' with scripts off');
};

const checkSizes = async (browser, home, mode) => {
  for (const [width, height] of SIZES) await checkLayout(browser, home, width, height, mode);
};

const run = async () => {
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
  const home = `http://127.0.0.1:${server.address().port}/`;
  const contact = `${home}contact.html`;
  const groups = {
    // The largest screens take longest, so they start first.
    ...Object.fromEntries([...SIZES].sort((a, b) => b[0] * b[1] - a[0] * a[1]).map(([width, height]) => (
      [`opening-${width}x${height}`, (browser) => checkOpening(browser, home, width, height)]
    ))),
    sizes: (browser) => checkSizes(browser, home, ''),
    'reduced-motion': async (browser) => {
      await browser.setReducedMotion(true);
      await checkSizes(browser, home, '-reduced-motion');
      await browser.setScreen(1440, 860);
      await checkStillDrawing(browser, home);
      await checkReducedOpening(browser, home);
    },
    links: async (browser) => {
      await checkMenuLinks(browser, home);
      await checkKeyboard(browser, home);
      await checkOldContactLink(browser, contact, '');
      await checkLateGrowth(browser, contact);
    },
    loop: async (browser) => {
      await checkHeaderTrack(browser, home);
      await checkDrawingLoop(browser, home);
      await checkGlide(browser, home);
      await checkScriptsOff(browser, home, contact);
    },
    'violet-statement': (browser) => checkStatementLogo(browser, home),
    'opening-fallbacks': async (browser) => {
      await checkHiddenButtons(browser, home);
      await checkNoWebGL(browser, home);
      await checkShortScreens(browser, home);
      await checkLostWebGL(browser, home);
    },
  };
  const names = [...Object.keys(groups), 'timing'];
  if (onlyFlag > 0 && !names.includes(onlyGroup)) throw new Error(`--only needs one of: ${names.join(', ')}`);
  const isWanted = (name) => onlyFlag < 0 || name === onlyGroup;
  const waiting = Object.entries(groups).filter(([name]) => isWanted(name)).map(([, group]) => group);
  await Promise.all(Array.from({ length: BROWSERS_AT_ONCE }, async () => {
    while (waiting.length) {
      const group = waiting.shift();
      const browser = await openBrowser();
      await group(browser);
      browser.close();
    }
  }));
  if (isWanted('timing')) await checkFrameTime(await openBrowser(), home);
};

setTimeout(() => { console.log('FAIL  timed out'); finish(1); }, TIME_LIMIT_MS).unref();
try {
  await run();
  console.log(failures.length ? `${failures.length} of ${checksRun} checks failed` : `All checks passed (${checksRun})`);
  await finish(failures.length ? 1 : 0);
} catch (error) {
  console.log('FAIL  the checks could not finish:', error.stack);
  await finish(1);
}
