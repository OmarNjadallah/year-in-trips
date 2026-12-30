import {parse, NotATimeline} from './parse.js';
import {makeWorld, km} from './geo.js';
import {findStops, stop, years, stopsOf, route} from './trips.js';
import {makeShapes, makeFilm, plan, FPS, W, H, ZOOM} from './film.js';
import {record} from './record.js';

const $ = id => document.getElementById(id);
const world = makeWorld(JSON.parse($('map').textContent), JSON.parse($('cities').textContent));
const film = makeFilm(makeShapes(world));
const canvas = $('film'), g = canvas.getContext('2d');

let all = [], stops = [], P = null, look = 'pixel', length = 30, typed = false, picked = false;
let playing = false, t = 0, last = 0, busy = null;

const MODES = {fly: 'Flight', road: 'Road', train: 'Train', boat: 'Boat'};
const day = s => new Date(s.from + s.off * 6e4).toLocaleDateString('en-GB', {day: 'numeric', month: 'short', timeZone: 'UTC'});

/* ---------- start ---------- */
// On the web, a computer is offered the file to keep. A phone can't open such a file, so there it's airplane mode.
if (!document.URL.startsWith('file:') && !matchMedia('(pointer: coarse)').matches) { $('get').hidden = false; $('pick').hidden = true; }
$('here').onclick = () => { $('get').hidden = true; $('pick').hidden = false; };
function net() {
  const off = !navigator.onLine, phone = matchMedia('(pointer: coarse)').matches;
  $('net').className = off ? 'off' : '';
  $('net').textContent = off ? 'Your internet is off. Go ahead, and close this page before you switch it on again.'
    : `Want to be sure? ${phone ? 'Switch on airplane mode' : 'Switch off your internet'} first. Everything still works.`;
}
addEventListener('online', net); addEventListener('offline', net); net();

$('open').onclick = () => $('file').click();
$('file').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (f) await load(f);
};
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f && !busy) load(f); });

async function load(f) {
  $('start').hidden = false; $('edit').hidden = true; pause();
  $('get').hidden = true; $('pick').hidden = false; $('problem').textContent = 'Reading…';
  await new Promise(r => setTimeout(r, 30));
  try {
    let json;
    try { json = JSON.parse((await f.text()).replace(/^\uFEFF/, '')); } catch { throw new NotATimeline('This file can’t be read. Export it again and pick the .json file.'); }
    all = findStops(parse(json), world);
    json = null;
    const list = years(all);
    if (!list.length) throw new NotATimeline('No trips out of town in this file. You can type your cities instead.');
    const now = new Date(); // in January people want the year that just ended
    show(now.getMonth() === 0 && list[0] === now.getFullYear() && list.includes(list[0] - 1) ? list[0] - 1 : list[0]);
  } catch (e) {
    if (!(e instanceof NotATimeline)) console.error(e);
    $('problem').textContent = e instanceof NotATimeline ? e.message : 'Something went wrong reading this file.';
  }
}

function show(year) {
  typed = false;
  $('year').replaceChildren(...years(all).map(y => new Option(y, y, false, y === year)));
  $('year').hidden = years(all).length < 2;
  stops = stopsOf(all, year);
  open(year);
}
$('year').onchange = () => show(+$('year').value);

$('type').onclick = () => { typed = true; all = []; stops = []; $('year').hidden = true; open(new Date(Date.now() - 31 * 864e5).getFullYear()); $('add').focus(); };
$('sample').onclick = () => {
  typed = true; stops = []; $('year').hidden = true;
  for (const c of ['Amman', 'Abu Dhabi x4', 'Istanbul', 'Amman', 'Aqaba', 'Amman', 'Doha', 'London', 'Rome', 'Amman', 'Abu Dhabi x3', 'Cairo', 'Amman']) add(c);
  open(new Date(Date.now() - 31 * 864e5).getFullYear());
};
$('again').onclick = () => { busy?.abort(); pause(); all = []; stops = []; $('problem').textContent = ''; $('status').textContent = ''; $('edit').hidden = true; $('start').hidden = false; };

function open(year) {
  $('problem').textContent = ''; $('status').textContent = '';
  $('title').value = `My ${year} journey`;
  $('start').hidden = true; $('edit').hidden = false;
  picked = false; t = 0;
 list(); change(); if (P) start();
}

/* ---------- the stops ---------- */
function list() {
  $('stops').replaceChildren(...stops.map((s, i) => {
    const li = document.createElement('li');
    li.className = s.hidden ? 'off' : '';
    const name = Object.assign(document.createElement('input'), {value: s.name, maxLength: 40});
    name.setAttribute('aria-label', 'Name of stop ' + (i + 1));
    name.onchange = () => { // the same place gets the new name everywhere
      const v = name.value.trim() || s.name;
      for (const x of stops) if (x.lat === s.lat && x.lon === s.lon) x.name = v;
      list(); change();
    };
    const how = button(i ? MODES[s.mode] : 'Start', () => { const k = Object.keys(MODES); s.mode = k[(k.indexOf(s.mode) + 1) % k.length]; list(); change(); });
    how.className = 'how'; how.disabled = !i; how.title = i ? 'Change how you got there' : '';
    const when = document.createElement('time'); if (s.from && i) when.textContent = day(s);
    const hide = button(typed ? 'Remove' : s.hidden ? 'Show' : 'Hide', () => { if (typed) { stops.splice(i, 1); if (stops[0]) stops[0].mode = null; } else s.hidden = !s.hidden; list(); change(); });
    li.append(how, name, when, hide);
    return li;
  }));
}
function button(text, onclick) { return Object.assign(document.createElement('button'), {type: 'button', textContent: text, onclick}); }

