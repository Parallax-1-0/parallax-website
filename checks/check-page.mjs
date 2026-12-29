// Checks the page in a private copy of Chrome. Needs Node 22 or later and Google Chrome on a Mac.
//
//   node checks/check-page.mjs                    run every check
//   node checks/check-page.mjs --pictures FOLDER  also save a picture of each section at each size
//   node checks/check-page.mjs --only NAME        run one group: sizes, reduced-motion, links, loop,
//                                                 violet-statement, opening-fallbacks, how-labels,
//                                                 how-still, how-buttons, how-pace, how-pace-phone, build-lines,
//                                                 build-lines-2, build-still,
//                                                 build-changes, closing-words, closing-words-2,
//                                                 closing-still, closing-changes, cursor,
//                                                 cursor-changes, sideways, sideways-closing,
//                                                 spoken, spoken-phone, timing, or
//                                                 opening-1440x860, how-1440x860, build-1440x860
//                                                 and closing-1440x860 (or another size)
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
// What the timing check scrolls through: from which section to which, how many screens early the first starts to draw, and for how long.
const TIMED_SECTIONS = [['opening', 'opening', 0, 1200], ['how-it-works', 'how-it-works', 0, 1200], ['what-we-build', 'what-we-build', 0.6, 1200], ['candlesticks', 'contact', 0.6, 1800]];
const MAX_FRAME_MS = 4;           // our own code's share of a frame, from the build plan
const NARROW_WIDTH = 900;         // the opening is shorter up to here, as in sections/opening/opening.css
// The opening's length, and where its violet screen is halfway up, in screens of scrolling. From the approved mockup.
const OPENING_WIDE = { length: 4, violetHalfway: 3.52 };
const OPENING_NARROW = { length: 4.72, violetHalfway: 3.92 };   // longer than the mockup's 3.72, for flicks of the finger
// "How it works": its length in screens of scrolling, and up to which width the shorter one applies. Longer than the mockup's 6.6 and 5.6.
const HOW_WIDE = 12.3;
const HOW_NARROW = 10.55;
const HOW_NARROW_WIDTH = 860;
const HOW_STORY = 5.6;            // STORY_LENGTH in sections/how-it-works/how-it-works.js: the same distance, counted in steps
const HOW_STEP_LENGTHS = [1, 1, 1.8, 2, 1.8, 1.3];   // STEP_LENGTHS in how-it-works.js: how much scrolling each step gets
const HOW_FINISHED = 0.5;         // by this place in a step its picture is finished
// Each step's heading, and labels that its finished picture must show.
const HOW_STEPS = [
  { heading: 'Read the market', labels: ['Filing published', 'News report', 'Something changed'] },
  { heading: 'Map the connections', labels: ['Data center operator', 'Utility', 'Grid builder', 'Transformer maker', 'Steel supplier', 'Mine'] },
  { heading: 'Write the thesis', labels: ['Transformer maker', 'Data centers need more power.', 'Utilities are ordering more transformers.', 'Few plants can make them.', 'Contract, March', 'Company filing, April', 'Trade report, May'] },
  { heading: 'Challenge it', labels: ['What if demand slows?', 'What if orders are canceled?', 'What if new plants open?', 'Is it already in the price?', 'Holds', 'Weakest point', 'Demand', 'Orders', 'Supply', 'Price', 'Size requested', 'Approved', 'Declined'] },
  { heading: 'Execute', labels: ['Price', 'The order, in parts', 'Everyone else’s trades', 'Sent in parts'] },
  { heading: 'Manage the position', labels: ['The position', 'Few plants can make them', 'Demand is rising', 'Orders are growing', 'Prices have barely reacted', 'Still true'] },
];
const HOW_LABEL_SCREENS = [...SIZES, ...SIDEWAYS_SCREENS, [610, 640], [700, 700], [800, 640], [860, 700], [360, 640], [340, 640], [320, 620]];   // the approved mockup's labels ran into each other on some of these
// "What we build": the cards' titles, and what each card does at places in the story, counted in screens since the
// section reached the top. w is waiting, d is drawing, f is finished. From STORY in sections/what-we-build/what-we-build.js.
const BUILD_CARDS = ['Novel research engines', 'Investment pipelines', 'Reasoning on the record'];
const BUILD_STATES = { w: 'waiting', d: 'drawing', f: 'finished' };
const BUILD_PINNED_STOPS = [[-0.7, 'www'], [0.1, 'dww'], [0.45, 'ddw'], [0.9, 'fdw'], [1.2, 'fdd'], [1.6, 'ffd'], ['end', 'fff']];
const BUILD_LINE_SCREENS = [...SIZES, ...SHORT_SCREENS, [900, 560], [610, 640], [700, 700], [800, 640], [360, 640], [340, 640], [320, 620], [880, 900], [1024, 1366], [2560, 1300]];
const BUILD_EMPTY_AT_MOST = 0.18;   // of the screen, under the cards while they are pinned
// The closing sequence: candlesticks, pods and contact. Lengths and places are in screens since a section reached the
// top, from STORY_LENGTH and RESTS_AT in the three sections' scripts.
const CLOSING = { candlesticks: { length: 2.05, restsAt: 1.35 }, pods: { length: 1.8, restsAt: 1.36 }, contact: { length: 1.3, restsAt: 1.18 } };
const CLOSING_IDS = Object.keys(CLOSING);
const POD_NAMES = ['Frontier', 'Value macro', 'Social arbitrage'];
const EMAIL_LINK = 'mailto:info@parallaxfundai.com';
// Where to stop, and which words show there: the number of the caption, H for the pods' heading, 1 to 3 for the pods, W for the contact words.
const CLOSING_STOPS = [
  ['candlesticks', -0.3, 'caption 1'], ['candlesticks', 0.2, 'caption 1'], ['candlesticks', 0.6, 'caption 2'], ['candlesticks', 0.85, 'caption 2'], ['candlesticks', 1.35, 'caption 3'], ['candlesticks', 1.8, ''],
  ['pods', 0.1, ''], ['pods', 0.35, 'H'], ['pods', 1.36, 'H 1 2 3'], ['pods', 1.7, ''],
  ['contact', 0.4, ''], ['contact', 1.18, 'W'], ['contact', 1.3, 'W'],
];
const CLOSING_WORD_SCREENS = [...SIZES, ...SHORT_SCREENS, ...SIDEWAYS_SCREENS, [610, 640], [700, 700], [701, 560], [800, 640], [360, 640], [340, 640], [320, 620], [568, 320], [667, 375], [820, 1180], [1024, 1366], [2560, 1300]];
const SMALLEST_POD_PICTURE = 20;  // pixels high; the flattest picture on the smallest phone
const SMALLEST_ARM = 50;          // and the robotic arm there
const ENOUGH_INK = 40;            // of 38,400 pixels in a small copy of a picture: it is not empty
const FAST_SCROLL = 0.11;         // screens in one frame, a hard flick of the wheel
const JOIN_CHANGES_AT_MOST = 0.0012;   // of the picture's pixels, where one section takes over from the last
const JOIN_MOVES_WITHIN = 0.15;        // screens before and after that place, where the picture must already look different
const ARM_CYCLE_SECONDS = 38.4;   // six moves of 6.4 seconds, as in sections/pods/pods.js
const RESTORE_WAIT_MS = 2000;     // how long the opening waits for WebGL to come back
const SETTLE_MS = 200;            // for the first drawing, after the page has loaded; the fonts are waited for as long as they take
const BROWSERS_AT_ONCE = 8;       // with many more, pages load too slowly and the checks time out
const ANSWER_LIMIT_MS = 15_000;
const TIME_LIMIT_MS = 120_000;
const FILE_TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };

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
  const browser = { problems: [], requests: [], heldRequests: [] };   // errors the page reported and addresses it asked for, since the last visit, and requests held back by a check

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
    } else if (method === 'Network.requestWillBeSent') {
      browser.requests.push(params.request.url);
    } else if (method === 'Page.loadEventFired') {
      loaded();
    } else if (method === 'Fetch.requestPaused') {
      browser.heldRequests.push({ id: params.requestId, address: params.request.url });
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
    /** The real mouse of this Chrome. `held` is the button that is down meanwhile. */
    moveMouse: (x, y, held = 'none') => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: held, buttons: held === 'left' ? 1 : 0 }),
    pressMouse: (x, y, button = 'left') => send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, buttons: button === 'left' ? 1 : 2, clickCount: 1 }),
    releaseMouse: (x, y, button = 'left') => send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, clickCount: 1 }),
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
      browser.requests = [];
      await open(address);
      await sleep(SETTLE_MS);
      for (let tries = 0; tries < 100 && await inPage('document.fonts.status') !== 'loaded'; tries += 1) await sleep(50);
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
      return inPage(`Math.round(document.getElementById('${id}').getBoundingClientRect().top) + 0`);   // + 0 because Chrome cannot send back a -0
    },
  });
  for (const domain of ['Runtime', 'Page', 'Log', 'Network']) await send(`${domain}.enable`);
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
    titles: document.querySelectorAll('h1:not([aria-hidden])').length,   // that are read; shared/spoken-words.js can make a copy
    contentWidth: document.documentElement.scrollWidth,
    fonts: [...document.fonts].filter(({ status }) => status === 'loaded').map(({ family }) => family.replaceAll('"', '')),
    trademark: document.querySelector('footer').innerText.includes('NVIDIA Corporation'),
    menu: [...document.querySelectorAll('header nav a')].map((link) => {
      const box = link.getBoundingClientRect();
      return box.height >= 44 && box.left >= 0 && box.right <= innerWidth && box.top >= 0;
    }),
  })`);
  check(`${name}: sections in page order`, page.order.join() === SECTIONS.join(), page.order.join());
  check(`${name}: every section has a name`, page.unnamed.length === 0, page.unnamed.join());
  check(`${name}: one main heading`, page.titles === 1, page.titles);
  const outside = browser.requests.filter((address) => !address.startsWith(home) && !address.startsWith('data:'));
  check(`${name}: asks no other server for anything`, browser.requests.length > 1 && outside.length === 0, outside.join());
  check(`${name}: its fonts are loaded`, ['Geist', 'Geist Mono', 'Inter'].every((family) => page.fonts.includes(family)), page.fonts.join());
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

/** Links to the contact section land where its logo is finished, which is further down while it is pinned. Without
    scripts the section is short and last, so the page may end first; then all of it must show. @returns {number} pixels from there */
const awayFromContact = async (browser) => {
  const top = await browser.topOf('contact');
  return top + await browser.inPage(`(() => {
    const section = document.getElementById('contact');
    const isAtFoot = scrollY + innerHeight >= document.documentElement.scrollHeight - 1;
    if (section.classList.contains('is-pinned')) return Math.round(innerHeight * ${CLOSING.contact.restsAt});
    return !section.classList.contains('is-still') && isAtFoot && ${top} > 0 && section.getBoundingClientRect().bottom <= innerHeight ? ${-top} : 0;
  })()`);
};

const checkMenuLinks = async (browser, home) => {
  await browser.visit(home);
  for (const id of MENU) {
    await browser.inPage(`document.querySelector('header a[href="#${id}"]').click()`);
    const away = await awayFromContact(browser);
    check(`menu link lands on ${id}, with its logo finished`, Math.abs(away) <= 1, `${away}px away`);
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
  check('Enter on Contact lands on contact', Math.abs(await awayFromContact(browser)) <= 1);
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
  const away = await awayFromContact(browser);
  check(`old contact link lands on the section${mode}`, Math.abs(away) <= 1, `${away}px away`);
};

/** Later sections get much taller when their scripts start. The old contact link must still land right. */
const checkLateGrowth = async (browser, contact) => {
  const stop = await browser.addEarlyScript(`addEventListener('DOMContentLoaded', () => { const opening = document.getElementById('opening'); if (opening) opening.style.height = '900vh'; })`);
  await browser.visit(contact);
  const away = await awayFromContact(browser);
  check('old contact link still lands when sections grow while loading', Math.abs(away) <= 1, `${away}px away`);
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
/** Wait until a section's drawing has caught up with the scroll position. */
const waitForDrawing = (browser, id) => browser.inPage(`new Promise((done) => {
  let settled = 0;
  let lastShare = '';
  const stop = Parallax.onFrame(document.getElementById('${id}'), (frame) => {
    // The story of "How it works" goes on for a moment after the page has stopped. Its step button shows how far it is.
    const share = document.querySelector('.step-buttons [aria-current]')?.style.getPropertyValue('--share') ?? '';
    settled = frame.scrollLag === 0 && share === lastShare ? settled + 1 : 0;
    lastShare = share;
    if (settled === 3) { stop(); done(); }
  });
})`);
/** Jump to a place in the opening, in screens of scrolling, and wait until the drawing has caught up. */
const scrollOpening = async (browser, screens) => {
  await browser.inPage(`scrollTo({ top: innerHeight * ${screens}, behavior: 'instant' })`);
  await waitForDrawing(browser, 'opening');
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
    await checkHowWords(browser, name.replace('WebGL', 'canvas'), { withPictures: false });   // the same switch takes this section's canvas away
    await passClosing(browser);
    await checkClosingFinished(browser, name.replace('WebGL', 'canvas'), { withPictures: false });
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
      const words = [...document.querySelectorAll('#opening .statement :is(h2 span, p)')].map(textBox);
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

/* ---- How it works ---- */
/** Runs before the page's own code and notes what each picture of this section paints: the labels a visitor
    can read, where they are, where the line starts, and how many painting calls there were. */
const RECORD_HOW = `(() => {
  const paint = CanvasRenderingContext2D.prototype;
  const READABLE = 0.35;
  const isOurs = (context) => context.canvas.closest('#how-it-works');
  const wrap = (name, note) => {
    const original = paint[name];
    paint[name] = function (...args) {
      if (isOurs(this)) note(this, ...args);
      return original.apply(this, args);
    };
  };
  wrap('clearRect', (context) => { context.canvas.painted = { labels: [], calls: 0, lineFromTop: false }; });
  wrap('moveTo', (context, x, y) => { if (y === 0 && context.canvas.painted) context.canvas.painted.lineFromTop = true; });
  for (const name of ['stroke', 'fill', 'fillRect', 'strokeRect']) wrap(name, (context) => { if (context.canvas.painted) context.canvas.painted.calls += 1; });
  wrap('fillText', (context, words, x, y) => {
    if (!context.canvas.painted || context.globalAlpha < READABLE) return;
    const size = context.measureText(words);
    const { a: ratio, e: moved } = context.getTransform();
    const left = x + moved / ratio;
    context.canvas.painted.labels.push({
      words, left: left - size.actualBoundingBoxLeft, right: left + size.actualBoundingBoxRight,
      top: y - size.actualBoundingBoxAscent, bottom: y + size.actualBoundingBoxDescent,
    });
  });
})()`;
/** Labels that run into each other or off the picture. */
const findClashes = ({ labels, width }) => labels.flatMap((one, index) => [
  ...(one.left < -1 || one.right > width + 1 ? [`"${one.words}" is cut off`] : []),
  ...labels.slice(index + 1)
    .filter((other) => other.words !== one.words && one.left < other.right && other.left < one.right && one.top < other.bottom && other.top < one.bottom)
    .map((other) => `"${one.words}" runs into "${other.words}"`),
]);
const howMissing = (seen, step) => HOW_STEPS[step].labels.filter((label) => !seen.labels.some(({ words }) => words === label));

const READ_HOW = `(() => {
  const section = document.getElementById('how-it-works');
  for (const change of section.getAnimations({ subtree: true })) change.finish();
  const items = [...section.querySelectorAll('.steps > li')];
  const canvas = section.querySelector('.moving-picture');
  const pinned = section.querySelector('.pinned-area').getBoundingClientRect();
  const inside = (item) => { const words = document.createRange(); words.selectNodeContents(item); const box = words.getBoundingClientRect(); return box.left >= 0 && box.right <= innerWidth && box.top >= pinned.top && box.bottom <= pinned.bottom; };
  return {
    pinnedTop: Math.round(pinned.top),
    headings: items.filter((item) => getComputedStyle(item).opacity === '1').map((item) => item.querySelector('h3').textContent),
    wordsFit: items.every((item) => [...item.querySelectorAll('h3, .step-text')].every(inside)),
    current: [...section.querySelectorAll('button')].flatMap((button, index) => (button.getAttribute('aria-current') === 'step' ? [index] : [])),
    note: section.querySelector('.picture-note').innerText,
    width: canvas.clientWidth,
    ...canvas.painted,
  };
})()`;
/** How far through the section's scrolling a place in the story is. @param {number} story in steps @returns {number} 0 to 1 */
const howShareAt = (story) => {
  const lengthAt = (place) => HOW_STEP_LENGTHS.reduce((sum, length, step) => sum + length * Math.min(1, Math.max(0, place - step)), 0);
  return lengthAt(story) / lengthAt(HOW_STORY);
};
/** Go to a place in the section, counted in steps, and read what it shows. Below 0 is before it is pinned, in screens.
    It comes from the top or the foot of the page in one jump, because the drawing would glide for a second from closer by. */
const scrollHow = async (browser, story, from = 'top') => {
  await browser.inPage(`(async () => {
    scrollTo({ top: ${from === 'top' ? 0 : 'document.documentElement.scrollHeight'}, behavior: 'instant' });
    for (let frames = 0; frames < 2; frames += 1) await new Promise(requestAnimationFrame);
    const section = document.getElementById('how-it-works');
    const top = section.getBoundingClientRect().top + scrollY;
    const distance = section.offsetHeight - section.querySelector('.pinned-area').clientHeight;
    scrollTo({ top: ${story} < 0 ? top + innerHeight * ${story} : top + distance * ${howShareAt(story)}, behavior: 'instant' });
  })()`);
  await waitForDrawing(browser, 'how-it-works');
  return browser.inPage(READ_HOW);
};
const summary = (seen) => JSON.stringify({ ...seen, labels: seen.labels?.map(({ words }) => words) });

/** All six steps, down and back up, at one size. */
const checkHow = async (browser, home, width, height) => {
  const name = `how it works ${width}x${height}`;
  await browser.addEarlyScript(RECORD_HOW);
  await browser.setScreen(width, height);
  await browser.visit(home);
  const length = width > HOW_NARROW_WIDTH ? HOW_WIDE : HOW_NARROW;
  const scrolled = await browser.inPage(`(document.getElementById('how-it-works').offsetHeight - innerHeight) / innerHeight`);
  check(`${name}: scrolls for ${length} screens`, Math.abs(scrolled - length) < 0.01, scrolled);
  const barColor = await browser.inPage(`getComputedStyle(document.querySelector('#how-it-works .pinned-area')).backgroundColor`);
  check(`${name}: gives Safari's bars the dark color`, barColor === 'rgb(13, 12, 17)', barColor);

  /** The violet screen must touch this section, with the line coming down out of it. */
  const checkHandOver = async (direction, from) => {
    const seen = await scrollHow(browser, -0.5, from);
    const gap = await browser.inPage(`document.getElementById('how-it-works').getBoundingClientRect().top - document.querySelector('#opening .statement').getBoundingClientRect().bottom`);
    check(`${name}: the line comes out of the violet screen, coming from ${direction}`, Math.abs(gap) < 1 && seen.lineFromTop && seen.pinnedTop === Math.round(height / 2), `gap ${gap}, ${summary(seen)}`);
    return seen;
  };
  const arriving = await checkHandOver('above', 'top');
  await browser.takePicture(`${name}-hand-over`);
  const down = [];
  for (let step = 0; step < HOW_STEPS.length; step += 1) {
    const { heading } = HOW_STEPS[step];
    const seen = await scrollHow(browser, step + HOW_FINISHED);
    down.push(seen);
    check(`${name}: step ${step + 1} shows only its own words, inside the screen`, seen.headings.join() === heading && seen.wordsFit && seen.pinnedTop === 0, summary(seen));
    check(`${name}: step ${step + 1} marks its button`, seen.current.join() === `${step}`, seen.current.join());
    check(`${name}: step ${step + 1} has finished its picture`, howMissing(seen, step).length === 0, `missing ${howMissing(seen, step).join(', ')}`);
    check(`${name}: step ${step + 1} says it is an illustration`, seen.note === 'Illustration only, not market data', seen.note);
    await browser.takePicture(`${name}-step-${step + 1}`);
  }
  const end = await scrollHow(browser, HOW_STORY);
  check(`${name}: ends with the position reviewed`, end.labels.some(({ words }) => words === 'Position reviewed') && end.labels.some(({ words }) => words === 'No longer true'), summary(end));
  await browser.takePicture(`${name}-end`);

  for (let step = HOW_STEPS.length - 1; step >= 0; step -= 1) {
    const seen = await scrollHow(browser, step + HOW_FINISHED, 'foot');
    const isSame = seen.calls === down[step].calls && summary({ ...seen, calls: 0 }) === summary({ ...down[step], calls: 0 });
    check(`${name}: step ${step + 1} is the same when scrolling back up`, isSame, `${summary(down[step])} became ${summary(seen)}`);
  }
  const leaving = await checkHandOver('below', 'foot');
  check(`${name}: the hand-over is the same in both directions`, leaving.calls === arriving.calls, `${arriving.calls} and ${leaving.calls} painting calls`);
  check(`${name}: no errors`, browser.problems.length === 0, browser.problems.join(' | '));
};

