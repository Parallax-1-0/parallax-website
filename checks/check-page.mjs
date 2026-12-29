// Checks the page in a private copy of Chrome. Needs Node 22 or later and Google Chrome on a Mac.
//
//   node checks/check-page.mjs                    run every check
//   node checks/check-page.mjs --pictures FOLDER  also save a picture of each section at each size
//   node checks/check-page.mjs --only NAME        run one group: sizes, reduced-motion, links, loop,
//                                                 violet-statement, opening-fallbacks, how-labels,
//                                                 how-still, how-buttons, build-lines,
//                                                 build-lines-2, build-still,
//                                                 build-changes, timing, or opening-1440x860,
//                                                 how-1440x860 and build-1440x860 (or another size)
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
const TIMED_SCROLL_MS = 1600;     // how long the timing check takes to scroll through a section
const TIMED_SECTIONS = [['opening', 0], ['how-it-works', 0], ['what-we-build', 0.6]];   // and how many screens early each starts to draw
const MAX_FRAME_MS = 4;           // our own code's share of a frame, from the build plan
const NARROW_WIDTH = 900;         // the opening is shorter up to here, as in sections/opening/opening.css
// The opening's length, and where its violet screen is halfway up, in screens of scrolling. From the approved mockup.
const OPENING_WIDE = { length: 4, violetHalfway: 3.52 };
const OPENING_NARROW = { length: 3.72, violetHalfway: 3.09 };
// "How it works": its length in screens of scrolling, and up to which width the shorter one applies. From the approved mockup.
const HOW_WIDE = 6.6;
const HOW_NARROW = 5.6;
const HOW_NARROW_WIDTH = 860;
const HOW_STORY = 5.6;            // STORY_LENGTH in sections/how-it-works/how-it-works.js: the same distance, counted in steps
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

/* ---- Fonts ----
   The page waits for Google Fonts before it runs its scripts, and Google sometimes takes 10 seconds to answer. So each
   font is downloaded once and handed to every Chrome, and a slow network cannot fail a check of the page. */
