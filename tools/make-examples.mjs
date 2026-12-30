// Writes a made-up year in both phone layouts, for the tests and for trying the page. Nobody's real trips.
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
const cities = JSON.parse(readFileSync('data/cities.json', 'utf8')).cities;
const find = n => cities.find(c => c[0] === n);
const zone = {JOR: 180, ARE: 240, TUR: 180, QAT: 180, GBR: 0, EGY: 120, ITA: 60};
// city, day it starts (month-day), how they got there, hours of stay when it's short
export const YEAR = [
  ['Amman', '01-01'], ['Abu Dhabi', '01-11', 'fly'], ['Amman', '01-15', 'fly'], ['Abu Dhabi', '02-08', 'fly'], ['Amman', '02-12', 'fly'],
  ['Istanbul', '03-20', 'fly'], ['Amman', '03-26', 'fly'], ['Abu Dhabi', '04-12', 'fly'], ['Dubai', '04-15', 'road'], ['Amman', '04-18', 'fly'],
  ['Aqaba', '05-07', 'road'], ['Amman', '05-10', 'road'], ['Abu Dhabi', '06-14', 'fly'], ['Amman', '06-18', 'fly'],
  ['Doha', '07-19', 'fly', 3], ['London', '07-19', 'fly'], ['Rome', '07-27', 'fly'], ['Florence', '07-30', 'train'], ['Rome', '08-02', 'train'], ['Amman', '08-03', 'fly'],
  ['Abu Dhabi', '09-13', 'fly'], ['Amman', '09-17', 'fly'], ['Cairo', '10-08', 'fly'], ['Amman', '10-12', 'fly'], ['Abu Dhabi', '11-15', 'fly'], ['Amman', '11-19', 'fly'],
];
const iso = (t, off) => new Date(t + off * 6e4).toISOString().replace('Z', (off < 0 ? '-' : '+') + String(Math.abs(off) / 60).padStart(2, '0') + ':00');
export function make(kind) {
  const ios = kind === 'iphone', out = [];
  const p = (lat, lon) => ios ? `geo:${lat.toFixed(6)},${lon.toFixed(6)}` : `${lat.toFixed(7)}°, ${lon.toFixed(7)}°`;
  const num = n => ios ? String(n) : n;
  const visit = (s, e, off, lat, lon) => out.push({startTime: iso(s, off), endTime: iso(e, off), visit: {hierarchyLevel: num(0), probability: num(0.8),
    topCandidate: {[ios ? 'placeID' : 'placeId']: 'made-up', semanticType: ios ? 'Unknown' : 'UNKNOWN', probability: num(0.7), placeLocation: ios ? p(lat, lon) : {latLng: p(lat, lon)}}}});
  const move = (s, e, off, a, b, type) => out.push({startTime: iso(s, off), endTime: iso(e, off), activity: {
    start: ios ? p(...a) : {latLng: p(...a)}, end: ios ? p(...b) : {latLng: p(...b)}, distanceMeters: num(1000),
    topCandidate: {type: ios ? type.toLowerCase().replaceAll('_', ' ') : type, probability: num(0.9)}}});
  const start = i => Date.parse(`2026-${YEAR[i][1]}T${YEAR[i][3] ? '10' : i && YEAR[i - 1][3] ? '19' : '08'}:00:00Z`);
  YEAR.forEach(([name, , how, short], i) => {
    const c = find(name), off = zone[c[1]], s = start(i);
    const end = i + 1 < YEAR.length ? start(i + 1) - (YEAR[i + 1][2] === 'fly' ? 5 : 4) * 36e5 : Date.parse('2026-12-20T20:00:00Z');
    const days = short ? 1 : Math.max(1, Math.floor((end - s) / 864e5));
    for (let d = 0; d < days; d++) { // two places a day, a few kilometres apart
      const a = s + d * (end - s) / days, b = s + (d + 1) * (end - s) / days, m = a + (b - a) * 0.6;
      visit(a, m - 18e5, off, c[2] + 0.01, c[3] + 0.012); move(m - 18e5, m, off, [c[2] + 0.01, c[3] + 0.012], [c[2] - 0.03, c[3]], 'IN_PASSENGER_VEHICLE');
      visit(m, b, off, c[2] - 0.03, c[3]);
    }
    const next = YEAR[i + 1];
    if (next) {
      const n = find(next[0]), type = {fly: 'FLYING', train: 'IN_TRAIN', road: 'IN_PASSENGER_VEHICLE'}[next[2]];
      const airport = next[2] === 'fly' ? 0.2 : 0;
      move(end + 18e5, start(i + 1) - 18e5, off, [c[2] - airport, c[3] + airport / 3], [n[2] - airport, n[3] + airport / 3], type);
    }
  });
  return ios ? out : {semanticSegments: out, rawSignals: [], userLocationProfile: {frequentPlaces: []}};
}
if (process.argv[1].endsWith('make-examples.mjs')) {
  mkdirSync('examples', {recursive: true});
  writeFileSync('examples/Timeline.json', JSON.stringify(make("android")));
  writeFileSync('examples/location-history.json', JSON.stringify(make("iphone")));
}