/** Labels must not run into each other, at ordinary sizes and in windows of an unusual shape. */
const checkHowLabels = async (browser, home) => {
  await browser.addEarlyScript(RECORD_HOW);
  await browser.visit(home);
  for (const [width, height] of HOW_LABEL_SCREENS) {   // one visit, so this also checks that a new window size is measured again
    const name = `how it works labels ${width}x${height}`;
    await browser.setScreen(width, height);
    await sleep(100);
    const isPinned = await browser.inPage(`document.getElementById('how-it-works').classList.contains('is-pinned')`);
    const pictures = [];
    if (isPinned) for (let step = 0; step < HOW_STEPS.length; step += 1) pictures.push(await scrollHow(browser, step + HOW_FINISHED));
    else pictures.push(...await readStillPictures(browser));
    const clashes = pictures.flatMap((picture, step) => findClashes(picture).map((clash) => `step ${step + 1}: ${clash}`));
    if (isPinned) check(`${name}: every heading and text is inside the screen`, pictures.every(({ wordsFit }) => wordsFit));
    check(`${name}: no label is cut off or runs into another`, pictures.every(({ labels }) => labels.length > 0) && clashes.length === 0, clashes.join(' | '));
    check(`${name}: no errors`, browser.problems.length === 0, browser.problems.join(' | '));
  }
};

/** What the six still pictures show. */
const readStillPictures = async (browser) => {
  // Just past all six: with reduced motion they are drawn once, and on a short screen a picture that has passed is finished.
  await browser.inPage(`scrollBy({ top: document.getElementById('how-it-works').getBoundingClientRect().bottom - 5, behavior: 'instant' })`);
  await sleep(200);
  return browser.inPage(`[...document.querySelectorAll('#how-it-works .still-picture canvas')].map((canvas) => ({ labels: [], calls: 0, ...canvas.painted, width: canvas.clientWidth }))`);
};
/** Every heading and paragraph, one under the other, with nothing pinned. */
const READ_HOW_WORDS = `(() => {
  const section = document.getElementById('how-it-works');
  const shows = (item) => { const box = item.getBoundingClientRect(); const style = getComputedStyle(item); return box.width > 0 && box.height > 0 && box.left >= 0 && box.right <= innerWidth && style.visibility === 'visible' && getComputedStyle(item.closest('li')).opacity === '1'; };
  const words = [...section.querySelectorAll('h3, .step-text')];
  const tops = words.map((item) => item.getBoundingClientRect().top);
  return {
    count: words.filter(shows).length,
    inOrder: tops.every((top, index) => index === 0 || top > tops[index - 1]),
    pinned: getComputedStyle(section.querySelector('.pinned-area')).position === 'sticky',
    described: [...section.querySelectorAll('.picture-description')].filter((item) => item.textContent.length > 40 && getComputedStyle(item).display !== 'none').length,
    pictures: [...section.querySelectorAll('canvas')].filter((canvas) => canvas.getBoundingClientRect().height > 0).length,
    buttons: [...section.querySelectorAll('button')].filter((button) => button.getBoundingClientRect().height > 0).length,
  };
})()`;
const checkHowWords = async (browser, name, { withPictures }) => {
  const seen = await browser.inPage(READ_HOW_WORDS);
  const shown = withPictures ? HOW_STEPS.length : 0;
  check(`${name}: all the words of "How it works" show, one step under the other`, seen.count === HOW_STEPS.length * 2 && seen.inOrder && !seen.pinned, JSON.stringify(seen));
  check(`${name}: "How it works" describes its pictures for screen readers`, seen.described === HOW_STEPS.length, seen.described);
  check(`${name}: "How it works" shows ${withPictures ? 'six still pictures and its buttons' : 'no empty pictures or dead buttons'}`, seen.pictures === shown && seen.buttons === shown, JSON.stringify(seen));
};

/** Finished pictures for reduced motion, and for screens too short to pin. */
const checkHowStill = async (browser, home) => {
  await browser.addEarlyScript(RECORD_HOW);
  for (const [width, height, isReduced] of [...SIZES.map((size) => [...size, true]), ...SHORT_SCREENS]) {
    const name = `how it works still ${width}x${height}`;
    await browser.setReducedMotion(Boolean(isReduced));
    await browser.setScreen(width, height);
    await browser.visit(home);
    const pictures = await readStillPictures(browser);
    await checkHowWords(browser, name, { withPictures: true });
    const missing = pictures.flatMap((picture, step) => howMissing(picture, step).map((label) => `step ${step + 1}: ${label}`));
    check(`${name}: every picture is finished`, missing.length === 0 && pictures.at(-1).labels.some(({ words }) => words === 'Position reviewed'), missing.join(', '));
    const clashes = pictures.flatMap(findClashes);
    check(`${name}: no label is cut off or runs into another`, clashes.length === 0, clashes.join(' | '));
    await browser.inPage(`document.querySelectorAll('#how-it-works button')[3].click()`);
    await sleep(100);
    const top = await browser.inPage(`Math.round(document.querySelectorAll('#how-it-works .steps > li')[3].getBoundingClientRect().top)`);
    check(`${name}: a step button goes to its picture`, top >= 0 && top <= 20, `${top}px from the top`);
    await browser.takePicture(name);
    check(`${name}: no errors and no sideways scrolling`, browser.problems.length === 0 && await browser.inPage('document.documentElement.scrollWidth') <= width, browser.problems.join(' | '));
  }
  await browser.setReducedMotion(false);
};

/** The step buttons, with the mouse and with the keyboard, and a change of screen size part way. */
const checkHowButtons = async (browser, home) => {
  await browser.addEarlyScript(RECORD_HOW);
  await browser.visit(home);
  await scrollHow(browser, HOW_FINISHED);
  const settle = async () => {
    await sleep(150);          // a jump first fades the picture out
    await browser.topOf('how-it-works');
    await waitForDrawing(browser, 'how-it-works');
    return browser.inPage(READ_HOW);
  };
  for (const step of [5, 0, 1, 2, 3, 4, 2, 5, 4]) {   // far jumps, neighbors, and backwards
    await browser.inPage(`document.querySelectorAll('#how-it-works button')[${step}].click()`);
    const seen = await settle();
    check(`how it works: button ${step + 1} lands on its finished picture`, seen.pinnedTop === 0 && seen.headings.join() === HOW_STEPS[step].heading && howMissing(seen, step).length === 0, summary(seen));
    check(`how it works: button ${step + 1} leaves the picture visible`, await browser.inPage(`!document.querySelector('#how-it-works .is-jumping')`));
  }

  // Tab from the opening's last link reaches button 1 and brings its picture into place.
  await browser.visit(home);
  await browser.inPage(`document.querySelector('#opening .button-outline').focus()`);
  await browser.pressKey('Tab', 9);
  const first = await settle();
  check('how it works: Tab reaches the first button and shows its step', await browser.inPage(`document.activeElement === document.querySelector('#how-it-works button')`) && first.pinnedTop === 0 && first.headings.join() === HOW_STEPS[0].heading, summary(first));
  check('how it works: the focused button has a visible outline', await browser.inPage('getComputedStyle(document.activeElement).outlineStyle === "solid"'));
  await browser.takePicture('how-it-works-keyboard');
  for (let press = 0; press < 3; press += 1) await browser.pressKey('Tab', 9);
  await browser.pressKey('Enter', 13);
  const fourth = await settle();
  check('how it works: Enter on button 4 shows step 4', fourth.headings.join() === HOW_STEPS[3].heading && fourth.pinnedTop === 0, summary(fourth));

  // Someone reading step 4 stays at step 4 when the window becomes too short to pin.
  await browser.setScreen(1440, 500);
  await sleep(300);
  const top = await browser.inPage(`Math.round(document.querySelectorAll('#how-it-works .steps > li')[3].getBoundingClientRect().top)`);
  check('how it works: a shorter window keeps the reader at the same step', top >= 0 && top <= 20, `${top}px from the top`);
  // Someone who then reads on to step 5 is at step 5 when the window is tall enough to pin again.
  await browser.inPage(`document.querySelectorAll('#how-it-works .steps > li')[4].scrollIntoView({ behavior: 'instant' })`);
  await sleep(300);
  await browser.setScreen(1440, 860);
  await sleep(300);
  const taller = await settle();
  check('how it works: a taller window keeps the reader at the same step', taller.pinnedTop === 0 && taller.headings.join() === HOW_STEPS[4].heading, summary(taller));
  // While pinned, every place in the story stays the same place, and so does the edge of the section.
  const readPlace = () => browser.inPage(`(() => {
    const section = document.getElementById('how-it-works');
    const { top, bottom, height } = section.getBoundingClientRect();
    if (top > 0) return -top / innerHeight;
    return bottom >= innerHeight ? -top / (height - innerHeight) : 2 - bottom / innerHeight;
  })()`);
  for (const [place, sizes] of [[-0.3, [[1440, 760]]], [1.5, [[1440, 760], [1440, 700], [1000, 700], [800, 900]]], [3.5, [[1440, 760], [1300, 1000]]], [5.5, [[1440, 760], [1440, 700]]], [HOW_STORY + 0.3, [[1440, 760]]]]) {
    await browser.setScreen(1440, 860);
    await sleep(200);
    await scrollHow(browser, Math.min(place, HOW_STORY));
    if (place > HOW_STORY) await browser.inPage(`scrollBy({ top: innerHeight * ${place - HOW_STORY}, behavior: 'instant' })`);
    await waitForDrawing(browser, 'how-it-works');
    for (const [width, height] of [...sizes, [1440, 860]]) {
      await browser.setScreen(width, height);
      await sleep(200);
      const now = await readPlace();
      check(`how it works: a window of ${width}x${height} keeps the reader at ${place.toFixed(1)}`, Math.abs(now - (place < 0 ? place : place > HOW_STORY ? 1 + place - HOW_STORY : howShareAt(place))) < 0.004, now);
    }
  }
  // Only someone who has the section at the middle of the screen is reading it. Others are not pulled into it.
  for (const [place, isReading] of [[0.6, false], [0.4, true]]) {
    await browser.setScreen(390, 844);
    await browser.visit(home);
    await browser.inPage(`(() => {
      window.pulls = 0;
      const original = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function (...args) { if (this.closest('#how-it-works')) window.pulls += 1; return original.apply(this, args); };
      scrollTo({ top: document.getElementById('how-it-works').getBoundingClientRect().top + scrollY - innerHeight * ${place}, behavior: 'instant' });
    })()`);
    await waitForDrawing(browser, 'how-it-works');
    await browser.setScreen(390, 600);
    await sleep(300);
    const seen = await browser.inPage(`({ pulls: window.pulls, isStill: document.getElementById('how-it-works').classList.contains('is-still') })`);
    check(`how it works: a shorter window ${isReading ? 'keeps' : 'does not pull in'} someone with the section ${isReading ? 'above' : 'below'} the middle`, seen.isStill && seen.pulls === (isReading ? 1 : 0), JSON.stringify(seen));
  }
  check('how it works buttons: no errors', browser.problems.length === 0, browser.problems.join(' | '));
};