const FONT_HOSTS = ['https://fonts.googleapis.com/*', 'https://fonts.gstatic.com/*'];
const FONT_TRIES = 4;
const FONT_WAIT_MS = 5000;
const fonts = new Map();          // each address and the promise of its answer
const downloadFont = async (address, userAgent) => {
  for (let tries = 1; ; tries += 1) {
    try {
      const answer = await fetch(address, { headers: { 'user-agent': userAgent }, signal: AbortSignal.timeout(FONT_WAIT_MS) });
      if (!answer.ok) throw new Error(`Google Fonts answered ${answer.status}`);
      return { type: answer.headers.get('content-type'), body: Buffer.from(await answer.arrayBuffer()).toString('base64') };
    } catch (error) {
      if (tries === FONT_TRIES) throw error;
    }
  }
};
const answerFontRequest = async (send, { requestId, request }) => {
  if (!fonts.has(request.url)) fonts.set(request.url, downloadFont(request.url, request.headers['User-Agent']));
  try {
    const { type, body } = await fonts.get(request.url);
    await send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: type }, { name: 'access-control-allow-origin', value: '*' }], body });
  } catch (error) {   // the page then reports a missing font; or the page has already moved on, and nothing is waiting
    await send('Fetch.failRequest', { requestId, errorReason: 'Failed' }).catch(() => {});
    if (!/Invalid InterceptionId/.test(error.message)) console.log(`A font could not be loaded: ${error.message}`);
  }
};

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
    } else if (method === 'Fetch.requestPaused') {
      answerFontRequest(send, params);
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
      return inPage(`Math.round(document.getElementById('${id}').getBoundingClientRect().top) + 0`);   // + 0 because Chrome cannot send back a -0
    },
  });
  for (const domain of ['Runtime', 'Page', 'Log']) await send(`${domain}.enable`);
  await send('Fetch.enable', { patterns: FONT_HOSTS.map((urlPattern) => ({ urlPattern })) });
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
  check(`${name}: its fonts are loaded`, ['Geist', 'Inter'].every((family) => page.fonts.includes(family)), page.fonts.join());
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
  const top = await browser.topOf('contact');
  check(`old contact link lands on the section${mode}`, Math.abs(top) <= 1, `${top}px away`);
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
/** Wait until a section's drawing has caught up with the scroll position. */
const waitForDrawing = (browser, id) => browser.inPage(`new Promise((done) => {
  let settled = 0;
  const stop = Parallax.onFrame(document.getElementById('${id}'), (frame) => {
    settled = frame.scrollLag === 0 ? settled + 1 : 0;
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
/** Go to a place in the section, counted in steps, and read what it shows. Below 0 is before it is pinned, in screens.
    It comes from the top or the foot of the page in one jump, because the drawing would glide for a second from closer by. */
const scrollHow = async (browser, story, from = 'top') => {
  await browser.inPage(`(async () => {
    scrollTo({ top: ${from === 'top' ? 0 : 'document.documentElement.scrollHeight'}, behavior: 'instant' });
    for (let frames = 0; frames < 2; frames += 1) await new Promise(requestAnimationFrame);
    const section = document.getElementById('how-it-works');
    const top = section.getBoundingClientRect().top + scrollY;
    const distance = section.offsetHeight - section.querySelector('.pinned-area').clientHeight;
    scrollTo({ top: ${story} < 0 ? top + innerHeight * ${story} : top + distance * ${story} / ${HOW_STORY}, behavior: 'instant' });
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
  await browser.inPage(`document.getElementById('how-it-works').scrollIntoView({ behavior: 'instant' })`);
  await sleep(100);   // with reduced motion the page draws once, so there is no motion to wait for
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
    return bottom >= innerHeight ? -top / (height - innerHeight) * ${HOW_STORY} : ${HOW_STORY} + 1 - bottom / innerHeight;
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
      check(`how it works: a window of ${width}x${height} keeps the reader at ${place.toFixed(1)}`, Math.abs(now - place) < 0.02, now);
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
  return [[at(0, 0.97), 'www'], [at(0, 0.75), 'd'], [at(0, 0.48), 'f'], [at(1, 0.75), 'fd'], [at(1, 0.48), 'ff'], [at(2, 0.75), 'ffd'], [at(2, 0.48), 'fff'], [at(2, 0), 'fff']];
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
    // Scroll through each drawn section while the frames are timed.
    for (const [id, screensBefore] of TIMED_SECTIONS) {
      await browser.inPage(`new Promise((done) => {
        const section = document.getElementById('${id}');
        const before = innerHeight * ${screensBefore};
        const start = section.getBoundingClientRect().top + scrollY - before, length = section.offsetHeight - innerHeight + before;
        scrollTo({ top: start, behavior: 'instant' });
        Parallax.frameTimes.length = 0;
        const started = performance.now();
        const scroll = () => {
          const share = Math.min(1, (performance.now() - started) / ${TIMED_SCROLL_MS});
          scrollTo({ top: start + length * share, behavior: 'instant' });
          if (share < 1) requestAnimationFrame(scroll); else done();
        };
        scroll();
      })`);
      const times = await browser.inPage('[...Parallax.frameTimes].sort((a, b) => a - b)');
      const slowest = times[Math.floor(times.length * 0.95)];   // all but the slowest 1 in 20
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
    'build-lines': (browser) => checkBuildLines(browser, home, BUILD_LINE_SCREENS.filter((_, index) => index % 2 === 0)),
    'build-lines-2': (browser) => checkBuildLines(browser, home, BUILD_LINE_SCREENS.filter((_, index) => index % 2 === 1)),
    ...Object.fromEntries(SIZES.map(([width, height]) => [`how-${width}x${height}`, (browser) => checkHow(browser, home, width, height)])),
    ...Object.fromEntries(SIZES.map(([width, height]) => [`build-${width}x${height}`, (browser) => checkBuild(browser, home, width, height)])),
    'build-still': (browser) => checkBuildStill(browser, home),
    'build-changes': (browser) => checkBuildChanges(browser, home),
    'how-labels': (browser) => checkHowLabels(browser, home),
    'how-still': (browser) => checkHowStill(browser, home),
    'how-buttons': (browser) => checkHowButtons(browser, home),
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
