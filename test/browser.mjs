// Opens index.html in real Chrome with the network cut, makes a video in each look, and checks that nothing tried to leave.
// Needs Chrome: node test/browser.mjs [folder for the videos]
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {statSync, mkdirSync} from 'node:fs';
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
const jobs = {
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