/* ---- What we build ---- */
/** What the section shows: each card's state and place, and every visible line of its unfinished drawings, written as text. */
const READ_BUILD = `(() => {
  const section = document.getElementById('what-we-build');
  for (const change of section.getAnimations({ subtree: true })) change.finish();
  const cards = [...section.querySelectorAll('.card')];
  const box = (item) => { const { left, right, top, bottom } = item.getBoundingClientRect(); return { left, right, top, bottom }; };
  const shows = (item) => { for (let up = item; up !== section; up = up.parentNode) if (up.style.display === 'none' || up.style.opacity === '0') return false; return true; };
  const write = (item) => item.tagName + [...item.attributes].map(({ name, value }) => name + '=' + value).sort().join(' ');
  return {
    isMoving: section.classList.contains('is-moving'),
    isPinned: section.classList.contains('is-pinned'),
    states: cards.map((card) => ['waiting', 'drawing', 'finished'].filter((state) => card.classList.contains('is-' + state)).join('+')),
    wordsShow: cards.map((card) => ['h3', 'p', '.card-number'].every((name) => getComputedStyle(card.querySelector(name)).opacity === '1')),
    pictures: cards.map((card) => ['.finished-drawing', '.moving-drawing'].map((name) => { const item = card.querySelector(name); return item && getComputedStyle(item).display !== 'none' && getComputedStyle(item).visibility === 'visible' && item.getBoundingClientRect().height > 40; }).map(Boolean)),
    lines: cards.map((card) => (card.classList.contains('is-drawing') ? card.style.cssText + [...card.querySelectorAll('.moving-drawing :is(path, circle, rect), .card-outline > :is(path, rect)')].filter(shows).map(write).join('|') : '')),
    cards: cards.map(box),
    row: section.querySelector('.cards').style.transform,
    heading: box(section.querySelector('h2')),
    section: box(section),
    before: box(section.previousElementSibling).bottom,
  };
})()`;
const statesOf = (seen) => seen.states.map((state) => state[0]).join('');
const buildSummary = (seen) => JSON.stringify({ ...seen, lines: seen.lines.map((text) => text.length) });
/** Go to a place in the section and read it: screens since its top reached the top of the screen, or 'end', where the
    pinned area lets go. Like scrollHow, it comes from the top or the foot of the page in one jump. */
const scrollBuild = async (browser, story, from = 'top') => {
  await browser.inPage(`(async () => {
    scrollTo({ top: ${from === 'top' ? 0 : 'document.documentElement.scrollHeight'}, behavior: 'instant' });
    for (let frames = 0; frames < 2; frames += 1) await new Promise(requestAnimationFrame);
    const section = document.getElementById('what-we-build');
    const distance = ${story === 'end' ? `section.offsetHeight - section.querySelector('.pinned-area').offsetHeight` : `innerHeight * ${story}`};
    scrollTo({ top: section.getBoundingClientRect().top + scrollY + distance, behavior: 'instant' });
  })()`);
  await waitForDrawing(browser, 'what-we-build');
  return browser.inPage(READ_BUILD);
};
/** Where to stop, and what the cards should be doing there. Without pinning, each card draws as it comes up the screen. */
const buildStops = async (browser) => {
  const seen = await browser.inPage(READ_BUILD);
  if (seen.isPinned) return BUILD_PINNED_STOPS;
  const height = await browser.inPage('innerHeight');
  const isStacked = seen.cards[1].top > seen.cards[0].top;
  if (!isStacked) return [[-1, 'www'], ['end', 'fff']];
  const at = (card, share) => (seen.cards[card].top - seen.section.top) / height - share;   // its top this far down the screen
  return [[at(0, 0.97), 'www'], [at(0, 0.75), 'd'], [at(0, 0.38), 'f'], [at(1, 0.75), 'fd'], [at(1, 0.38), 'ff'], [at(2, 0.75), 'ffd'], [at(2, 0.38), 'fff'], [at(2, 0), 'fff']];
};

/** The whole story, down and back up, at one size. */
const checkBuild = async (browser, home, width, height) => {
  const name = `what we build ${width}x${height}`;
  await browser.setScreen(width, height);
  await browser.visit(home);
  const stops = await buildStops(browser);
  const isPinned = stops === BUILD_PINNED_STOPS;
  check(`${name}: ${width >= 880 ? 'pins its cards' : 'lets its cards scroll'}`, isPinned === width >= 880);

  const arriving = await scrollBuild(browser, -0.5);
  check(`${name}: follows "How it works" with no gap, its heading on the screen`, Math.abs(arriving.before - arriving.section.top) < 1 && arriving.heading.top > 0 && arriving.heading.bottom < height, buildSummary(arriving));
  const down = [];
  for (const [index, [story, states]] of stops.entries()) {
    const place = `stop ${index + 1}`;
    const seen = await scrollBuild(browser, story);
    down.push(seen);
    const wanted = [...states].map((letter) => BUILD_STATES[letter]);
    check(`${name}: ${place}: the cards are ${wanted.join(', ')}`, wanted.every((state, card) => seen.states[card] === state), seen.states.join());
    check(`${name}: ${place}: finished cards show their words and their still drawing, the others only a moving one`, seen.states.every((state, card) => (
      state === 'finished' ? seen.wordsShow[card] && seen.pictures[card].join() === 'true,false' : !seen.pictures[card][0]
    )), buildSummary(seen));
    if (isPinned && index > 0 && index < stops.length - 1) {
      const foot = Math.max(...seen.cards.map(({ bottom }) => bottom));
      check(`${name}: ${place}: heading and cards hold still on the screen`, seen.heading.top === down[1].heading.top && seen.heading.top > 0 && foot <= height, buildSummary(seen));
    }
    await browser.takePicture(`${name}-${index + 1}`);
  }
  for (let index = stops.length - 1; index >= 0; index -= 1) {
    const seen = await scrollBuild(browser, stops[index][0], 'foot');
    const isSame = seen.row === down[index].row && seen.lines.join() === down[index].lines.join() && seen.states.join() === down[index].states.join();
    check(`${name}: stop ${index + 1} is the same when scrolling back up`, isSame, `${buildSummary(down[index])} became ${buildSummary(seen)}`);
  }
  await checkBuildReplay(browser, name, stops.at(-1)[0]);
  check(`${name}: no errors`, browser.problems.length === 0, browser.problems.join(' | '));
};

/** Pointing at a finished card draws it once more. The last moment of that is held here, to compare it with the picture in index.html. */
const checkBuildReplay = async (browser, name, place) => {
  await scrollBuild(browser, place, 'foot');
  const cards = await browser.inPage(`(async () => {
    const REPLAY_MS = 1300;           // as in what-we-build.js
    const frames = async (count) => { for (let i = 0; i < count; i += 1) await new Promise(requestAnimationFrame); };
    const cards = [...document.querySelectorAll('#what-we-build .card')];
    const readClock = performance.now.bind(performance);
    const started = readClock();
    let passed = 0;
    performance.now = () => started + passed;
    const pointAt = async () => {
      for (const card of cards) card.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
      passed += REPLAY_MS * 0.4;
      await frames(3);
      return cards.map((card) => card.classList.contains('is-drawing'));
    };
    const areDrawing = await pointAt();
    passed = REPLAY_MS * 0.999999;
    await frames(3);
    const write = (item) => {
      const style = [...item.style].map((name) => name + ':' + item.style.getPropertyValue(name)).filter((text) => text !== 'opacity:1').sort().join(';');
      return item.tagName + ' ' + [...item.attributes].filter(({ name }) => name !== 'style').map(({ name, value }) => name + '=' + value).sort().join(' ') + ' ' + style;
    };
    const shapes = (card, name) => [...card.querySelectorAll(name + ' :is(path, circle, rect)')].filter((item) => {
      for (let up = item; up !== card; up = up.parentNode) if (up.style.display === 'none' || up.style.opacity === '0') return false;
      return true;
    }).map(write);
    const pairs = cards.map((card) => [shapes(card, '.finished-drawing'), shapes(card, '.moving-drawing')]);
    passed = REPLAY_MS * 1.1;
    await frames(3);
    const areFinished = cards.map((card) => !card.classList.contains('is-drawing'));
    const areDrawingAgain = await pointAt();
    performance.now = readClock;
    return pairs.map(([still, moving], card) => ({ replays: areDrawing[card] && areFinished[card] && areDrawingAgain[card], count: still.length, different: still.filter((text, i) => text !== moving[i]).concat(moving.slice(still.length)).map((text) => text.slice(0, 150)) }));
  })()`);
  cards.forEach(({ replays, count, different }, card) => {
    check(`${name}: card ${card + 1} draws itself again each time it is pointed at, and finishes`, replays);
    check(`${name}: card ${card + 1} ends as exactly the picture in index.html`, count > 5 && different.length === 0, different.join(' | '));
  });
};

/** Lines must never run through words or off the screen, in windows of ordinary and unusual shape, and little of the screen may stay empty. */
const checkBuildLines = async (browser, home, screens) => {
  await browser.visit(home);
  for (const [width, height] of screens) {   // one visit, so this also checks that a new window size is measured again
    const name = `what we build lines ${width}x${height}`;
    await browser.setScreen(width, height);
    await sleep(100);
    const seen = await browser.inPage(`(async () => {
      const APART = 7;                // pixels between the points tried along each line
      const section = document.getElementById('what-we-build');
      const cards = [...section.querySelectorAll('.card')];
      const frame = () => new Promise(requestAnimationFrame);
      const crossed = new Set();
      const shows = (item) => { for (let up = item; up !== section; up = up.parentNode) if (up.style.display === 'none' || up.style.opacity === '0') return false; return true; };
      const boxesOf = (item, name) => { const range = document.createRange(); range.selectNodeContents(item); return [...range.getClientRects()].map(({ left, right, top, height }) => ({ name, left, right, top: top + height * .22, bottom: top + height * .8 })); };
      const readWords = () => [boxesOf(section.querySelector('h2'), 'the heading'), ...cards.flatMap((card, i) => ['h3', '.card-number', 'p'].filter((part) => Number(getComputedStyle(card.querySelector(part)).opacity) > .3).map((part) => boxesOf(card.querySelector(part), part + ' ' + (i + 1))))].flat();
      const top = section.getBoundingClientRect().top + scrollY;
      let points = 0, empty = 0;
      for (let place = -.9; place < section.offsetHeight / innerHeight - .4; place += .07) {
        scrollTo({ top: top + place * innerHeight, behavior: 'instant' });
        await frame(); await frame();
        const words = readWords();
        if (section.classList.contains('is-pinned') && place > .9 && place < 1.8) empty = Math.max(empty, 1 - Math.max(...cards.map((card) => card.getBoundingClientRect().bottom)) / innerHeight);
        for (const [i, card] of cards.entries()) for (const line of card.querySelectorAll('.moving-drawing :is(path, circle), .card-outline > path')) {
          if (!card.classList.contains('is-drawing') || !shows(line)) continue;
          const isMasked = Boolean(line.closest('[mask]'));   // the first drawing passes behind titles and numbers; its gaps are checked below
          const matrix = line.getScreenCTM(), length = line.getTotalLength();
          if (length > 9000) continue;
          for (let along = 0; along < length; along += APART) {
            const { x, y } = line.getPointAtLength(along).matrixTransform(matrix);
            points += 1;
            if (x > innerWidth + 1) crossed.add('drawing ' + (i + 1) + ' leaves the screen');
            for (const word of words) if (x > word.left && x < word.right && y > word.top && y < word.bottom && !(isMasked && /^(h3|\\.card)/.test(word.name))) crossed.add('drawing ' + (i + 1) + ' crosses ' + word.name + ' at ' + place.toFixed(2));
          }
        }
      }
      // Every title and number that the first drawing can reach has a gap in both of its masks.
      const first = cards[0];
      const near = section.classList.contains('is-pinned') ? cards : [first];
      const corners = [first, first.querySelector('.card-drawing')].map((item, i) => { const { left, top } = item.getBoundingClientRect(); return [left, top]; });
      const missing = [...first.querySelectorAll('mask')].flatMap((mask) => {
        const [left, top] = corners[mask.closest('.card-drawing') ? 1 : 0];
        const holes = [...mask.querySelectorAll('rect')].slice(1).filter((hole) => hole.style.display !== 'none').map((hole) => { const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((side) => Number(hole.getAttribute(side))); return { left: left + x, top: top + y, right: left + x + w, bottom: top + y + h }; });
        return near.flatMap((card) => ['h3', '.card-number'].map((part) => boxesOf(card.querySelector(part), card.querySelector('h3').textContent + ' ' + part)).flat()).filter((word) => !holes.some((hole) => hole.left <= word.left && hole.right >= word.right && hole.top <= word.top && hole.bottom >= word.bottom)).map(({ name }) => name);
      });
      return { points, empty, crossed: [...crossed], missing, masks: first.querySelectorAll('mask').length, width: document.documentElement.scrollWidth };
    })()`);
    check(`${name}: no line runs through words or off the screen`, seen.points > 1000 && seen.crossed.length === 0, `${seen.points} points. ${seen.crossed.slice(0, 5).join(' | ')}`);
    check(`${name}: the first drawing leaves a gap for every title and number`, seen.masks === 2 && seen.missing.length === 0, seen.missing.join(' | '));
    check(`${name}: little of the screen stays empty under the cards`, seen.empty <= BUILD_EMPTY_AT_MOST, seen.empty.toFixed(2));
    check(`${name}: no errors and no sideways scrolling`, browser.problems.length === 0 && seen.width <= width, `${seen.width} ${browser.problems.join(' | ')}`);
  }
};

