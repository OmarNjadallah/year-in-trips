// The promise: nobody gets your data. This reads the finished page the way a suspicious person would.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
const page = readFileSync('index.html', 'utf8');
const rules = page.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
const code = page.match(/<script>([\s\S]*?)<\/script>/)[1];

test('the browser is told to refuse every connection', () => {
  assert.ok(rules.startsWith("default-src 'none';"));
  for (const r of ["connect-src 'none'", "form-action 'none'", "base-uri 'none'", 'img-src data: blob:;', 'media-src blob:;']) assert.ok(rules.includes(r), r);
  assert.ok(!/https?:|\*|script-src[^;]*unsafe/.test(rules));
  assert.ok(page.indexOf('Content-Security-Policy') < page.indexOf('<script'));
});
test('only the script in the file can run, and it is the one the rules name', () => {
  assert.ok(rules.includes(`script-src 'sha256-${createHash('sha256').update(code).digest('base64')}'`));
  assert.equal(page.match(/<script/g).length, 3); // the map, the cities, the code
});
test('the only link is the page itself, to download', () => {
  assert.deepEqual(page.replace(code, '').match(/<a\b[^>]*>/g), ['<a class="main" href="index.html" download="year-in-trips.html">']);
});
test('nothing in the page could load or send anything', () => {
  assert.ok(!/<(iframe|object|embed|form)\b|\ssrc=|url\(|@import/i.test(page.replace(code, '')));
  for (const w of ['fetch(', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'WebTransport', 'RTCPeerConnection', 'sendBeacon', 'importScripts', 'import(', 'serviceWorker',
    'window.open', 'location.', 'location =', 'eval(', 'new Function', 'localStorage', 'sessionStorage', 'indexedDB', 'caches', 'document.cookie', 'geolocation', 'innerHTML']) assert.ok(!code.includes(w), w);
  assert.ok(!/https?:\/\//.test(code.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')));
});