// "Istanbul", or "Abu Dhabi x12" for twelve trips there and back
function add(text, city) {
  const m = text.match(/^(.*?)(?:\s*[x×*]\s*(\d{1,2}))?$/i), c = city || world.search(m[1], 1)[0];
  if (!c) return false;
  const go = c => {
    const b = stops.at(-1);
    if (b && b.lat === c.lat && b.lon === c.lon) return;
    stops.push({...stop(c), mode: !b ? null : km([b.lat, b.lon], [c.lat, c.lon]) > 300 ? 'fly' : 'road'});
  };
  const times = Math.min(99, +m[2] || 0), from = stops.at(-1);
  if (times && from && !(from.lat === c.lat && from.lon === c.lon)) for (let i = 0; i < times; i++) { go(c); go(from); }
  else go(c);
  return true;
}
$('add').oninput = () => {
  const text = $('add').value, q = text.replace(/\s*[x×*]\s*\d*$/i, '');
  $('found').replaceChildren(...world.search(q, 5).map(c => {
    const b = button(c.name + ' ', () => choose(text, c)), s = document.createElement('span');
    s.textContent = c.country; b.append(s); return b;
  }));
};
$('add').onkeydown = e => { if (e.key === 'Enter') choose($('add').value); };
function choose(text, city) {
  if (!text.trim()) return;
  if (!add(text.trim(), city)) { $('status').textContent = `No city called “${text.trim()}”. Add a bigger one nearby, then rename it.`; return; }
  $('add').value = ''; $('found').replaceChildren(); $('status').textContent = '';
  list(); $('stops').scrollTop = 1e6; change(); $('add').focus();
}

/* ---------- the film ---------- */
function change() {
  const r = route(stops);
  if (!picked) length = r.length > 12 ? 30 : 15;
  picks();
  P = r.length > 1 ? plan(r, length) : null;
  $('save').disabled = !P; $('screen').hidden = !P;
  if (!P) return pause();
  t = Math.min(t, length);
  paint();
}
function paint() { if (P) film(g, P, t, look, $('title').value.trim()); }
function start() { if (t >= length - 0.05) t = 0; playing = true; last = performance.now(); $('play').classList.remove('paused'); requestAnimationFrame(tick); }
function pause() { playing = false; $('play').classList.add('paused'); }
function tick(now) {
  if (!playing || busy) return;
  t += Math.min(0.1, (now - last) / 1000); last = now;
  if (t >= length) { t = length; paint(); return pause(); }
  paint(); requestAnimationFrame(tick);
}
$('play').onclick = () => { if (!busy) playing ? pause() : start(); };
$('title').oninput = paint;
function picks() {
  for (const b of $('look').children) b.setAttribute('aria-pressed', b.dataset.v === look);
  for (const b of $('length').children) b.setAttribute('aria-pressed', +b.dataset.v === length);
}
$('look').onclick = e => { if (e.target.dataset.v) { look = e.target.dataset.v; picks(); paint(); } };
$('length').onclick = e => { if (e.target.dataset.v) { picked = true; t = t / length * +e.target.dataset.v; length = +e.target.dataset.v; change(); } };

$('save').onclick = async () => {
  if (busy) return busy.abort();
  pause();
  busy = new AbortController();
  const [plan, name, title] = [P, look, $('title').value.trim()];
  $('save').textContent = 'Stop';
  $('side').querySelectorAll('input, select, #stops button, .pick button, #again').forEach(x => x.disabled = true);
  try {
    const out = Object.assign(document.createElement('canvas'), {width: W * ZOOM, height: H * ZOOM}), og = out.getContext('2d');
    const blob = await record(out, i => film(og, plan, i / FPS, name, title), Math.round(plan.seconds * FPS), FPS, busy.signal,
      p => { $('status').textContent = `Making the video, ${Math.round(p * 100)}%. Keep this page open.`; });
    if (blob) await hand(blob, title);
    else $('status').textContent = '';
  } catch (e) {
    console.error(e);
    $('status').textContent = 'This browser couldn’t make the video. Try the newest Chrome or Safari.';
  }
  busy = null;
  $('save').textContent = 'Save video';
  $('side').querySelectorAll('input, select, button').forEach(x => x.disabled = false);
  list();
};

async function hand(blob, title) {
  const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
  const name = (title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'my-journey') + '.' + ext;
  const file = new File([blob], name, {type: blob.type}), url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement('a'), {href: url, download: name});
  $('status').textContent = 'Your video is ready. ';
  // On a phone the share sheet is the way into Photos and Instagram.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({files: [file]})) {
    $('status').append(button('Save or share', () => navigator.share({files: [file]}).catch(() => {})));
  } else {
    link.click();
    $('status').textContent = `Saved as ${name}.`;
  }
}