/** Three finished cards, with nothing pinned and nothing left to draw. */
const checkBuildFinished = async (browser, name, width) => {
  await browser.inPage(`document.getElementById('what-we-build').scrollIntoView({ behavior: 'instant' })`);
  const seen = await browser.inPage(READ_BUILD);
  const words = await browser.inPage(`[...document.querySelectorAll('#what-we-build h3')].map((title) => title.textContent)`);
  check(`${name}: all three cards of "What we build" are finished from the start`, !seen.isMoving && !seen.isPinned && words.join() === BUILD_CARDS.join() && seen.wordsShow.every(Boolean) && seen.pictures.every((pair) => pair.join() === 'true,false'), buildSummary(seen));
  check(`${name}: "What we build" has no large empty space above or below its cards`, seen.heading.top - seen.section.top <= 125 && seen.section.bottom - Math.max(...seen.cards.map(({ bottom }) => bottom)) <= 75, buildSummary(seen));
  check(`${name}: "What we build" fits the screen's width`, seen.cards.every(({ left, right }) => left >= 0 && right <= width), buildSummary(seen));
};

/** Reduced motion, also when it is switched on and off while the page is open, and a drawing that fails. */
const checkBuildStill = async (browser, home) => {
  await browser.setReducedMotion(true);
  for (const [width, height] of [...SIZES, ...SHORT_SCREENS, [320, 620]]) {
    const name = `what we build still ${width}x${height}`;
    await browser.setScreen(width, height);
    await browser.visit(home);
    await checkBuildFinished(browser, name, width);
    await browser.takePicture(name);
    check(`${name}: no errors`, browser.problems.length === 0, browser.problems.join(' | '));
  }
  await browser.setScreen(1440, 860);
  await browser.setReducedMotion(false);
  await sleep(200);
  const moving = await scrollBuild(browser, 0.9);
  check('what we build: turning reduced motion off starts the drawings', moving.isPinned && statesOf(moving) === 'fdw', buildSummary(moving));
  const pinned = () => browser.inPage(`['opening', 'how-it-works'].filter((id) => document.getElementById(id).classList.contains('is-pinned')).length`);
  check('turning reduced motion off starts the sections above too', await pinned() === 2);
  await browser.setReducedMotion(true);
  await sleep(200);
  check('turning reduced motion on stops the sections above too', await pinned() === 0);
  await checkBuildFinished(browser, 'what we build, reduced motion turned on', 1440);
  await browser.setReducedMotion(false);

  // An error must never leave the cards waiting, because waiting cards hide their words.
  for (const [moment, part, place] of [['drawing', '.moving-drawing', 0.6], ['measuring a new window size', '.card-outline', -2]]) {
    await browser.setScreen(1440, 860);
    await browser.visit(home);
    await browser.inPage(`(() => {
      const original = Element.prototype.setAttribute;
      Element.prototype.setAttribute = function (...args) { if (this.closest('#what-we-build ${part}')) throw new Error('made to fail by the check'); return original.apply(this, args); };
      scrollTo({ top: document.getElementById('what-we-build').getBoundingClientRect().top + scrollY + innerHeight * ${place}, behavior: 'instant' });
    })()`);
    await sleep(300);
    await browser.setScreen(1300, 860);
    await sleep(300);
    await checkBuildFinished(browser, `what we build, after an error while ${moment}`, 1300);
    check(`what we build: an error while ${moment} is reported once`, browser.problems.length === 1 && browser.problems[0].includes('made to fail by the check'), browser.problems.join(' | '));
  }
};

/** A reader stays at the same card when the window changes size or a phone is turned. */
const checkBuildChanges = async (browser, home) => {
  // The fonts can arrive just before the page hears of the new size. That once lost the reader's place.
  await browser.addEarlyScript(`addEventListener('resize', () => document.fonts.dispatchEvent(new Event('loadingdone')))`);
  const story = (seen, height) => -seen.section.top / height;
  const change = async (width, height) => {
    await browser.setScreen(width, height);
    await sleep(300);
    return browser.inPage(READ_BUILD);
  };
  await browser.visit(home);
  for (const [width, height, place] of [[1440, 700, 0.9], [1440, 500, 0.9], [1440, 500, 0.2]]) {
    await change(1440, 860);
    const before = await scrollBuild(browser, place);
    const other = await change(width, height);
    if (other.isPinned) check(`what we build: ${width}x${height} keeps the reader's place`, Math.abs(story(other, height) - place) < 0.02 && statesOf(other) === statesOf(before), buildSummary(other));
    else check(`what we build: ${width}x${height} keeps the cards on the screen, finished`, statesOf(other) === 'fff' && other.cards.every(({ top, bottom }) => top >= 0 && bottom <= height), buildSummary(other));
    const back = await change(1440, 860);
    check(`what we build: back from ${width}x${height}, the reader is at the same place (${place})`, back.isPinned && Math.abs(story(back, 860) - place) < 0.02, `${story(back, 860)}`);
  }
  await scrollBuild(browser, 1.6);
  const narrow = await change(800, 900);
  check('what we build: a narrow window shows the card that was being read', !narrow.isPinned && narrow.cards[2].top > 0 && narrow.cards[2].bottom < 900 && statesOf(narrow) === 'fff', buildSummary(narrow));

  await browser.setScreen(390, 844);
  await browser.visit(home);
  for (const card of [1, 2]) {
    await browser.inPage(`document.querySelectorAll('#what-we-build .card')[${card}].scrollIntoView({ behavior: 'instant', block: 'center' })`);
    await waitForDrawing(browser, 'what-we-build');
    const upright = await browser.inPage(READ_BUILD);
    for (const [width, height, turn] of [[844, 390, 'on its side'], [390, 844, 'upright again']]) {
      const seen = await change(width, height);
      check(`what we build: a phone turned ${turn} still shows card ${card + 1}`, Math.abs(seen.cards[card].top / height - upright.cards[card].top / 844) < 0.02 && seen.states[card] === 'finished', buildSummary(seen));
    }
  }
  // Someone who has not reached the section is not pulled into it.
  await change(1440, 860);
  await browser.inPage(`document.getElementById('how-it-works').scrollIntoView({ behavior: 'instant' })`);
  await waitForDrawing(browser, 'how-it-works');
  const above = await change(1440, 700);
  check('what we build: someone above the section is not pulled into it', above.section.top > 700, `${above.section.top}`);
  check('what we build changes: no errors', browser.problems.length === 0, browser.problems.join(' | '));
};

/* ---- The closing sequence: candlesticks, pods and contact ---- */
/** Runs before the page's own code. It stops the page's clock, so a picture depends on the scroll position alone, and
    writes down every stroke of the three pictures. */
const RECORD_CLOSING = `(() => {
  const NOW = 5000;
  performance.now = () => NOW;
  const paint = CanvasRenderingContext2D.prototype;
  const wrap = (name, note) => {
    const original = paint[name];
    paint[name] = function (...args) {
      if (this.canvas.closest('.closing-scene')) note(this.canvas, this, args);
      return original.apply(this, args);
    };
  };
  const round = (value) => (typeof value === 'number' ? Math.round(value * 10) / 10 : '');
  wrap('clearRect', (canvas) => { canvas.strokes = []; });
  for (const name of ['moveTo', 'lineTo', 'arcTo', 'arc', 'rect', 'roundRect', 'fillRect', 'strokeRect']) wrap(name, (canvas, context, args) => canvas.strokes?.push(name + args.map(round)));
  for (const name of ['fill', 'stroke']) wrap(name, (canvas, context) => canvas.strokes?.push(name + context[name + 'Style'] + round(context.globalAlpha)));
})()`;

/** What the three sections show: which one is live, its words, and whether any word meets another or the picture. */
const READ_CLOSING = `(() => {
  const sections = ${JSON.stringify(CLOSING_IDS)}.map((id) => document.getElementById(id));
  const isPinned = sections[0].classList.contains('is-pinned');
  for (const section of sections) for (const change of section.getAnimations({ subtree: true })) change.finish();
  const live = sections.filter((section) => section.classList.contains('is-live'));
  const names = { '.captions p:nth-child(1)': 'caption 1', '.captions p:nth-child(2)': 'caption 2', '.captions p:nth-child(3)': 'caption 3', '.heading h2': 'H', '.lead': 'lead', 'li:nth-child(1) h3': '1', 'li:nth-child(1) p': 'text 1', 'li:nth-child(2) h3': '2', 'li:nth-child(2) p': 'text 2', 'li:nth-child(3) h3': '3', 'li:nth-child(3) p': 'text 3', '.words h2': 'W', '.button': 'button', '.email': 'email', '.membership span': 'member', '.membership img': 'badge', '.picture-note': 'note' };
  const shows = (item) => { for (let up = item; up && up !== document.body; up = up.parentElement) { const style = getComputedStyle(up); if (Number(style.opacity) < 1 || style.visibility !== 'visible' || style.display === 'none') return false; } return true; };
  // The part of each line that the letters fill, without the empty space above and below them.
  const linesOf = (item) => { const range = document.createRange(); range.selectNodeContents(item); return item.matches('img, .button') ? [item.getBoundingClientRect()] : [...range.getClientRects()].filter(({ width }) => width > 1).map(({ left, right, top, height }) => ({ left, right, top: top + height * .22, bottom: top + height * .8 })); };
  // How much a whole picture holds, counted on a small copy, because reading a large one is slow.
  const inkInAll = (canvas) => {
    const small = new OffscreenCanvas(240, 160).getContext('2d', { willReadFrequently: true });
    small.drawImage(canvas, 0, 0, 240, 160);
    return small.getImageData(0, 0, 240, 160).data.filter((value, i) => i % 4 === 3 && value > 24).length;
  };
  const BESIDE = 6;   // pixels that must stay free beside a word
  const words = [];
  const problems = [];
  const ink = [];
  for (const section of isPinned ? live : sections) {
    const canvas = section.querySelector('canvas');
    const picture = canvas.getBoundingClientRect();
    const frame = section.querySelector('.pinned-area').getBoundingClientRect();
    const context = canvas.width && picture.width ? canvas.getContext('2d') : null;
    const ratio = canvas.width / canvas.clientWidth;
    const inkIn = ({ left, right, top, bottom }) => {
      const [x, y] = [Math.max(0, left - picture.left), Math.max(0, top - picture.top)];
      const [width, height] = [Math.min(right - picture.left, picture.width) - x, Math.min(bottom - picture.top, picture.height) - y].map((side) => Math.floor(side * ratio));
      if (!context || width < 1 || height < 1) return 0;
      const { data } = context.getImageData(Math.ceil(x * ratio), Math.ceil(y * ratio), width, height);
      let count = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i] > 24) count += 1;
      return count;
    };
    ink.push(context ? inkInAll(canvas) : 0);
    const seen = [];
    for (const [selector, name] of Object.entries(names)) {
      const item = section.querySelector(selector);
      if (!item || !shows(item)) continue;
      const lines = linesOf(item);
      if (!lines.length) continue;
      words.push(name);
      for (const line of lines) {
        if (line.left < 0 || line.right > innerWidth + .5 || line.top < frame.top || line.bottom > frame.bottom) problems.push(name + ' is cut off');
        if (inkIn({ left: line.left - BESIDE, right: line.right + BESIDE, top: line.top, bottom: line.bottom })) problems.push(name + ' lies over the picture');
        for (const other of seen) if (line.left < other.right && other.left < line.right && line.top < other.bottom && other.top < line.bottom) problems.push(name + ' runs into ' + other.name);
      }
      seen.push(...lines.map(({ left, right, top, bottom }) => ({ name, left, right, top, bottom })));
    }
  }
  const main = (name) => /^(caption|H|W|[123]$)/.test(name);
  return {
    isPinned, isStill: sections.every((section) => section.classList.contains('is-still')), live: live.map(({ id }) => id).join(),
    words: words.filter(main).join(' '), allWords: words, problems: [...new Set(problems)], ink,
    strokes: live[0]?.querySelector('canvas').strokes?.join('|') ?? '',
    width: document.documentElement.scrollWidth,
  };
})()`;
const closingSummary = (seen) => JSON.stringify({ ...seen, strokes: seen.strokes.length });
/** Go to a place in one of the three sections in one jump, from the top or the foot of the page, and read it. */
const scrollClosing = async (browser, id, story, from = 'top') => {
  await browser.inPage(`(async () => {
    scrollTo({ top: ${from === 'top' ? 0 : 'document.documentElement.scrollHeight'}, behavior: 'instant' });
    for (let frames = 0; frames < 2; frames += 1) await new Promise(requestAnimationFrame);
    scrollTo({ top: document.getElementById('${id}').getBoundingClientRect().top + scrollY + innerHeight * ${story}, behavior: 'instant' });
  })()`);
  await waitForDrawing(browser, id);
  return browser.inPage(READ_CLOSING);
};

/** The whole story, down and back up, at one size. */
const checkClosing = async (browser, home, width, height) => {
  const name = `closing ${width}x${height}`;
  await browser.addEarlyScript(RECORD_CLOSING);
  await browser.setScreen(width, height);
  await browser.visit(home);
  const lengths = await browser.inPage(`(() => {
    const tops = [...${JSON.stringify(CLOSING_IDS)}.map((id) => document.getElementById(id).getBoundingClientRect().top), document.getElementById('contact').getBoundingClientRect().bottom - innerHeight];
    return tops.slice(1).map((top, i) => (top - tops[i]) / innerHeight);
  })()`);
  CLOSING_IDS.forEach((id, i) => check(`${name}: ${id} scrolls for ${CLOSING[id].length} screens`, Math.abs(lengths[i] - CLOSING[id].length) < 0.01, lengths[i]));

  const down = [];
  for (const [id, story, words] of CLOSING_STOPS) {
    const place = `${id} at ${story}`;
    const seen = await scrollClosing(browser, id, story);
    down.push(seen);
    check(`${name}: ${place}: only this section shows, with its picture`, seen.live === id && seen.ink[0] > ENOUGH_INK, closingSummary(seen));
    check(`${name}: ${place}: shows ${words || 'no words'}`, seen.words === words, seen.words);
    await browser.takePicture(`${name}-${place}`);
  }
  for (let index = CLOSING_STOPS.length - 1; index >= 0; index -= 1) {
    const [id, story] = CLOSING_STOPS[index];
    const seen = await scrollClosing(browser, id, story, 'foot');
    check(`${name}: ${id} at ${story} is the same when scrolling back up`, seen.strokes === down[index].strokes && seen.words === down[index].words && seen.live === down[index].live, `${closingSummary(down[index])} became ${closingSummary(seen)}`);
  }
  await checkClosingJoins(browser, name);
  await checkFastScroll(browser, name);
  check(`${name}: no errors`, browser.problems.length === 0, browser.problems.join(' | '));
};

