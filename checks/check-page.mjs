// Checks the page in a private copy of Chrome. Needs Node 22 or later and Google Chrome on a Mac.
//
//   node checks/check-page.mjs                    run every check
//   node checks/check-page.mjs --pictures FOLDER  also save a picture of each section at each size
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
const SIZES = [[1440, 860], [1920, 1080], [1024, 700], [390, 844]];
const PHONE_WIDTH = 700;          // narrower than this is treated as a touch phone
const MAX_FRAME_MS = 4;           // our own code's share of a frame, from the build plan
const SETTLE_MS = 400;            // for fonts and the first drawing, after the page has loaded
const ANSWER_LIMIT_MS = 15_000;
const TIME_LIMIT_MS = 90_000;
const FILE_TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png' };

const pictureFlag = process.argv.indexOf('--pictures');
const pictureFolder = pictureFlag > 0 ? resolve(process.argv[pictureFlag + 1] ?? 'pictures') : null;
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
    send,
    inPage,
    setScreen: async (width, height) => {
      const phone = width < PHONE_WIDTH;
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: phone });
      await send('Emulation.setTouchEmulationEnabled', { enabled: phone });
    },
    setReducedMotion: (on) => send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: on ? 'reduce' : 'no-preference' }] }),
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
  const expected = ['#main', '#opening', ...MENU.map((id) => `#${id}`)];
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
  const { identifier } = await browser.send('Page.addScriptToEvaluateOnNewDocument', { source: `addEventListener('DOMContentLoaded', () => { const opening = document.getElementById('opening'); if (opening) opening.style.height = '500vh'; })` });
  await browser.visit(contact);
  const top = await browser.topOf('contact');
  check('old contact link still lands when sections grow while loading', Math.abs(top) <= 1, `${top}px away`);
  await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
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
    await browser.inPage('Parallax.frameTimes.length = 0');
    await sleep(700);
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
  const groups = [
    (browser) => checkSizes(browser, home, ''),
    async (browser) => {
      await browser.setReducedMotion(true);
      await checkSizes(browser, home, '-reduced-motion');
      await browser.setScreen(1440, 860);
      await checkStillDrawing(browser, home);
    },
    async (browser) => {
      await checkMenuLinks(browser, home);
      await checkKeyboard(browser, home);
      await checkOldContactLink(browser, contact, '');
      await checkLateGrowth(browser, contact);
    },
    async (browser) => {
      await checkHeaderTrack(browser, home);
      await checkDrawingLoop(browser, home);
      await checkGlide(browser, home);
      await checkScriptsOff(browser, home, contact);
    },
  ];
  await Promise.all(groups.map(async (group) => group(await openBrowser())));
  for (const { chrome } of browsers) chrome.kill();
  await checkFrameTime(await openBrowser(), home);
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
