// Opens index.html in real Chrome with the network cut, makes a video in each look, and checks that nothing tried to leave.
// Needs Chrome: node test/browser.mjs [folder for the videos]
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {statSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, readdirSync, rmSync} from 'node:fs';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const {chromium} = createRequire(process.env.PLAYWRIGHT_FROM || import.meta.url)(process.env.PLAYWRIGHT_FROM ? 'playwright' : 'playwright-core');
const page0 = pathToFileURL('index.html').href, dir = process.argv[2] || '.';
mkdirSync(dir, {recursive: true});
const b = await chromium.launch({channel: 'chrome'});

async function run(name, size, steps) {
  const ctx = await b.newContext({viewport: size, acceptDownloads: true, offline: true}), g = await ctx.newPage(), asked = [], errors = [];
  g.on('request', r => { if (!/^(blob|data):/.test(r.url())) asked.push(r.url()); });
  g.on('pageerror', e => errors.push(e.message));
  g.on('console', m => { if (m.type() === 'error' && !/Content Security Policy|Refused/.test(m.text())) errors.push(m.text()); });
  await g.goto(page0);
  await steps(g);
  assert.deepEqual(asked, [page0], name + ': the page asked for something else');
  assert.deepEqual(errors, [], name);
  // even code that wanted to send something can't
  const tries = await g.evaluate(async () => [
    await fetch('https://example.com/?trip').then(() => 'sent', () => 'refused'),
    await new Promise(r => { const i = new Image(); i.onload = () => r('sent'); i.onerror = () => r('refused'); i.src = 'https://example.com/a.png'; }),
    await new Promise(r => { addEventListener('securitypolicyviolation', e => r(e.effectiveDirective), {once: true}); navigator.sendBeacon('https://example.com/', 'x'); setTimeout(() => r('sent'), 1000); }),
  ]);
  assert.deepEqual(tries, ['refused', 'refused', 'connect-src'], name);
  assert.equal(await g.evaluate(() => localStorage.length + document.cookie.length), 0);
  await ctx.close(); console.log('ok', name);
}
async function save(g, file) {
  const [d] = await Promise.all([g.waitForEvent('download', {timeout: 110000}), g.click('#save')]);
  await d.saveAs(`${dir}/${file}`); assert.ok(statSync(`${dir}/${file}`).size > 200000);
}
// The web address: load it, cut the network and stop the server, make the video, close it, then look for anything left behind.
async function web(name, options) {
  let served = 0;
  const server = createServer((q, r) => { served++; r.setHeader('content-type', 'text/html'); r.end(readFileSync('index.html')); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`, profile = mkdtempSync(join(tmpdir(), 'profile-')), box = mkdtempSync(join(tmpdir(), 'trip-'));
  const mark = 'MARK' + Date.now() + 'X', file = join(box, 'Timeline.json');
  writeFileSync(file, readFileSync('examples/Timeline.json', 'utf8').replaceAll('"made-up"', `"${mark}"`));
  const open = () => chromium.launchPersistentContext(profile, {channel: 'chrome', acceptDownloads: true, ...options});
  let ctx = await open(), g = await ctx.newPage();
  await g.goto(url);
  if (options.hasTouch) assert.ok(await g.isHidden('#get'), 'a phone goes straight to the picker');
  else {
    const [d] = await Promise.all([g.waitForEvent('download'), g.click('#get a')]);
    const copy = join(box, 'copy.html'); await d.saveAs(copy);
    assert.ok(readFileSync(copy).equals(readFileSync('index.html')), 'the download is the page, byte for byte');
    await g.click('#here');
  }
  const before = served;
  await ctx.setOffline(true); await new Promise(r => { server.close(r); server.closeAllConnections(); });
  await g.waitForFunction(() => /internet is off/.test(document.querySelector('#net').textContent));
  await g.screenshot({path: `${dir}/${name}.png`});
  await g.setInputFiles('#file', file); await g.waitForSelector('#edit:not([hidden])'); await g.click('text=15 s');
  if (options.hasTouch) { await g.click('#save'); await g.waitForFunction(() => /ready|Saved/.test(document.querySelector('#status').textContent), null, {timeout: 110000}); }
  else await save(g, name + '.mp4');
  assert.equal(served, before);
  await g.close(); await ctx.close();
  const holding = [], look = d => { for (const e of readdirSync(d, {withFileTypes: true})) { const p = join(d, e.name); if (e.isDirectory()) look(p); else if (e.isFile() && readFileSync(p).includes(mark)) holding.push(p); } };
  look(profile);
  assert.deepEqual(holding, [], 'the browser kept something from the Timeline file');
  // the same browser, opened again on the same address
  const again = createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(readFileSync('index.html')); });
  await new Promise(r => again.listen(+new URL(url).port, '127.0.0.1', r));
  ctx = await open(); g = await ctx.newPage(); await g.goto(url);
  const left = await g.evaluate(async () => ({local: localStorage.length, session: sessionStorage.length, cookies: document.cookie, db: (await indexedDB.databases()).length,
    caches: (await caches.keys()).length, workers: (await navigator.serviceWorker.getRegistrations()).length, stops: document.querySelectorAll('#stops li').length}));
  assert.deepEqual(left, {local: 0, session: 0, cookies: '', db: 0, caches: 0, workers: 0, stops: 0});
  await ctx.close(); again.closeAllConnections(); again.close();
  rmSync(profile, {recursive: true, force: true}); rmSync(box, {recursive: true, force: true});
  console.log('ok', name + ': network cut after loading, video made, nothing left after closing');
}
const jobs = {
  webpc: () => web('web-computer', {viewport: {width: 1100, height: 820}}),
  webphone: () => web('web-phone', {viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true}),
  pixel: () => run('Android file, pixel look', {width: 1100, height: 820}, async g => {
    await g.setInputFiles('#file', 'examples/Timeline.json'); await g.waitForSelector('#edit:not([hidden])');
    assert.equal(await g.locator('#stops li').count(), 26);
    await save(g, 'pixel.mp4');
  }),
  map: () => run('iPhone file, map look, one stop hidden', {width: 1100, height: 820}, async g => {
    await g.setInputFiles('#file', 'examples/location-history.json'); await g.waitForSelector('#edit:not([hidden])');
    await g.locator('#stops li', {has: g.locator('time', {hasText: '19 Jul'})}).first().getByText('Hide').click();
    await g.click('#look [data-v=map]'); await g.click('text=15 s'); await save(g, 'map.mp4');
  }),
  phone: () => run('typed cities on a phone', {width: 390, height: 844}, async g => {
    await g.click('text=Type my cities');
    for (const c of ['Amman', 'Abu Dhabi x12', 'Istanbul']) { await g.fill('#add', c); await g.press('#add', 'Enter'); }
    assert.equal(await g.locator('#stops li').count(), 26);
    await g.fill('#title', 'عمان - أبوظبي'); await g.waitForTimeout(2500);
    assert.ok(await g.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.equal(await g.locator('#length [aria-pressed=true]').textContent(), '30 s');
    await g.evaluate(() => scrollTo(0, 0)); await g.screenshot({path: `${dir}/phone.png`});
    await g.fill('#add', 'Nowhereville'); await g.press('#add', 'Enter');
    assert.match(await g.locator('#status').textContent(), /No city called/);
  }),
  night: () => run('typed cities, night look', {width: 1100, height: 820}, async g => {
    await g.click('text=See a made-up year'); await g.click('#look [data-v=night]'); await g.click('text=15 s'); await save(g, 'night.mp4');
  }),
  wrong: () => run('a wrong file', {width: 390, height: 844}, async g => {
    await g.setInputFiles('#file', 'package.json');
    await g.waitForFunction(() => /doesn’t look like/.test(document.querySelector('#problem').textContent));
  }),
};
const only = process.argv[3];
try { await Promise.all(Object.entries(jobs).filter(([k]) => !only || k === only).map(([, f]) => f())); } finally { await b.close(); }