/** Where one section takes over from the last, the picture on either side of the change must be the same. */
const checkClosingJoins = async (browser, name) => {
  const gap = await browser.inPage(`(() => { const above = document.getElementById('what-we-build').getBoundingClientRect(), section = document.getElementById('candlesticks').getBoundingClientRect(); return section.top - above.bottom; })()`);
  check(`${name}: the candlesticks follow "What we build" with no gap`, gap <= 0 && gap > -2, gap);
  for (const [before, after] of [['candlesticks', 'pods'], ['pods', 'contact']]) {
    await scrollClosing(browser, after, 0);
    const seen = await browser.inPage(`(async () => {
      const wait = async () => { for (let frames = 0; frames < 3; frames += 1) await new Promise(requestAnimationFrame); };
      const top = Math.round(document.getElementById('${after}').getBoundingClientRect().top + scrollY);
      const read = async (id, y) => {
        for (const place of [0, y]) {   // from the top of the page in one jump, because the drawing would glide for a second from closer by
          scrollTo({ top: place, behavior: 'instant' });
          await wait();
        }
        for (let tries = 0; tries < 200 && document.querySelector('.closing-scene.is-live').id !== id; tries += 1) await wait();
        await new Promise((done) => { let settled = 0; const stop = Parallax.onFrame(document.querySelector('main'), ({ scrollLag }) => { settled = scrollLag === 0 ? settled + 1 : 0; if (settled === 3) { stop(); done(); } }); });
        const canvas = document.querySelector('#' + id + ' canvas');
        return { live: document.querySelector('.closing-scene.is-live').id, data: canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data };
      };
      const one = await read('${before}', top - 2);
      const other = await read('${after}', top + 2);
      const changeBetween = (first, second) => {
        let changed = 0;
        for (let i = 3; i < first.data.length; i += 4) if (Math.abs(first.data[i] - second.data[i]) > 60) changed += 1;
        return changed / (first.data.length / 4);
      };
      const away = Math.round(innerHeight * ${JOIN_MOVES_WITHIN});
      return {
        from: one.live, to: other.live, share: changeBetween(one, other),
        before: changeBetween(await read('${before}', top - away), one), after: changeBetween(other, await read('${after}', top + away)),
      };
    })()`);
    check(`${name}: nothing jumps from ${before} to ${after}`, seen.from === before && seen.to === after && seen.share <= JOIN_CHANGES_AT_MOST, JSON.stringify(seen));
    // Once nothing moved here for almost half a screen, which looked like a freeze to a reader who turned around.
    if (after === 'pods') check(`${name}: the picture keeps moving from ${before} to ${after}`, Math.min(seen.before, seen.after) > JOIN_CHANGES_AT_MOST * 3, JSON.stringify(seen));
  }
};

/** While a fast scroll is ahead of the drawing, exactly one picture must fill the screen, and nothing may show through it. */
const checkFastScroll = async (browser, name) => {
  for (const direction of [1, -1]) {
    const bad = await browser.inPage(`(async () => {
      const sections = ${JSON.stringify(CLOSING_IDS)}.map((id) => document.getElementById(id));
      const afterFrame = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
      const start = sections[0].getBoundingClientRect().top + scrollY - innerHeight * .5;
      const end = sections[2].getBoundingClientRect().bottom + scrollY - innerHeight;
      const step = innerHeight * ${FAST_SCROLL} * ${direction};
      const bad = [];
      scrollTo({ top: ${direction > 0 ? 'start' : 'end'}, behavior: 'instant' });
      for (let frames = 0; frames < 30; frames += 1) await afterFrame();
      for (let y = ${direction > 0 ? 'start' : 'end'}; y >= start && y <= end; y += step) {
        scrollTo({ top: y, behavior: 'instant' });
        await afterFrame();
        const live = sections.filter((section) => section.classList.contains('is-live'));
        const area = live[0].querySelector('.pinned-area');
        const { top, bottom } = area.getBoundingClientRect();
        const reachesUpTo = Math.max(0, sections[0].getBoundingClientRect().top);
        const style = getComputedStyle(area);
        const isSolid = style.opacity === '1' && /^rgb\\(/.test(style.backgroundColor);
        if (live.length !== 1 || Math.abs(top - reachesUpTo) > 1.5 || bottom < innerHeight - 1.5 || !isSolid) bad.push([Math.round(y - start), live.map(({ id }) => id).join('+'), Math.round(top), Math.round(bottom), isSolid].join(' '));
      }
      return bad;
    })()`);
    check(`${name}: one picture fills the screen during a fast scroll ${direction > 0 ? 'down' : 'up'}`, bad.length === 0, `${bad.length} frames: ${bad.slice(0, 4).join(' | ')}`);
  }
};

/** Words must be whole, and clear of each other and of the pictures, in windows of ordinary and unusual shape. */
const checkClosingWords = async (browser, home, screens) => {
  await browser.addEarlyScript(RECORD_CLOSING);
  await browser.visit(home);
  for (const [width, height] of screens) {   // one visit, so this also checks that a new window size is measured again
    const name = `closing words ${width}x${height}`;
    await browser.setScreen(width, height);
    await sleep(150);
    const isPinned = height >= (width > PHONE_WIDTH ? 540 : 620);
    const stops = isPinned ? [['candlesticks', 0.6], ['candlesticks', 1.35], ['pods', 0.35], ['pods', 0.75], ['pods', 1], ['pods', 1.36], ['contact', 1.18]] : [['contact', 0]];
    if (!isPinned) await passClosing(browser);   // then one look reads all three
    const pictures = [];
    for (const [id, story] of stops) {
      pictures.push(await scrollClosing(browser, id, story));
      await browser.takePicture(`${name}-${id}-${story}`);
    }
    check(`${name}: ${isPinned ? 'is pinned' : 'shows its still pictures'}`, pictures.every((seen) => seen.isPinned === isPinned && seen.isStill === !isPinned));
    const problems = pictures.flatMap((seen, i) => seen.problems.map((problem) => `${stops[i].join(' ')}: ${problem}`));
    check(`${name}: no word is cut off, lies over a picture or runs into another`, problems.length === 0 && pictures.every(({ ink }) => ink[0] > ENOUGH_INK), problems.join(' | '));
    const podHeights = await browser.inPage(`[[0, 21], [21, 42], [42, 63]].map((span) => { const pieces = Parallax.closingSequence.podPieces(0).slice(...span); return Math.round(Math.max(...pieces.map(({ bottom }) => bottom)) - Math.min(...pieces.map(({ top }) => top))); })`);
    check(`${name}: the pods' pictures are large enough to see`, Math.min(...podHeights) >= SMALLEST_POD_PICTURE && podHeights[0] >= SMALLEST_ARM, `${podHeights.join(', ')} pixels high`);
    if (width <= PHONE_WIDTH) {
      const aside = await browser.inPage(`[[0, 21], [21, 42], [42, 63]].map((span) => { const pieces = Parallax.closingSequence.podPieces(0).slice(...span); return Math.round((Math.min(...pieces.map(({ x }) => x)) + Math.max(...pieces.map(({ x }) => x))) / 2 - innerWidth / 2); })`);
      check(`${name}: the pods' pictures stand in the middle`, aside.every((pixels) => Math.abs(pixels) <= width * 0.04), `${aside.join(', ')} pixels aside`);
    }
    check(`${name}: no errors and no sideways scrolling`, browser.problems.length === 0 && pictures.every((seen) => seen.width <= width), browser.problems.join(' | '));
  }
};

/** Every word of the three sections shows, with finished pictures or, without scripts, with none. */
const checkClosingFinished = async (browser, name, { withPictures }) => {
  const seen = await browser.inPage(READ_CLOSING);
  const ALL = 'caption 1,caption 2,caption 3,note,H,lead,1,text 1,2,text 2,3,text 3,W,button,email,member,badge';
  check(`${name}: all the words of the last three sections show`, [...seen.allWords].sort().join() === ALL.split(',').sort().join() && !seen.isPinned, seen.allWords.join());
  check(`${name}: the last three sections ${withPictures ? 'have finished pictures' : 'leave no empty pictures'}`, seen.isStill === withPictures && seen.ink.every((count) => (withPictures ? count > ENOUGH_INK : count === 0)), closingSummary(seen));
  check(`${name}: no word of the last three sections is cut off or in the way`, seen.problems.length === 0, seen.problems.join(' | '));
};
/** Bring all three on screen once, so their still pictures are drawn. */
const passClosing = async (browser) => {
  for (const id of CLOSING_IDS) {
    await browser.inPage(`document.getElementById('${id}').scrollIntoView({ behavior: 'instant' })`);
    await sleep(120);
  }
};

/** Reduced motion, also when it is switched on and off while the page is open; the arm, the links and the badge; a drawing that fails. */
const checkClosingStill = async (browser, home) => {
  await browser.setReducedMotion(true);
  for (const [width, height] of [...SIZES, ...SHORT_SCREENS, [320, 620]]) {
    const name = `closing still ${width}x${height}`;
    await browser.setScreen(width, height);
    await browser.visit(home);
    await passClosing(browser);
    await checkClosingFinished(browser, name, { withPictures: true });
    await browser.takePicture(name);
    check(`${name}: no errors`, browser.problems.length === 0, browser.problems.join(' | '));
  }
  await browser.setReducedMotion(false);

  await browser.setScreen(1440, 860);
  await browser.visit(home);
  const arm = await browser.inPage(`(() => {
    const STEP = 1 / 60;
    const pieces = (seconds) => Parallax.closingSequence.podPieces(seconds);
    const started = 100000;   // far ahead of the page's own clock
    pieces(started);
    const first = pieces(started);
    let last = first, largest = 0;
    const frames = Math.round(${ARM_CYCLE_SECONDS} / STEP);
    for (let frame = 1; frame <= frames; frame += 1) {
      const now = pieces(started + frame * STEP);
      for (let i = 0; i < 21; i += 1) largest = Math.max(largest, Math.hypot(now[i].x - last[i].x, now[i].top - last[i].top));
      last = now;
    }
    const { height } = document.querySelector('#pods .pinned-area').getBoundingClientRect();
    return { count: first.length, largest: largest / height, back: Math.max(...first.map((piece, i) => Math.hypot(piece.x - last[i].x, piece.top - last[i].top))) };
  })()`);
  check('closing: the pods are made of 63 pieces', arm.count === 63, arm.count);
  check('closing: the robotic arm never jumps in a full cycle, and ends where it began', arm.largest > 0.001 && arm.largest < 0.02 && arm.back < 0.01, JSON.stringify(arm));
  const facts = await browser.inPage(`(() => {
    const contact = document.getElementById('contact');
    const badge = contact.querySelector('.membership img');
    const box = badge.getBoundingClientRect();
    return {
      links: [...contact.querySelectorAll('a')].map((link) => link.getAttribute('href')),
      tall: [...contact.querySelectorAll('a')].every((link) => link.getBoundingClientRect().height >= 44),
      pods: [...document.querySelectorAll('#pods .pods h3')].map((item) => item.textContent).join(),
      badgeBelow: box.top > contact.querySelector('.links').getBoundingClientRect().bottom,
      badgeShape: Math.abs(box.width / box.height / (badge.naturalWidth / badge.naturalHeight) - 1),
      badgeLoaded: badge.complete && badge.naturalWidth > 0,
    };
  })()`);
  check('contact: both links open a new message to the right address, and are easy to tap', facts.links.length === 2 && facts.links.every((link) => link === EMAIL_LINK) && facts.tall, JSON.stringify(facts));
  check('contact: the NVIDIA badge stands under the links, in its own shape', facts.badgeLoaded && facts.badgeBelow && facts.badgeShape < 0.01, JSON.stringify(facts));
  check('pods: their approved names', facts.pods === POD_NAMES.join(), facts.pods);

  await scrollClosing(browser, 'pods', 1.36);
  await browser.setReducedMotion(true);
  await sleep(300);
  await passClosing(browser);
  await checkClosingFinished(browser, 'closing, reduced motion turned on', { withPictures: true });
  await browser.setReducedMotion(false);
  await sleep(300);
  const moving = await scrollClosing(browser, 'pods', 1.36);
  check('closing: turning reduced motion off starts the story again', moving.isPinned && moving.live === 'pods' && moving.words === 'H 1 2 3', closingSummary(moving));

  // An error must never leave words hidden.
  for (const [moment, spoil, change] of [
    ['drawing', `const original = CanvasRenderingContext2D.prototype.fill; CanvasRenderingContext2D.prototype.fill = function (...args) { if (this.canvas.closest('#pods')) throw new Error('made to fail by the check'); return original.apply(this, args); }`, null],
    ['measuring a new window size', `Object.defineProperty(document.querySelector('#pods .heading'), 'offsetTop', { get() { throw new Error('made to fail by the check'); } })`, [1300, 860]],
  ]) {
    await browser.setScreen(1440, 860);
    await browser.visit(home);
    await browser.inPage(`(() => { ${spoil}; })()`);
    await browser.inPage(`scrollTo({ top: document.getElementById('pods').getBoundingClientRect().top + scrollY + innerHeight * .5, behavior: 'instant' })`);
    if (change) await browser.setScreen(...change);
    await sleep(700);
    await checkClosingFinished(browser, `closing, after an error while ${moment}`, { withPictures: false });
    check(`closing: an error while ${moment} is reported once`, browser.problems.length === 1 && browser.problems[0].includes('made to fail by the check'), browser.problems.join(' | '));
  }
};

