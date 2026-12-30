// Makes data/map.json and data/cities.json from Natural Earth (public domain).
// Usage: node tools/make-map.mjs <folder with the two .geojson files>
// Files: ne_50m_admin_0_countries.geojson, ne_10m_populated_places.geojson
import {execFileSync} from 'node:child_process';
import {readFileSync, writeFileSync, mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir = process.argv[2];
const tmp = join(mkdtempSync(join(tmpdir(), 'map-')), 'map.json');
execFileSync('npx', ['mapshaper', join(dir, 'ne_50m_admin_0_countries.geojson'),
  '-simplify', '45%', 'keep-shapes', '-each', 'a=ADM0_A3,n=NAME_LONG', '-filter-fields', 'a,n',
  '-rename-layers', 'c', '-o', tmp, 'format=topojson', 'quantization=40000'], {stdio: 'inherit'});
const topo = JSON.parse(readFileSync(tmp, 'utf8'));
const map = {
  scale: topo.transform.scale, translate: topo.transform.translate, arcs: topo.arcs.map(a => a.flat()),
  countries: topo.objects.c.geometries.filter(g => g.properties.a !== 'ATA').map(g => ({
    a: g.properties.a, n: g.properties.n, p: g.type === 'Polygon' ? [g.arcs] : g.arcs})),
};
writeFileSync('data/map.json', JSON.stringify(map));

// Everyday English names where Natural Earth uses a longer or older one.
const NAMES = {'Al Aqabah': 'Aqaba', 'Makkah': 'Mecca', 'Al Ayn': 'Al Ain', 'Al Fujayrah': 'Fujairah',
  'Ras al Khaymah': 'Ras Al Khaimah', 'Umm al Qaywayn': 'Umm Al Quwain', 'Al Khalil': 'Hebron', 'As Salt': 'Salt',
  'Az Zarqa': 'Zarqa', 'Al Karak': 'Karak', 'Al Mafraq': 'Mafraq', 'At Tafilah': 'Tafilah', 'Az Zahran': 'Dhahran',
  'Al Jubayl': 'Jubail', 'At Taif': 'Taif', 'Beer Sheva': 'Beersheba'};
const places = JSON.parse(readFileSync(join(dir, 'ne_10m_populated_places.geojson'), 'utf8')).features;
// Places people travel to that are too small for that list. Added by hand: name, country, lat, lon, thousands of people, other names.
const MORE = [['Petra', 'JOR', 30.322, 35.48, 7, 'Wadi Musa'], ['Jerash', 'JOR', 32.28, 35.893, 50], ['Wadi Rum', 'JOR', 29.576, 35.42, 2],
  ['Dead Sea', 'JOR', 31.72, 35.588, 1], ['Jericho', 'PSX', 31.857, 35.444, 20], ['Byblos', 'LBN', 34.123, 35.652, 40, 'Jbeil'],
  ['Sharm El Sheikh', 'EGY', 27.915, 34.33, 73, 'Sharm'], ['Dahab', 'EGY', 28.5, 34.513, 15], ['AlUla', 'SAU', 26.608, 37.923, 5, 'Al Ula'],
  ['Neom', 'SAU', 28.0, 35.2, 1], ['Bodrum', 'TUR', 37.034, 27.43, 40], ['Cappadocia', 'TUR', 38.643, 34.829, 10, 'Goreme'],
  ['Santorini', 'GRC', 36.393, 25.461, 15], ['Mykonos', 'GRC', 37.447, 25.329, 10], ['Ibiza', 'ESP', 38.907, 1.42, 50],
  ['Interlaken', 'CHE', 46.686, 7.863, 6], ['Chamonix', 'FRA', 45.924, 6.87, 9], ['Hallstatt', 'AUT', 47.562, 13.649, 1],
  ['Ayia Napa', 'CYP', 34.989, 34.0, 3], ['Langkawi', 'MYS', 6.35, 99.8, 99], ['Bali', 'IDN', -8.72, 115.17, 100, 'Kuta']];
const OTHER_NAMES = {Bengaluru: 'Bangalore', 'Ho Chi Minh City': 'Saigon', 'Washington, D.C.': 'Washington DC'};
const code = a => a === 'SSD' ? 'SDS' : a; // South Sudan has two codes in the two files
const known = new Set(map.countries.map(c => c.a));
const cities = places.map(f => f.properties).filter(p => known.has(code(p.ADM0_A3)) || p.ADM0NAME).map(p => {
  const name = NAMES[p.NAME] || p.NAME;
  const alt = [p.NAMEASCII, p.NAMEALT, p.NAME_EN, p.NAME, OTHER_NAMES[name]].flatMap(s => (s || '').split('|')).map(s => s.trim())
    .filter((s, i, all) => s && s !== name && all.indexOf(s) === i).join('|');
  const row = [name, code(p.ADM0_A3), +p.LATITUDE.toFixed(3), +p.LONGITUDE.toFixed(3), Math.max(1, Math.round(p.POP_MAX / 1000))];
  if (alt) row.push(alt);
  return row;
}).concat(MORE).sort((a, b) => b[4] - a[4]);
for (const m of MORE) if (!known.has(m[1])) throw new Error('No such country: ' + m[1]);
const extra = {};
for (const f of places) if (!known.has(code(f.properties.ADM0_A3))) extra[f.properties.ADM0_A3] = f.properties.ADM0NAME;
writeFileSync('data/cities.json', JSON.stringify({extra, cities}));
console.log(map.countries.length, 'countries', cities.length, 'cities', extra);
