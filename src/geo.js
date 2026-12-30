// The map and the list of cities, both shipped inside the page.
export const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

export function km(a, b) {
  const r = Math.PI / 180, dLat = (b[0] - a[0]) * r, dLon = (b[1] - a[1]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function makeWorld(map, places) {
  const [sx, sy] = map.scale, [tx, ty] = map.translate;
  const arcs = map.arcs.map(flat => {
    const pts = []; let x = 0, y = 0;
    for (let i = 0; i < flat.length; i += 2) { x += flat[i]; y += flat[i + 1]; pts.push([x * sx + tx, y * sy + ty]); }
    return pts;
  });
  const ring = ids => {
    const pts = [];
    for (const id of ids) {
      const arc = id < 0 ? arcs[~id].slice().reverse() : arcs[id];
      pts.push(...(pts.length ? arc.slice(1) : arc));
    }
    return pts;
  };
  const countries = map.countries.map(c => {
    const polygons = c.p.map(rings => rings.map(ring));
    const box = [180, 90, -180, -90];
    for (const p of polygons) for (const [x, y] of p[0]) {
      box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
    }
    return {code: c.a, name: c.n, polygons, box};
  });
  const names = {...places.extra};
  for (const c of countries) names[c.code] = c.name;
  const cities = places.cities.map(([name, code, lat, lon, people, alt]) =>
    ({name, code, country: names[code], lat, lon, people, keys: [name, ...(alt ? alt.split('|') : [])].map(plain)}));

  function countryAt(lat, lon) {
    for (const c of countries) {
      if (lon < c.box[0] || lon > c.box[2] || lat < c.box[1] || lat > c.box[3]) continue;
      for (const p of c.polygons) if (inside(p[0], lon, lat) && !p.slice(1).some(h => inside(h, lon, lat))) return c.code;
    }
    return null;
  }

  // The city somebody would name if asked where they were: a big one a little further away beats a village next door.
  const seen = new Map();
  function cityAt([lat, lon]) {
    const key = lat.toFixed(2) + ',' + lon.toFixed(2);
    if (seen.has(key)) return seen.get(key);
    const code = countryAt(lat, lon);
    let near = null, nearD = Infinity, best = null, bestScore = Infinity;
    for (const c of cities) {
      if (code && c.code !== code) continue;
      const d = km([lat, lon], [c.lat, c.lon]);
      if (d < nearD) { near = c; nearD = d; }
      const score = d - 12 * Math.log10(c.people / 10);
      if (d < 80 && score < bestScore) { best = c; bestScore = score; }
    }
    const found = best || near || (code ? cityAtSea(lat, lon) : null);
    seen.set(key, found);
    return found;
  }
  function cityAtSea(lat, lon) {
    return cities.reduce((a, b) => km([lat, lon], [a.lat, a.lon]) < km([lat, lon], [b.lat, b.lon]) ? a : b);
  }

  // cities is sorted by size, so the biggest match comes first
  function search(text, max = 6) {
    const q = plain(text);
    if (!q) return [];
    const exact = [], starts = [];
    for (const c of cities) {
      if (c.keys.includes(q)) exact.push(c);
      else if (starts.length < max && c.keys.some(k => k.startsWith(q))) starts.push(c);
    }
    return [...exact, ...starts].slice(0, max);
  }
  return {countries, cities, countryAt, cityAt, search};
}

function inside(ring, x, y) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < (xj - xi) * (y - yi) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