/** A reader stays at the same picture when the window changes size or a phone is turned, and the Tab key reaches the links. */
const checkClosingChanges = async (browser, home) => {
  // The fonts can arrive just before the page hears of the new size.
  await browser.addEarlyScript(`addEventListener('resize', () => document.fonts.dispatchEvent(new Event('loadingdone')))`);
  const readPlace = () => browser.inPage(`(() => {
    const sections = ${JSON.stringify(CLOSING_IDS)}.map((id) => document.getElementById(id));
    const boxes = sections.map((section) => section.getBoundingClientRect());
    const isPinned = sections[0].classList.contains('is-pinned');
    const index = Math.max(0, boxes.findLastIndex(({ top }) => top <= (isPinned ? 0 : innerHeight / 2)));
    return { isPinned, id: sections[index].id, story: -boxes[index].top / innerHeight, middle: boxes[index].bottom > innerHeight / 2 };
  })()`);
  for (const [start, id, story, sizes] of [
    [[1440, 860], 'candlesticks', 0.9, [[1440, 700], [1300, 700]]], [[1440, 860], 'pods', 1.3, [[1000, 900], [1440, 500]]], [[1440, 860], 'contact', 1.18, [[1024, 700], [1440, 500]]],
    [[390, 844], 'candlesticks', 1.2, [[844, 390]]], [[390, 844], 'pods', 1.3, [[844, 390]]], [[390, 844], 'contact', 1.18, [[844, 390]]],
  ]) {
    await browser.setScreen(...start);
    await browser.visit(home);
    await scrollClosing(browser, id, story);
    for (const [width, height] of [...sizes, start]) {
      await browser.setScreen(width, height);
      await sleep(250);
      const now = await readPlace();
      check(`closing: from ${start.join('x')} to ${width}x${height}, the reader stays at ${id} ${story}`, now.id === id && now.middle && (!now.isPinned || Math.abs(now.story - story) < 0.02), JSON.stringify(now));
    }
  }
  // Someone who has not reached the candlesticks is not pulled into them.
  await browser.setScreen(1440, 860);
  await browser.visit(home);
  await scrollClosing(browser, 'candlesticks', -0.8);
  await browser.setScreen(1440, 500);
  await sleep(250);
  check('closing: someone above the candlesticks is not pulled into them', await browser.inPage(`document.getElementById('candlesticks').getBoundingClientRect().top > innerHeight / 2`));

  // On touch screens all three pictures move by themselves. With a mouse, the second and third wait to be pointed at.
  const readMovement = () => browser.inPage(`(() => {
    // Two seconds in small steps: the arm stands still for a moment when it grips a block, and its clock never skips ahead.
    const [first, ...later] = Array.from({ length: 21 }, (_, step) => Parallax.closingSequence.podPieces(100001 + step / 10));
    return [[0, 21], [21, 42], [42, 63]].map(([from, to]) => later.some((pieces) => pieces.slice(from, to).some((now, i) => { const piece = first[from + i]; return Math.hypot(now.x - piece.x, now.top - piece.top) > 2 || Math.abs(now.violet - piece.violet) > 0.2; })));
  })()`);
  await browser.setScreen(390, 844);
  await browser.visit(home);
  await scrollClosing(browser, 'pods', 1.36);
  const onTouch = await readMovement();
  check('pods: on a touch screen all three pictures move by themselves', onTouch.every(Boolean), onTouch.join());
  await browser.setScreen(1440, 860);
  await browser.visit(home);
  await scrollClosing(browser, 'pods', 1.36);
  const atRest = await readMovement();
  check('pods: with a mouse, only the arm moves by itself', atRest.join() === 'true,false,false', atRest.join());
  for (const pod of [1, 2]) {
    await browser.inPage(`(async () => { const { left, top, width } = document.querySelectorAll('#pods li')[${pod}].getBoundingClientRect(); document.querySelector('#pods .pinned-area').dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', clientX: left + width / 2, clientY: top - 60 })); await new Promise((done) => setTimeout(done, 700)); })()`);
    const pointed = await readMovement();
    check(`pods: picture ${pod + 1} moves while the mouse points at it`, pointed[pod], pointed.join());
  }

  // Tab from the last step button reaches the first contact link, and brings the finished logo with it.
  await browser.setScreen(1440, 860);
  await browser.visit(home);
  await browser.inPage(`[...document.querySelectorAll('#how-it-works button')].at(-1).focus()`);
  for (const [press, selector] of ['.button', '.email'].entries()) {
    await browser.pressKey('Tab', 9);
    const away = await awayFromContact(browser);
    await waitForDrawing(browser, 'contact');
    const seen = await browser.inPage(READ_CLOSING);
    const focus = await browser.inPage(`({ isRight: document.activeElement === document.querySelector('#contact ${selector}'), outline: getComputedStyle(document.activeElement).outlineStyle })`);
    check(`contact: Tab ${press + 1} reaches ${selector}, with its outline, the words and the finished logo`, focus.isRight && focus.outline === 'solid' && Math.abs(away) <= 1 && seen.words === 'W', `${JSON.stringify(focus)} ${away} ${closingSummary(seen)}`);
  }
  await browser.takePicture('contact-keyboard');
  // The same after a jump back to the top: the words still carry their mark from the first visit.
  for (const selector of ['.button', '.email']) {
    await scrollClosing(browser, 'contact', CLOSING.contact.restsAt);
    await browser.inPage(`document.activeElement.blur(); scrollTo({ top: 0, behavior: 'instant' })`);
    await sleep(200);
    await browser.inPage(`document.querySelector('#contact ${selector}').focus()`);
    const away = await awayFromContact(browser);
    await waitForDrawing(browser, 'contact');
    const seen = await browser.inPage(READ_CLOSING);
    check(`contact: ${selector} brings the finished logo and its words again after a jump to the top`, Math.abs(away) <= 1 && seen.words === 'W', `${away} ${closingSummary(seen)}`);
  }
  check('closing changes: no errors', browser.problems.length === 0, browser.problems.join(' | '));
};

/* ---- The drawn arrow ---- */
/** Which pointer the visitor sees, where the arrow's tip is, and its depth: how far its back lies to the right and below. */
const READ_ARROW = `(() => {
  const svg = document.querySelector('.drawn-arrow svg');
  const [rim, outline] = svg.children;
  const isDrawn = getComputedStyle(svg.parentElement).visibility === 'visible';
  const isNormalHidden = getComputedStyle(document.documentElement).cursor === 'none' && getComputedStyle(document.body).cursor === 'none';
  const { x, y } = svg.getBoundingClientRect();
  const box = outline.getBBox();
  return {
    pointer: isDrawn && isNormalHidden ? 'arrow' : isDrawn ? 'both' : isNormalHidden ? 'none' : 'normal',
    x, y, right: box.x < -0.01 ? box.x : box.x + box.width - 17, below: box.y + box.height - 24, hasRim: Boolean(rim.getAttribute('d')),
  };
})()`;
/** Read the arrow once its last change has faded. */
const readArrow = async (browser) => {
  await browser.inPage(`new Promise((done) => {
    const outline = document.querySelector('.drawn-arrow svg').children[1];
    let last = '', steady = 0, frames = 0;
    const look = () => {
      const now = outline.getAttribute('d');
      steady = now === last ? steady + 1 : 0;
      last = now;
      frames += 1;
      if (steady === 4 || frames === 90) done(); else requestAnimationFrame(look);
    };
    look();
  })`);
  return browser.inPage(READ_ARROW);
};
const middleOf = (browser, selector, index = 0) => browser.inPage(`(() => { const { left, top, width, height } = document.querySelectorAll('${selector}')[${index}].getBoundingClientRect(); return [left + width / 2, top + height / 2]; })()`);
const isAt = (seen, x, y) => seen.pointer === 'arrow' && Math.abs(seen.x - x) < 0.01 && Math.abs(seen.y - y) < 0.01;

/** The tip is where the real pointer is, all over the page, and the arrow reacts to what is under it. */
const checkCursor = async (browser, home) => {
  for (const [width, height] of SIZES.filter(([screenWidth]) => screenWidth >= PHONE_WIDTH)) {
    const name = `arrow ${width}x${height}`;
    await browser.setScreen(width, height);
    await browser.visit(home);
    const before = await browser.inPage(READ_ARROW);
    check(`${name}: the normal pointer shows until the mouse moves`, before.pointer === 'normal', JSON.stringify(before));
    // Compares inside each movement, so an arrow that is even one frame late is noticed.
    await browser.inPage(`(() => {
      const svg = document.querySelector('.drawn-arrow svg');
      window.arrowMoves = { count: 0, late: [] };
      addEventListener('pointermove', ({ clientX, clientY }) => {
        const { x, y } = svg.getBoundingClientRect();
        arrowMoves.count += 1;
        if (Math.abs(x - clientX) > 0.01 || Math.abs(y - clientY) > 0.01) arrowMoves.late.push([clientX, clientY, x, y].join(' '));
      });
    })()`);
    for (const [id, screens] of [['opening', 0], ['opening', 3.9], ['how-it-works', 2.1], ['what-we-build', 1.95], ['candlesticks', 1.35], ['pods', 1.36], ['contact', 1.18]]) {
      await browser.inPage(`scrollTo({ top: document.getElementById('${id}').getBoundingClientRect().top + scrollY + innerHeight * ${screens}, behavior: 'instant' })`);
      await waitForDrawing(browser, id);
      await browser.inPage('arrowMoves.count = 0; arrowMoves.late = []');
      const wrong = [];
      for (const [across, down] of [[0.02, 0.03], [0.96, 0.05], [0.3, 0.3], [0.5, 0.5], [0.72, 0.62], [0.17, 0.8], [0.5, 0.9], [0.995, 0.99]]) {
        const [x, y] = [width * across + 0.25, height * down + 0.5];
        await browser.moveMouse(x, y);
        const seen = await browser.inPage(READ_ARROW);
        if (!isAt(seen, x, y)) wrong.push(`${x},${y}: ${JSON.stringify(seen)}`);
      }
      const { count, late } = await browser.inPage('arrowMoves');
      check(`${name}: at ${id} ${screens}, the tip is exactly at the pointer, without delay`, wrong.length === 0 && late.length === 0 && count >= 8, `${count} moves | ${[...late, ...wrong].join(' | ')}`);
    }
    check(`${name}: no errors and no sideways scrolling`, browser.problems.length === 0 && await browser.inPage('document.documentElement.scrollWidth') <= width, browser.problems.join(' | '));
  }

  // What it reacts to.
  await browser.setScreen(1440, 860);
  await browser.visit(home);
  await browser.moveMouse(60, 600);
  const atLeft = await readArrow(browser);
  await browser.moveMouse(1380, 600);
  const atRight = await readArrow(browser);
  check('arrow: its depth swings from one side to the other across the screen', atLeft.right > 5 && atRight.right < -5 && atLeft.below > 2 && atRight.below > 2, JSON.stringify([atLeft, atRight]));
  await browser.pressMouse(1380, 600);
  const pressed = await readArrow(browser);
  await browser.releaseMouse(1380, 600);
  const released = await readArrow(browser);
  check('arrow: pressing pushes it flat, and letting go brings it back', Math.hypot(pressed.right, pressed.below) < 2.5 && Math.abs(released.right - atRight.right) < 0.1, JSON.stringify([pressed, released]));
  const deepAt = async (name, selector, index, hasRim) => {
    const [x, y] = await middleOf(browser, selector, index);
    await browser.moveMouse(x, y);
    const seen = await readArrow(browser);
    check(`arrow: deeper over ${name}, ${hasRim ? 'with' : 'without'} a pale rim`, isAt(seen, x, y) && Math.hypot(seen.right, seen.below) > 15.9 && seen.hasRim === hasRim, JSON.stringify(seen));
    await browser.takePicture(`arrow-${name.replaceAll(' ', '-')}`);
  };
  await deepAt('the filled button', '#opening .button', 0, true);
  await deepAt('the outlined button, which stays outlined', '#opening .button', 1, false);
  await deepAt('the menu link', 'header nav a', 0, false);
  await browser.inPage(`scrollTo({ top: document.getElementById('how-it-works').getBoundingClientRect().top + scrollY + innerHeight, behavior: 'instant' })`);
  await waitForDrawing(browser, 'how-it-works');
  await deepAt('a step button', '#how-it-works button', 3, false);
  for (const [screens, expected] of [[0.9, 'card,,'], ['end', 'card,card,card']]) {
    await scrollBuild(browser, screens);
    const marked = await browser.inPage(`[...document.querySelectorAll('#what-we-build .card')].map((card) => card.dataset.cursor).join()`);
    check(`arrow: at "What we build" ${screens}, only finished cards have a middle of their own`, marked === expected, marked);
  }
  for (const card of [0, 1, 2]) {
    const [x, y] = await middleOf(browser, '#what-we-build .card', card);
    await browser.moveMouse(x, y);
    const seen = await readArrow(browser);
    await browser.moveMouse(x - 120, y);
    const aside = await readArrow(browser);
    check(`arrow: straight over the middle of card ${card + 1}, and turned beside it`, Math.abs(seen.right) < 0.1 && aside.right > 3, JSON.stringify([seen, aside]));
  }
  const layer = await browser.inPage(`(() => { const layer = document.querySelector('.drawn-arrow'); return { hidden: layer.getAttribute('aria-hidden'), catches: getComputedStyle(layer).pointerEvents }; })()`);
  check('arrow: screen readers skip it and it never catches a click', layer.hidden === 'true' && layer.catches === 'none', JSON.stringify(layer));
  await browser.send('Emulation.setEmulatedMedia', { media: 'print' });
  check('arrow: it is not printed', await browser.inPage(`getComputedStyle(document.querySelector('.drawn-arrow')).display`) === 'none');
  await browser.send('Emulation.setEmulatedMedia', { media: '' });
  check('arrow: no errors', browser.problems.length === 0, browser.problems.join(' | '));
};

