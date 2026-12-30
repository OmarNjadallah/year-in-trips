import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {make, YEAR} from '../tools/make-examples.mjs';
import {parse, place, time, NotATimeline} from '../src/parse.js';
import {makeWorld} from '../src/geo.js';
import {findStops, stopsOf, years, route, count} from '../src/trips.js';
const read = f => JSON.parse(readFileSync(f, 'utf8'));
const world = makeWorld(read('data/map.json'), read('data/cities.json'));
const names = s => s.map(x => x.name);
const iso = (d, h) => `2026-${d}T${h}:00:00Z`;
const spot = n => { const c = world.search(n)[0]; return [c.lat, c.lon]; };
const g = p => `geo:${p[0]},${p[1]}`;
const visit = (s, e, n) => ({startTime: s, endTime: e, visit: {topCandidate: {placeLocation: g(typeof n === 'string' ? spot(n) : n)}}});
const move = (s, e, a, b, type) => ({startTime: s, endTime: e, activity: {start: g(typeof a === 'string' ? spot(a) : a), end: g(typeof b === 'string' ? spot(b) : b), topCandidate: {type}}});
const stops = list => findStops(parse(list), world);

for (const kind of ['android', 'iphone']) test(`${kind}: the made-up year comes back stop by stop`, () => {
  const all = findStops(parse(make(kind)), world);
  assert.deepEqual(years(all), [2026]);
  const year = stopsOf(all, 2026);
  assert.deepEqual(year.map(s => [s.name, s.mode]), YEAR.map(y => [y[0], y[2] ?? null]));
  const c = count(route(year));
  assert.equal(c.flights, YEAR.filter(y => y[2] === 'fly').length);
  assert.equal(c.countries, 7);
  assert.deepEqual([c.top.stop.name, c.top.times], ['Abu Dhabi', 6]);
});
test('coordinates and times in every spelling', () => {
  assert.deepEqual(place('31.95°, 35.93°'), [31.95, 35.93]);
  assert.deepEqual(place('geo:-31.95,-35.93'), [-31.95, -35.93]);
  assert.deepEqual(place({latLng: '31.95, 35.93'}), [31.95, 35.93]);
  assert.deepEqual(place({latitudeE7: 319500000, longitudeE7: 359300000}), [31.95, 35.93]);
  assert.equal(place('0°, 0°'), null);
  assert.equal(time('2026-01-01T00:00:00.000+03:00').off, 180);
  assert.equal(time('1970-01-01T00:00:00Z'), null);
});
test('old Takeout months are read', () => {
  const E7 = n => { const [a, b] = spot(n); return {latitudeE7: a * 1e7, longitudeE7: b * 1e7}; };
  const d = (s, e) => ({startTimestamp: s, endTimestamp: e});
  const s = findStops(parse({timelineObjects: [
    {placeVisit: {location: E7('Amman'), duration: d(iso('03-01', '00'), iso('03-02', '00'))}},
    {activitySegment: {startLocation: E7('Amman'), endLocation: E7('Cairo'), activityType: 'FLYING', duration: d(iso('03-02', '01'), iso('03-02', '03'))}},
    {placeVisit: {location: E7('Cairo'), duration: d(iso('03-02', '04'), iso('03-05', '00'))}}]}), world);
  assert.deepEqual(s.map(x => [x.name, x.mode]), [['Amman', null], ['Cairo', 'fly']]);
});
test('a trip Timeline has no movement for is still a flight', () => {
  const s = stops([visit(iso('03-01', '00'), iso('03-02', '00'), 'Amman'), visit(iso('03-04', '00'), iso('03-08', '00'), 'Abu Dhabi')]);
  assert.deepEqual(s.map(x => x.mode), [null, 'fly']);
});
test('a flight cut into pieces is one flight', () => {
  const s = stops([visit(iso('03-01', '00'), iso('03-02', '00'), 'Amman'),
    move(iso('03-02', '01'), iso('03-02', '02'), 'Amman', [28, 45], 'flying'), move(iso('03-02', '02'), iso('03-02', '04'), [28, 45], 'Abu Dhabi', 'flying'),
    visit(iso('03-02', '05'), iso('03-08', '00'), 'Abu Dhabi')]);
  assert.deepEqual(names(s), ['Amman', 'Abu Dhabi']);
});
test('flying out of the next city’s airport doesn’t add a stop, changing planes does', () => {
  const s = stops([visit(iso('03-01', '00'), iso('03-05', '00'), 'Dubai'), move(iso('03-05', '02'), iso('03-05', '05'), 'Abu Dhabi', 'Doha', 'flying'),
    move(iso('03-05', '08'), iso('03-05', '15'), 'Doha', 'London', 'flying'), visit(iso('03-05', '17'), iso('03-09', '00'), 'London')]);
  assert.deepEqual(s.map(x => [x.name, x.mode]), [['Dubai', null], ['Doha', 'fly'], ['London', 'fly']]);
});
test('a day out nearby and a town driven through are not trips', () => {
  const s = stops([visit(iso('03-01', '00'), iso('03-02', '00'), 'Amman'), visit(iso('03-02', '08'), iso('03-02', '14'), 'Dead Sea'), visit(iso('03-02', '16'), iso('03-04', '00'), 'Amman'),
    visit(iso('03-04', '02'), iso('03-04', '03'), 'Karak'), visit(iso('03-04', '06'), iso('03-07', '00'), 'Aqaba')]);
  assert.deepEqual(names(s), ['Amman', 'Aqaba']);
});
test('stops carry the city’s own position, never the recorded one', () => {
  const home = [31.9876, 35.8765];
  const s = stops([visit(iso('03-01', '00'), iso('03-05', '00'), home), visit(iso('03-06', '00'), iso('03-09', '00'), 'Cairo')]);
  assert.deepEqual([s[0].lat, s[0].lon], spot('Amman'));
  assert.ok(!/31\.98|35\.87/.test(JSON.stringify(s)));
});
test('a hidden stop leaves the route and its flights become one', () => {
  const year = stopsOf(findStops(parse(make('android')), world), 2026);
  const before = count(route(year)).flights;
  year.find(s => s.name === 'Doha').hidden = true;
  assert.ok(!names(route(year)).includes('Doha'));
  assert.equal(count(route(year)).flights, before - 1);
  const only = year.map((s, i) => ({...s, hidden: s.name === 'Istanbul'}));
  assert.equal(names(route(only)).join().includes('Amman,Amman'), false);
});
test('other files are turned away in plain words', () => {
  for (const f of [{}, [], null, {locations: []}, {semanticSegments: [{}]}]) assert.throws(() => parse(f), NotATimeline);
});
test('people find cities the way they spell them', () => {
  for (const [q, n] of [['istanbul', 'Istanbul'], ['makkah', 'Mecca'], ['tripoli', 'Tripoli'], ['abu d', 'Abu Dhabi'], ['sao paulo', 'São Paulo'], ['petra', 'Petra']]) assert.equal(world.search(q)[0].name, n);
});
