// From visits and movements to a list of stops: which city, when, and how they got there.
// Plain sums over places and dates. The exact places are dropped here: a stop only has its city's own coordinates.
import {km} from './geo.js';

const HOUR = 36e5;
const at = c => [c.lat, c.lon];

export function findStops({visits, moves}, world) {
  const flights = joinFlights(moves.filter(m => m.mode === 'fly')).filter(f => km(f.from, f.to) > 100);
  const seen = [
    ...visits.map(v => ({s: v.s, e: v.e, off: v.off, offEnd: v.offEnd, p: v.p})),
    ...flights.map(f => ({s: f.s, e: f.s, off: f.off, offEnd: f.off, p: f.from, out: true})),
    ...flights.map(f => ({s: f.e, e: f.e, off: f.offEnd, offEnd: f.offEnd, p: f.to, in: true})),
  ].sort((a, b) => a.s - b.s || a.e - b.e);

  let stays = [];
  for (const o of seen) {
    const city = world.cityAt(o.p);
    if (!city) continue;
    const last = stays.at(-1), hours = Math.max(0.01, (o.e - o.s) / HOUR);
    if (last && !(o.in && last.out) && km(at(last.city), at(city)) < 60) join(last, {...o, from: o.s, to: o.e, city, hours: new Map([[city, hours]])});
    else stays.push({from: o.s, to: o.e, off: o.off, offEnd: o.offEnd, in: !!o.in, out: !!o.out, city, hours: new Map([[city, hours]])});
  }

  // An airport an hour or two from where they were staying isn't a stop of its own. A change of planes is.
  stays = drop(stays, (x, prev, next) => {
    if (x.to - x.from > 8 * HOUR || x.in === x.out) return false;
    const side = x.out ? prev : next;
    if (!side || km(at(side.city), at(x.city)) > 250) return false;
    if (x.out) side.out = true; else side.in = true;
    return true;
  });
  // Neither is somewhere they drove through, unless it was another country and they stayed a while.
  stays = drop(stays, (x, prev, next) => {
    if (x.in || x.out || !prev || !next) return false;
    const h = (x.to - x.from) / HOUR, abroad = x.city.code !== prev.city.code || x.city.code !== next.city.code;
    return h < (abroad ? 3 : 10);
  });

  return stays.map((x, i) => ({
    ...stop(x.city), from: x.from, to: x.to, off: x.off ?? guess(x.city), offEnd: x.offEnd ?? guess(x.city),
    mode: i ? howBetween(stays[i - 1], x, flights, moves) : null,
  }));
}

export const stop = c => ({name: c.name, code: c.code, country: c.country, lat: c.lat, lon: c.lon});
const guess = c => Math.round(c.lon / 15) * 60;

function join(a, b) {
  a.to = Math.max(a.to, b.to); a.offEnd = b.offEnd; a.in ||= b.in; a.out ||= b.out;
  for (const [c, h] of b.hours) a.hours.set(c, (a.hours.get(c) || 0) + h);
  a.city = [...a.hours].reduce((x, y) => y[1] > x[1] ? y : x)[0];
}

function drop(stays, test) {
  const out = [];
  for (let i = 0; i < stays.length; i++) {
    const x = stays[i];
    if (test(x, out.at(-1), stays[i + 1])) continue;
    const last = out.at(-1);
    if (last && !(last.out && x.in) && km(at(last.city), at(x.city)) < 60) join(last, x);
    else out.push(x);
  }
  return out;
}

// Phones often cut one flight into pieces when the signal comes and goes.
function joinFlights(list) {
  const out = [];
  for (const f of list) {
    const last = out.at(-1);
    if (last && f.s - last.e < 40 * 6e4 && km(last.to, f.from) < 150) { last.e = Math.max(last.e, f.e); last.to = f.to; last.offEnd = f.offEnd; }
    else out.push({...f});
  }
  return out;
}

function howBetween(a, b, flights, moves) {
  const A = at(a.city), B = at(b.city), d = km(A, B);
  if (flights.some(f => f.s >= a.from && f.e <= b.to && km(f.from, A) < 300 && km(f.to, B) < 300 && km(f.from, f.to) > d / 2)) return 'fly';
  const between = moves.filter(m => m.mode !== 'fly' && m.s >= a.to - HOUR && m.e <= b.from + HOUR);
  const longest = between.reduce((x, m) => { const l = km(m.from, m.to); return l > x.l ? {l, mode: m.mode} : x; }, {l: 0, mode: 'road'});
  const covered = between.reduce((s, m) => s + km(m.from, m.to), 0);
  if (covered > d / 2) return longest.mode;
  return d > 500 || d / Math.max(0.5, (b.from - a.to) / HOUR) > 200 ? 'fly' : longest.mode; // Timeline missed it
}

const local = (t, off) => new Date(t + off * 6e4);
export const yearOf = (t, off) => local(t, off).getUTCFullYear();
export const monthOf = s => s.from == null ? null : local(s.from, s.off).getUTCMonth();

export function years(stops) {
  const set = new Set();
  stops.forEach((s, i) => { if (i) set.add(yearOf(s.from, s.off)); });
  return [...set].sort((a, b) => b - a);
}

// The year's stops, starting from wherever they were on the first of January.
export function stopsOf(stops, year) {
  const list = stops.filter((s, i) => i && yearOf(s.from, s.off) === year);
  const before = stops[stops.indexOf(list[0]) - 1];
  return list.length ? [{...before, mode: null}, ...list.map(s => ({...s}))] : [];
}

// Hidden stops disappear from the route: Amman, (Doha), London becomes one flight.
export function route(stops) {
  const out = [];
  let mode = null;
  for (const s of stops) {
    mode = s.mode === 'fly' || mode === 'fly' ? 'fly' : s.mode;
    if (s.hidden) continue;
    const last = out.at(-1);
    if (last && last.lat === s.lat && last.lon === s.lon) { mode = null; continue; }
    out.push({...s, mode: out.length ? mode : null});
    mode = null;
  }
  return out;
}

export function count(stops) {
  const visits = new Map(), home = stops[0];
  let flights = 0, dist = 0;
  stops.forEach((s, i) => {
    if (!i) return;
    if (s.mode === 'fly') flights++;
    dist += km(at(stops[i - 1]), at(s));
    if (s.lat !== home.lat || s.lon !== home.lon) {
      const key = s.lat + ',' + s.lon, v = visits.get(key) || {stop: s, times: 0};
      v.times++; visits.set(key, v);
    }
  });
  const top = [...visits.values()].reduce((a, b) => !a || b.times > a.times ? b : a, null);
  return {flights, countries: new Set(stops.map(s => s.code)).size, km: Math.round(dist), top};
}