/** The arrow never sticks or disappears, and gives way to the normal pointer where it should. */
const checkCursorChanges = async (browser, home) => {
  await browser.visit(home);
  /** The normal pointer shows now, and the arrow is back at the next movement. */
  const checkGivesWay = async (when) => {
    const seen = await browser.inPage(READ_ARROW);
    check(`arrow: the normal pointer shows ${when}`, seen.pointer === 'normal', JSON.stringify(seen));
    await browser.moveMouse(700, 640);
    const back = await browser.inPage(READ_ARROW);
    check(`arrow: it is back after the normal pointer showed ${when}`, isAt(back, 700, 640), JSON.stringify(back));
  };
  await browser.moveMouse(700, 640);
  await browser.moveMouse(-20, 400);
  await checkGivesWay('outside the window');
  await browser.pressMouse(700, 640);
  await browser.moveMouse(-20, 640, 'left');
  await checkGivesWay('outside the window with the button held down');
  await browser.releaseMouse(700, 640);
  await browser.inPage('getSelection().removeAllRanges()');
  await browser.pressMouse(700, 640, 'right');
  await browser.releaseMouse(700, 640, 'right');
  await checkGivesWay('behind the right-click menu');
  await browser.inPage(`window.dispatchEvent(new Event('blur'))`);
  await checkGivesWay('when another window is in front');
  await browser.inPage(`document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', clientX: 300, clientY: 300 }))`);
  await checkGivesWay('after a touch');

  const [linkX, linkY] = await middleOf(browser, 'header nav a');
  await browser.moveMouse(linkX, linkY);
  await browser.pressMouse(linkX, linkY);
  for (const step of [30, 60, 90]) await browser.moveMouse(linkX - step, linkY + step, 'left');
  const dragged = await browser.inPage(READ_ARROW);
  await browser.releaseMouse(linkX - 90, linkY + 90);
  check('arrow: the normal pointer shows while a link is dragged', dragged.pointer === 'normal', JSON.stringify(dragged));
  await checkGivesWay('after a link was dragged');

  const [titleX, titleY] = await browser.inPage(`(() => { const { left, top } = document.querySelector('#opening .words h1').getBoundingClientRect(); return [left + 20, top + 40]; })()`);
  await browser.moveMouse(titleX, titleY);
  const overWords = await browser.inPage(READ_ARROW);
  await browser.pressMouse(titleX, titleY);
  for (const step of [150, 300]) await browser.moveMouse(titleX + step, titleY, 'left');
  const selecting = await browser.inPage(READ_ARROW);
  const selected = await browser.inPage('getSelection().toString().length');
  await browser.releaseMouse(titleX + 300, titleY);
  const selectedAfter = await browser.inPage(READ_ARROW);
  check('arrow: the normal pointer shows while text is selected, and the arrow right after', overWords.pointer === 'arrow' && selected > 3 && selecting.pointer === 'normal' && isAt(selectedAfter, titleX + 300, titleY), JSON.stringify([overWords, selected, selecting, selectedAfter]));

  await browser.inPage(`document.body.insertAdjacentHTML('beforeend', '<div class="test-fields" style="position: fixed; z-index: 99; left: 100px; top: 300px; display: grid; width: 200px"><input style="height: 40px"><textarea style="height: 40px"></textarea><select style="height: 40px"></select><div contenteditable style="height: 40px"><b>Words</b></div></div>')`);
  for (const [index, field] of ['a text field', 'a large text field', 'a list to choose from', 'text that can be edited'].entries()) {
    await browser.moveMouse(110, 310 + index * 40);
    await checkGivesWay(`over ${field}`);
  }
  await browser.inPage(`document.querySelector('.test-fields').remove()`);

  // The page changes while the mouse stays where it is.
  await scrollClosing(browser, 'contact', CLOSING.contact.restsAt);
  const [x, y] = await middleOf(browser, '#contact .button');
  await browser.inPage(`scrollTo({ top: document.getElementById('candlesticks').getBoundingClientRect().top + scrollY, behavior: 'instant' })`);
  await waitForDrawing(browser, 'candlesticks');
  await browser.moveMouse(x, y);
  const beforeScroll = await readArrow(browser);
  await scrollClosing(browser, 'contact', CLOSING.contact.restsAt);
  const afterScroll = await readArrow(browser);
  check('arrow: while the page scrolls under a still mouse, it stays in place and notices the button', isAt(beforeScroll, x, y) && isAt(afterScroll, x, y) && !beforeScroll.hasRim && afterScroll.hasRim, JSON.stringify([beforeScroll, afterScroll]));
  await browser.moveMouse(1200, 640);
  await browser.setScreen(1300, 800);
  const smaller = await readArrow(browser);
  check('arrow: a new window size leaves it at the pointer', isAt(smaller, 1200, 640), JSON.stringify(smaller));
  await browser.setScreen(1024, 700);
  await sleep(100);
  await checkGivesWay('when the window has become smaller than where the mouse was');
  await browser.setScreen(1440, 860);
  await browser.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
  await browser.moveMouse(400, 300);
  const zoomed = await browser.inPage(`({ ...${READ_ARROW}, size: new DOMMatrix(getComputedStyle(document.querySelector('.drawn-arrow svg')).transform).a * visualViewport.scale, zoom: visualViewport.scale })`);
  check('arrow: zooming in with two fingers does not enlarge it', zoomed.zoom === 2 && isAt(zoomed, 400, 300) && Math.abs(zoomed.size - 1) < 0.01, JSON.stringify(zoomed));
  await browser.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });

  // The visitor's settings, switched while the page is open. The mouse does not move.
  await browser.visit(home);
  await browser.moveMouse(700, 640);
  for (const [setting, feature, on, off] of [['reduced motion', 'prefers-reduced-motion', 'reduce', 'no-preference'], ['high contrast', 'forced-colors', 'active', 'none']]) {
    const pointers = [];
    for (const value of [on, off]) {
      await browser.send('Emulation.setEmulatedMedia', { features: [{ name: feature, value }] });
      await sleep(100);
      pointers.push((await browser.inPage(READ_ARROW)).pointer);
    }
    check(`arrow: ${setting} turns it off and on again at once`, pointers.join() === 'normal,arrow', pointers.join());
    await browser.send('Emulation.setEmulatedMedia', { features: [{ name: feature, value: on }] });
    await browser.visit(home);
    await browser.moveMouse(700, 640);
    const fromStart = await browser.inPage(READ_ARROW);
    check(`arrow: off from the start with ${setting}`, fromStart.pointer === 'normal', JSON.stringify(fromStart));
    await browser.send('Emulation.setEmulatedMedia', { features: [{ name: feature, value: off }] });
  }
  check('arrow changes: no errors', browser.problems.length === 0, browser.problems.join(' | '));

  await browser.setScreen(390, 844);
  await browser.visit(home);
  await browser.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 600 }] });
  await browser.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  // Some touch screens report a mouse too. The device has none, so the arrow stays off.
  await browser.inPage(`document.body.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', clientX: 200, clientY: 600 }))`);
  await sleep(100);
  const onTouch = await browser.inPage(READ_ARROW);
  check('arrow: off on a touch screen', onTouch.pointer === 'normal', JSON.stringify(onTouch));

  // An error, or a missing file, must never take the pointer away.
  await browser.setScreen(1440, 860);
  await browser.visit(home);
  await browser.moveMouse(700, 640);
  await browser.inPage(`document.querySelector('.drawn-arrow svg').children[1].setAttribute = () => { throw new Error('made to fail by the check'); }`);
  await browser.moveMouse(200, 640);
  await browser.moveMouse(300, 640);
  const failed = await browser.inPage(READ_ARROW);
  check('arrow: after an error the normal pointer shows, and the error is reported once', failed.pointer === 'normal' && browser.problems.length === 1 && browser.problems[0].includes('made to fail by the check'), `${JSON.stringify(failed)} ${browser.problems.join(' | ')}`);
  await browser.send('Network.setBlockedURLs', { urls: ['*/shared/cursor.js'] });
  await browser.visit(home);
  await browser.moveMouse(700, 640);
  check('arrow: without its script the normal pointer shows', await browser.inPage(`!document.querySelector('.drawn-arrow') && getComputedStyle(document.body).cursor === 'auto'`));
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

/** A flick of the finger must reach the drawings as a glide too, stay within a screen of the page, and arrive. */
const checkTouchGlide = async (browser, home) => {
  const FLICK_SPEED = 6000;   // pixels a second, a very fast one
  await browser.setScreen(390, 844);
  await browser.visit(home);
  const { lags, steps, screen } = await browser.inPage(`(async () => {
    const travel = [], lags = [];
    const stop = Parallax.onFrame(document.querySelector('main'), ({ scrollLag }) => { travel.push(scrollY - scrollLag); lags.push(scrollLag); });
    const started = performance.now();
    for (let share = 0; share < 1;) {
      await new Promise(requestAnimationFrame);
      share = Math.min(1, (performance.now() - started) / 1500);
      scrollTo({ top: ${FLICK_SPEED} * .5 * (1 - Math.exp(-share * 3)), behavior: 'instant' });
    }
    await new Promise((done) => setTimeout(done, 1500));
    stop();
    return { lags, steps: travel.slice(1).map((position, index) => position - travel[index]), screen: innerHeight };
  })()`);
  // Faster still, and then the page stops at once: the drawings must come to it, not run past it and return.
  const past = await browser.inPage(`(async () => {
    scrollTo({ top: 0, behavior: 'instant' });
    await new Promise((done) => setTimeout(done, 1000));
    let furthest = 0;
    const stop = Parallax.onFrame(document.querySelector('main'), ({ scrollLag }) => { furthest = Math.max(furthest, -scrollLag); });
    const started = performance.now();
    for (let passed = 0; passed < 400;) {
      await new Promise(requestAnimationFrame);
      passed = Math.min(400, performance.now() - started);
      scrollTo({ top: 16 * passed, behavior: 'instant' });
    }
    await new Promise((done) => setTimeout(done, 1200));
    stop();
    return furthest;
  })()`);
  check('a very fast flick that stops at once: the drawings do not run past the page', past < 1, `${past.toFixed(1)}px past`);
  check('a flick glides: the drawings trail the page', Math.max(...lags) > 50, Math.max(...lags));
  check('a flick glides: the drawings stay within a screen of the page', Math.max(...lags) <= screen, Math.max(...lags));
  check('a flick glides: the drawings never go back, and arrive', steps.every((step) => step >= -0.01) && lags.at(-1) === 0, `${Math.min(...steps)}, ${lags.at(-1)}`);
  await browser.setScreen(1440, 860);
};

/** When the page turns around, the drawings turn too, at once. They used to carry on the old way for 0.15 seconds. */
const checkTurningBack = async (browser, home) => {
  const TURN_AT_MOST_MS = 100;
  for (const [width, height] of [[1440, 860], [390, 844]]) {
    await browser.setScreen(width, height);
    await browser.visit(home);
    const late = await browser.inPage(`(async () => {
      const seen = [];
      const stop = Parallax.onFrame(document.querySelector('main'), ({ scrollLag }) => seen.push([performance.now(), scrollY, scrollY - scrollLag]));
      const started = performance.now();
      const speed = 1.5;   // pixels a millisecond
      for (let passed = 0; passed < 1200;) {
        await new Promise(requestAnimationFrame);
        passed = performance.now() - started;
        scrollTo({ top: speed * (passed < 600 ? passed : 1200 - passed), behavior: 'instant' });
      }
      stop();
      const turnOf = (column) => seen.reduce((highest, moment) => (moment[column] > highest[column] ? moment : highest))[0];
      return turnOf(2) - turnOf(1);
    })()`);
    check(`turning back at ${width}x${height}: the drawings turn with the page`, late <= TURN_AT_MOST_MS, `${Math.round(late)} ms late`);
  }
  await browser.setScreen(1440, 860);
};

/** One flick from step to step must not rush its picture, and a reader who turns around must see the story turn too. */
const checkHowPace = async (browser, home, width, height) => {
  const SHORTEST_CHANGE_MS = 1500;   // from one finished picture to the next, after a flick of 0.4 seconds
  const TURN_AT_MOST_MS = 120;
  await browser.addEarlyScript(RECORD_HOW);
  await browser.setScreen(width, height);
  await browser.visit(home);
  for (const step of [2, 3, 4]) {
    await scrollHow(browser, step - 1 + HOW_FINISHED);
    const seen = await browser.inPage(`(async () => {
      const section = document.getElementById('how-it-works');
      const buttons = [...section.querySelectorAll('.step-buttons button')];
      const readStory = () => { const now = buttons.findIndex((button) => button.hasAttribute('aria-current')); return now + Number(buttons[now].style.getPropertyValue('--share')); };
      const from = scrollY;
      const distance = (section.offsetHeight - section.querySelector('.pinned-area').clientHeight) * ${howShareAt(step + HOW_FINISHED) - howShareAt(step - 1 + HOW_FINISHED)};
      const moments = [];
      const play = async (duration, placeAt) => {
        dispatchEvent(new WheelEvent('wheel'));   // a person scrolls; without one it would pass for a screen reader
        const started = performance.now();
        for (let passed = 0; passed < duration;) {
          await new Promise(requestAnimationFrame);
          passed = performance.now() - started;
          scrollTo({ top: from + distance * placeAt(passed), behavior: 'instant' });
          await new Promise((done) => setTimeout(done));   // after the drawing
          moments.push([passed, readStory(), scrollY]);
        }
      };
      await play(3600, (passed) => Math.min(1, passed / 400));
      const last = moments.at(-1)[1];
      const settledAfter = moments.find(([, story]) => story >= last - .01)[0];
      moments.length = 0;
      await play(900, (passed) => 1 - (passed < 450 ? passed : 900 - passed) / 1200);
      const lowest = (column) => moments.reduce((low, moment) => (moment[column] < low[column] ? moment : low))[0];
      return { settledAfter: Math.round(settledAfter), turnsAfter: Math.round(lowest(1) - lowest(2)) };
    })()`);
    check(`how it works ${width}x${height}: a flick to step ${step + 1} does not rush its picture`, seen.settledAfter >= SHORTEST_CHANGE_MS, JSON.stringify(seen));
    check(`how it works ${width}x${height}: step ${step + 1} turns around with the page`, seen.turnsAfter <= TURN_AT_MOST_MS, JSON.stringify(seen));
  }
  // Back and forth at the very start, where the story must not turn back to before its beginning.
  await scrollHow(browser, 0);
  await browser.inPage(`(async () => {
    const from = scrollY;
    for (const screens of [1, 0, 1, 0]) {
      scrollTo({ top: from + innerHeight * screens, behavior: 'instant' });
      for (let frames = 0; frames < (screens ? 10 : 60); frames += 1) await new Promise(requestAnimationFrame);
    }
  })()`);
  const seen = await scrollHow(browser, HOW_FINISHED);
  check(`how it works ${width}x${height}: still draws after quick turns at its start`, howMissing(seen, 0).length === 0 && browser.problems.length === 0, browser.problems.join(' | ') || summary(seen));
};

/** The clear window follows the scroll even while the mouse rests on the market, and follows the mouse once it moves. */
const checkRestingMouse = async (browser, home) => {
  const readWindow = `document.querySelector('#opening .window-edge').getBoundingClientRect().left`;
  await browser.setScreen(1440, 860);
  await browser.visit(home);
  await browser.moveMouse(700, 600);
  const seen = [];
  for (const screens of [1.3, 1.4, 1.5, 1.6]) {   // here only the window moves
    await browser.inPage(`scrollTo({ top: innerHeight * ${screens}, behavior: 'instant' })`);
    await sleep(1100);
    seen.push(await browser.inPage(readWindow));
  }
  check('opening: a resting mouse does not stop the clear window', seen.slice(1).every((left, index) => left - seen[index] > 30), seen.map(Math.round).join());
  await browser.moveMouse(300, 600);
  await sleep(1500);
  const led = await browser.inPage(readWindow);
  check('opening: a moving mouse leads the clear window', led < seen.at(-1) - 200, `${Math.round(led)} from ${Math.round(seen.at(-1))}`);

  await browser.setScreen(390, 844);
  await browser.visit(home);
  await browser.inPage(`scrollTo({ top: innerHeight * 1.6, behavior: 'instant' })`);
  await sleep(1100);
  const before = await browser.inPage(readWindow);
  await browser.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 350, y: 420 }] });
  await browser.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(1300);
  const tapped = await browser.inPage(readWindow);
  check('opening: a tap brings the clear window to the finger', tapped > before + 50, `${Math.round(tapped)} from ${Math.round(before)}`);
  await browser.setScreen(1440, 860);
};

/** On a phone on its side the pictures cannot be pinned, so each draws itself as it comes up, and undraws on the way back. */
const checkSideways = async (browser, home, pictures) => {
  const EARLY_MS = 700;      // after a jump to the picture, when it must not be finished yet
  const FINISHED_MS = 2600;
  await browser.setScreen(844, 390);
  await browser.visit(home);
  await browser.inPage(`(() => {
    const small = document.createElement('canvas');
    small.width = 200; small.height = 100;
    const context = small.getContext('2d', { willReadFrequently: true });
    window.readPicture = (canvas) => { context.clearRect(0, 0, 200, 100); context.drawImage(canvas, 0, 0, 200, 100); return context.getImageData(0, 0, 200, 100).data.slice(); };
    window.changeOf = (one, other) => Math.round(one.reduce((sum, value, i) => sum + Math.abs(value - other[i]), 0) / 255);
  })()`);
  const seen = [];
  for (const picture of pictures) {
    seen.push(await browser.inPage(`(async () => {
      const wait = (time) => new Promise((done) => setTimeout(done, time));
      const canvas = document.querySelector('${picture}');
      const box = canvas.getBoundingClientRect();
      const pageTop = box.top + scrollY;
      const goTo = (top) => scrollTo({ top: pageTop - top, behavior: 'instant' });   // the picture's top, from the top of the screen
      goTo(innerHeight + 20); await wait(150);
      const start = readPicture(canvas);
      goTo((innerHeight - box.height) / 2); await wait(${EARLY_MS});
      const early = readPicture(canvas);
      await wait(${FINISHED_MS - EARLY_MS});
      const end = readPicture(canvas);
      goTo(innerHeight * .8); await wait(${EARLY_MS * 2});
      return { drawn: changeOf(start, end), left: changeOf(early, end), back: changeOf(readPicture(canvas), end) };
    })()`));
  }
  const name = `phone on its side, ${pictures[0].split(' ')[0]}`;
  const facts = JSON.stringify(seen);
  check(`${name}: every picture draws itself as it comes up`, seen.every(({ drawn }) => drawn > 60), facts);
  check(`${name}: a flick does not rush them`, seen.every(({ left, drawn }) => left > drawn * .05), facts);
  check(`${name}: scrolling back undraws them`, seen.every(({ back, drawn }) => back > drawn * .15), facts);
  check(`${name}: no errors`, browser.problems.length === 0, browser.problems.join(' | '));
  await browser.setScreen(1440, 860);
};

/** A screen reader scrolls to the text it reads if that is off the screen. The page must then show the same words. */
const checkSpokenWords = async (browser, home, width, height) => {
  const SHOWN_WITHIN_MS = 1500;
  const COPIED = { opening: 4, 'how-it-works': 6, 'what-we-build': width < PHONE_WIDTH ? 0 : 3, candlesticks: 3, pods: 5, contact: 1 };
  const countCopies = `Object.fromEntries([...document.querySelectorAll('main > section')].map((section) => [section.id, section.querySelectorAll('.spoken-words > :not(ol, ul), .spoken-words li').length]))`;
  await browser.setScreen(width, height);
  await browser.visit(home);
  const copies = await browser.inPage(countCopies);
  check(`spoken words ${width}x${height}: every pinned section has them`, JSON.stringify(copies) === JSON.stringify(COPIED), JSON.stringify(copies));
  const { count, twice, wide } = await browser.inPage(`(() => {
    const wordsOf = (text) => text.textContent.trim();
    const descriptions = [...document.querySelectorAll('.picture-description')].map(wordsOf);
    const texts = [...document.querySelectorAll('main :is(h1, h2, h3, p):not(.picture-note)')]
      .filter((text) => !descriptions.includes(wordsOf(text)) && (!text.closest('#what-we-build') || ${width >= PHONE_WIDTH}));
    const originals = texts.filter((text) => !text.closest('.spoken-words'));
    const isHidden = (text) => text.closest('[aria-hidden="true"]');
    window.spokenTexts = texts.filter((text) => !isHidden(text) && !text.querySelector('a'));
    const isShown = (text) => {
      const box = text.getBoundingClientRect();
      let opacity = 1;
      for (let element = text; element !== document.body; element = element.parentElement) opacity *= getComputedStyle(element).opacity;
      return getComputedStyle(text).visibility !== 'hidden' && opacity > .9 && box.top + box.height / 2 > 0 && box.top + box.height / 2 < innerHeight;
    };
    /** Go to a text as a screen reader does. Returns the words if the page does not show them. */
    window.readAloud = async (text) => {
      const twins = originals.filter((other) => wordsOf(other) === wordsOf(text));
      text.scrollIntoViewIfNeeded(true);
      const started = performance.now();
      while (!twins.some(isShown)) {
        if (performance.now() - started > ${SHOWN_WITHIN_MS}) return [wordsOf(text).slice(0, 30)];
        await new Promise((done) => setTimeout(done, 30));
      }
      return [];
    };
    const copied = [...document.querySelectorAll('.spoken-words :is(h1, h2, h3, p)')].map(wordsOf);
    return { count: spokenTexts.length, twice: originals.filter((text) => !isHidden(text) && copied.includes(wordsOf(text))).map(wordsOf), wide: document.documentElement.scrollWidth };
  })()`);
  const late = [];
  for (const index of [...Array(count).keys(), ...[...Array(count).keys()].reverse()]) late.push(...await browser.inPage(`readAloud(spokenTexts[${index}])`));
  check(`spoken words ${width}x${height}: the page shows what is read, down and back up`, count > 25 && late.length === 0, `${count}: ${late.join(' | ')}`);
  check(`spoken words ${width}x${height}: nothing is read twice, and nothing makes the page wider`, twice.length === 0 && wide <= width, JSON.stringify({ twice, wide }));
  if (width < PHONE_WIDTH) return;
  await browser.setReducedMotion(true);
  await sleep(400);
  const unpinned = await browser.inPage(`({ copies: document.querySelectorAll('.spoken-words').length, hidden: document.querySelectorAll('main :is(h1, h2, h3, p, li)[aria-hidden]:not(.scroll-hint)').length })`);
  check('spoken words: gone when nothing is pinned, and the section has its own words back', unpinned.copies === 0 && unpinned.hidden === 0, JSON.stringify(unpinned));
  await browser.setReducedMotion(false);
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
    // Scroll through each drawn section while the frames are timed.
    for (const [id, lastId, screensBefore, milliseconds] of TIMED_SECTIONS) {
      await browser.inPage(`new Promise((done) => {
        const section = document.getElementById('${id}');
        const before = innerHeight * ${screensBefore};
        const start = section.getBoundingClientRect().top + scrollY - before, length = document.getElementById('${lastId}').getBoundingClientRect().bottom - section.getBoundingClientRect().top - innerHeight + before;
        scrollTo({ top: start, behavior: 'instant' });
        Parallax.frameTimes.length = 0;
        window.mouseTimes = [];
        const started = performance.now();
        const scroll = () => {
          const share = Math.min(1, (performance.now() - started) / ${milliseconds});
          scrollTo({ top: start + length * share, behavior: 'instant' });
          // The mouse moves too, all over the screen, because the arrow follows it in between the frames.
          const x = innerWidth * (0.5 + 0.45 * Math.sin(share * 40)), y = innerHeight * (0.5 + 0.45 * Math.cos(share * 31));
          const under = document.elementFromPoint(x, y);
          const moved = performance.now();
          under.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', clientX: x, clientY: y }));
          mouseTimes.push(performance.now() - moved);
          if (share < 1) requestAnimationFrame(scroll); else done();
        };
        scroll();
      })`);
      const [times, mouseTimes] = await browser.inPage('[Parallax.frameTimes, mouseTimes].map((list) => [...list].sort((a, b) => a - b))');
      const slowest = times[Math.floor(times.length * 0.95)] + mouseTimes[Math.floor(mouseTimes.length * 0.95)];   // all but the slowest 1 in 20
      check(`${id} ${width}x${height}: own code under ${MAX_FRAME_MS} ms a frame`, slowest < MAX_FRAME_MS, `${slowest} ms over ${times.length} frames`);
      if (onlyGroup === 'timing') console.log(`${id} ${width}x${height}: ${slowest.toFixed(1)} ms a frame, all but the slowest 1 in 20 of ${times.length}`);
    }
  }
};

const checkScriptsOff = async (browser, home, contact) => {
  await browser.setScripts(false);
  await browser.visit(home);
  const words = await browser.inPage(`[...document.querySelectorAll('main > section')].filter((section) => section.innerText.trim() && getComputedStyle(section).visibility === 'visible').length`);
  check('scripts off: every section shows its words', words === SECTIONS.length, words);
  await checkUnpinned(browser, 'scripts off', 'still');
  await checkHowWords(browser, 'scripts off', { withPictures: false });
  await checkBuildFinished(browser, 'scripts off', 1440);
  await checkClosingFinished(browser, 'scripts off', { withPictures: false });
  check('scripts off: the normal pointer shows', await browser.inPage(`getComputedStyle(document.body).cursor`) === 'auto');
  await browser.takePicture('scripts-off');
  await checkOldContactLink(browser, contact, ' with scripts off');
};

/** On a slow connection the headline's font can arrive long before the other two. The headline must fit the page meanwhile. */
const checkSlowFonts = async (browser, home) => {
  const headline = () => browser.inPage(`(() => {
    const { left, right } = document.querySelector('#opening .headline').getBoundingClientRect();
    return { left: Math.round(left), right: Math.round(right), screen: innerWidth };
  })()`);
  const fits = ({ left, right, screen }) => left >= 0 && right <= screen;
  const isLoaded = (family) => browser.inPage(`[...(document.fonts ?? [])].some((font) => font.family.replaceAll('"', '') === '${family}' && font.status === 'loaded')`);
  const waitFor = async (condition) => {
    for (let tries = 0; tries < 100 && !await condition(); tries += 1) await sleep(50);
  };
  await browser.setScreen(1440, 860);
  await browser.inPage(`location.replace('about:blank')`);
  await sleep(SETTLE_MS);
  browser.heldRequests = [];
  await browser.send('Fetch.enable', { patterns: [{ urlPattern: '*/geist.woff2' }, { urlPattern: '*/inter.woff2' }] });
  const isHeld = (file) => browser.heldRequests.some(({ address }) => address.endsWith(file));
  /** Chrome can ask for a held file twice, so keep letting it through until the font is there. */
  const letThrough = (file, family) => waitFor(async () => {
    const ready = browser.heldRequests.filter(({ address }) => address.endsWith(file));
    browser.heldRequests = browser.heldRequests.filter((request) => !ready.includes(request));
    for (const { id } of ready) await browser.send('Fetch.continueRequest', { requestId: id });
    return isLoaded(family);
  });
  await browser.send('Page.navigate', { url: home });
  await waitFor(() => isHeld('/geist.woff2') && isHeld('/inter.woff2'));
  await waitFor(() => browser.inPage(`Boolean(document.querySelector('#opening-title')?.style.fontSize)`));   // the page has measured without them
  await sleep(SETTLE_MS);
  await letThrough('/geist.woff2', 'Geist');
  await sleep(SETTLE_MS);
  const early = await headline();
  check('slow fonts: the text font is still on its way', await isLoaded('Geist') && isHeld('/inter.woff2') && !await isLoaded('Inter'));
  check('slow fonts: the headline fits as soon as its own font is there', fits(early), JSON.stringify(early));
  await letThrough('/inter.woff2', 'Inter');
  await browser.send('Fetch.disable');
  await sleep(SETTLE_MS);
  const late = await headline();
  check('slow fonts: the headline still fits with all fonts', fits(late), JSON.stringify(late));
};

const checkSizes = async (browser, home, mode) => {
  for (const [width, height] of SIZES) await checkLayout(browser, home, width, height, mode);
};

const run = async () => {
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
  const home = `http://127.0.0.1:${server.address().port}/`;
  const contact = `${home}contact.html`;
  const groups = {
    // The groups that take longest start first.
    'how-pace': (browser) => checkHowPace(browser, home, 1440, 860),
    'how-pace-phone': (browser) => checkHowPace(browser, home, 390, 844),
    'how-buttons': (browser) => checkHowButtons(browser, home),
    ...Object.fromEntries([...SIZES].sort((a, b) => b[0] * b[1] - a[0] * a[1]).map(([width, height]) => (
      [`opening-${width}x${height}`, (browser) => checkOpening(browser, home, width, height)]
    ))),
    loop: async (browser) => {
      await checkHeaderTrack(browser, home);
      await checkDrawingLoop(browser, home);
      await checkGlide(browser, home);
      await checkTouchGlide(browser, home);
      await checkTurningBack(browser, home);
      await checkRestingMouse(browser, home);
      await checkScriptsOff(browser, home, contact);
    },
    'build-lines': (browser) => checkBuildLines(browser, home, BUILD_LINE_SCREENS.filter((_, index) => index % 2 === 0)),
    'build-lines-2': (browser) => checkBuildLines(browser, home, BUILD_LINE_SCREENS.filter((_, index) => index % 2 === 1)),
    ...Object.fromEntries(SIZES.map(([width, height]) => [`how-${width}x${height}`, (browser) => checkHow(browser, home, width, height)])),
    ...Object.fromEntries(SIZES.map(([width, height]) => [`build-${width}x${height}`, (browser) => checkBuild(browser, home, width, height)])),
    ...Object.fromEntries(SIZES.map(([width, height]) => [`closing-${width}x${height}`, (browser) => checkClosing(browser, home, width, height)])),
    'closing-words': (browser) => checkClosingWords(browser, home, CLOSING_WORD_SCREENS.filter((_, index) => index % 2 === 0)),
    'closing-words-2': (browser) => checkClosingWords(browser, home, CLOSING_WORD_SCREENS.filter((_, index) => index % 2 === 1)),
    'closing-still': (browser) => checkClosingStill(browser, home),
    'closing-changes': (browser) => checkClosingChanges(browser, home),
    'cursor-changes': (browser) => checkCursorChanges(browser, home),
    cursor: (browser) => checkCursor(browser, home),
    'build-still': (browser) => checkBuildStill(browser, home),
    'build-changes': (browser) => checkBuildChanges(browser, home),
    'how-labels': (browser) => checkHowLabels(browser, home),
    'how-still': (browser) => checkHowStill(browser, home),
    sideways: (browser) => checkSideways(browser, home, [1, 2, 3, 4, 5, 6].map((step) => `#how-it-works .steps > li:nth-child(${step}) canvas`)),
    'sideways-closing': (browser) => checkSideways(browser, home, CLOSING_IDS.map((id) => `#${id} canvas`)),
    spoken: (browser) => checkSpokenWords(browser, home, 1440, 860),
    'spoken-phone': (browser) => checkSpokenWords(browser, home, 390, 844),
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
    'violet-statement': (browser) => checkStatementLogo(browser, home),
    'opening-fallbacks': async (browser) => {
      await checkHiddenButtons(browser, home);
      await checkNoWebGL(browser, home);
      await checkShortScreens(browser, home);
      await checkLostWebGL(browser, home);
      await checkSlowFonts(browser, home);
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
