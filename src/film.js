// Draws the film. Everything is laid out on a small 270 by 480 picture and shown four times as big (1080 by 1920).
// The pixel look really is painted at that small size; the map and night looks use the same places with fine lines.
import {canWrite, width, write} from './font.js';
import {count, monthOf} from './trips.js';

export const W = 270, H = 480, ZOOM = 4, FPS = 30;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const LOOKS = {
  pixel: {sea: '#0d5c94', sea2: '#0a4f84', shade: '#08365f', land: '#e8b878', edge: '#b9834b', border: '#cf9a5e', lit: '#ffd35c', ink: '#0d1b36',
    text: '#ffffff', soft: '#ffd9a0', accent: '#2be0c8', old: '#ffffff', now: '#ff4f8b', home: '#2be0c8'},
  map: {sea: '#a5d0e8', land: '#f4f0e6', border: '#cbc3b1', lit: '#b9dea9', ink: '#ffffff', body: '#1f2d3d',
    text: '#1f2d3d', soft: '#4d6076', accent: '#cf3a2b', old: '#cf3a2b', now: '#1f2d3d', home: '#1f2d3d'},
  night: {sea: '#0b1222', land: '#1d2942', border: '#0b1222', lit: '#33476f', ink: '#0b1222', body: '#ffffff',
    text: '#ffffff', soft: '#9fb0d0', accent: '#ffb44a', old: '#ffb44a', now: '#ffffff', home: '#ffffff'},
};
const FOCUS = {x: 135, y: 208, w: 190, h: 190}; // where the route has to fit, between the title and the numbers
const INTRO = 1.2, END = 3.2;

const mx = lon => (lon + 180) / 360;
const my = lat => { const s = Math.sin(Math.max(-84, Math.min(84, lat)) * Math.PI / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
const ease = t => t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;
const mix = (a, b, t) => a + (b - a) * t;
const clamp = (t, a = 0, b = 1) => Math.max(a, Math.min(b, t));

export function makeShapes(world) {
  return world.countries.map(c => {
    const path = new Path2D();
    for (const poly of c.polygons) for (const ring of poly) {
      ring.forEach(([lon, lat], i) => i ? path.lineTo(mx(lon) * 4096, my(lat) * 4096) : path.moveTo(mx(lon) * 4096, my(lat) * 4096));
      path.closePath();
    }
    return {code: c.code, path, x0: mx(c.box[0]), x1: mx(c.box[2]), y0: my(c.box[3]), y1: my(c.box[1])};
  });
}

// The plan: where every leg runs, how long it takes and where the camera looks.
export function plan(stops, seconds) {
  const pts = [], legs = [], pairs = new Map();
  let x = 0;
  stops.forEach((s, i) => {
    let d = mx(s.lon) - (i ? x : 0);
    if (i) { d -= Math.round(d); x += d; } else x = mx(s.lon); // the short way round, also across the Pacific
    pts.push([x, my(s.lat)]);
  });
  for (let i = 1; i < stops.length; i++) {
    const a = pts[i - 1], b = pts[i], key = [stops[i - 1], stops[i]].map(s => s.lat + ',' + s.lon).sort().join('|');
    const n = pairs.get(key) || 0; pairs.set(key, n + 1);
    const dx = b[0] - a[0], dy = b[1] - a[1], fly = stops[i].mode === 'fly' || !stops[i].mode;
    // Going out bends one way, coming back the other, and every repeat a little wider, so a route flown often grows into a bundle.
    const bend = fly ? 0.1 + 0.035 * Math.min(n >> 1, 7) : 0.02;
    const c = [(a[0] + b[0]) / 2 + dy * bend * 2, (a[1] + b[1]) / 2 - dx * bend * 2];
    const at = t => [(1 - t) ** 2 * a[0] + 2 * t * (1 - t) * c[0] + t * t * b[0], (1 - t) ** 2 * a[1] + 2 * t * (1 - t) * c[1] + t * t * b[1]];
    const line = Array.from({length: 49}, (_, k) => at(k / 48));
    legs.push({a, b, at, line, view: fit(line), fly, mode: stops[i].mode || 'fly', weight: n ? 0.6 : 1 + Math.min(0.5, Math.hypot(dx, dy) * 3), repeat: n});
  }
  const total = legs.reduce((s, l) => s + l.weight, 0);
  let t = INTRO;
  for (const l of legs) { l.t0 = t; t += (seconds - INTRO - END) * l.weight / total; l.t1 = t; }
  const whole = fit(legs.flatMap(l => l.line), 0.02);
  const home = {...legs[0].view, w: Math.min(1, legs[0].view.w * 2.2)};
  const keys = [{t: 0, v: home}, ...legs.map(l => ({t: (l.t0 + l.t1) / 2, v: l.view})), {t: seconds - END + 0.2, v: legs.at(-1).view}, {t: seconds - END + 1.3, v: whole}];
  const running = stops.map((_, i) => count(stops.slice(0, i + 1)));
  return {stops, pts, legs, keys, seconds, running, end: running.at(-1), endAt: seconds - END};
}

function fit(line, least = 0.022) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of line) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return {x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: Math.max(least, Math.max((x1 - x0) / FOCUS.w, (y1 - y0) / FOCUS.h) * FOCUS.w)};
}

export function makeFilm(shapes) {
  const small = new OffscreenCanvas(W, H), sg = small.getContext('2d', {willReadFrequently: true});
  const top = new OffscreenCanvas(W, H), tg = top.getContext('2d', {willReadFrequently: true});
  const snap = new Map();

  function drawMap(g, L, cam, scale, lit, pixel) {
    g.fillStyle = L.sea; g.fillRect(0, 0, W * scale, H * scale);
    const k = cam.k * scale / 4096;
    for (const off of [-2, -1, 0, 1, 2]) {
      const ox = (off - cam.x) * cam.k + FOCUS.x, oy = -cam.y * cam.k + FOCUS.y;
      if (ox > W || ox + cam.k < 0) continue;
      g.setTransform(k, 0, 0, k, ox * scale, oy * scale);
      g.lineWidth = (pixel ? 1 : 0.6) * scale / k; g.lineJoin = 'round';
      for (const c of shapes) {
        if (ox + c.x1 * cam.k < 0 || ox + c.x0 * cam.k > W || oy + c.y1 * cam.k < 0 || oy + c.y0 * cam.k > H) continue;
        g.fillStyle = lit.has(c.code) ? L.lit : L.land; g.fill(c.path, 'evenodd');
        g.strokeStyle = L.border; g.stroke(c.path);
      }
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
  }

  // Every point gets one of the look's own colours, then a dark rim under the coast and a few waves.
  function sharpen(g, L, cam) {
    const pal = [L.sea, L.land, L.lit, L.border].map(rgb), img = g.getImageData(0, 0, W, H), d = img.data, kind = new Uint8Array(W * H);
    const key = L.sea;
    if (!snap.has(key)) snap.set(key, new Uint8Array(32768).fill(255));
    const lut = snap.get(key);
    for (let i = 0, j = 0; j < kind.length; i += 4, j++) {
      const q = (d[i] >> 3) << 10 | (d[i + 1] >> 3) << 5 | d[i + 2] >> 3;
      if (lut[q] === 255) {
        let best = 0, bd = Infinity;
        pal.forEach((p, n) => { const e = (p[0] - d[i]) ** 2 + (p[1] - d[i + 1]) ** 2 + (p[2] - d[i + 2]) ** 2; if (e < bd) { bd = e; best = n; } });
        lut[q] = best;
      }
      kind[j] = lut[q];
    }
    const edge = rgb(L.edge), shade = rgb(L.shade), sea2 = rgb(L.sea2), wx = Math.round(cam.x * cam.k), wy = Math.round(cam.y * cam.k);
    for (let y = 0, j = 0; y < H; y++) for (let x = 0; x < W; x++, j++) {
      let c = pal[kind[j]];
      if (!kind[j]) {
        if (y && kind[j - W]) c = edge;
        else if (y > 2 && (kind[j - 2 * W] || kind[j - 3 * W])) c = shade;
        else { const u = x + wx, v = y + wy; if (((v % 14) + 14) % 14 === 0 && (((u + (v / 14 | 0) * 17) % 40) + 40) % 40 < 7) c = sea2; }
      }
      const i = j * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }

  return function draw(out, P, t, look, title) {
    const pixel = look === 'pixel', L = LOOKS[look], scale = pixel ? 1 : ZOOM, g = pixel ? sg : out;
    t = clamp(t, 0, P.seconds - 1e-6);
    // where we are
    let n = P.legs.findIndex(l => t < l.t1);
    const done = n < 0, leg = done ? P.legs.at(-1) : P.legs[n];
    if (done) n = P.legs.length - 1;
    const move = clamp((t - leg.t0) / (leg.t1 - leg.t0) / 0.78), go = ease(move), landed = t >= leg.t0 && move >= 1;
    const here = landed ? n + 1 : n, ending = t >= P.endAt;
    const cam = camera(P, t); if (pixel) { cam.x = Math.round(cam.x * cam.k) / cam.k; cam.y = Math.round(cam.y * cam.k) / cam.k; }
    const lit = new Set(P.stops.slice(0, here + 1).map(s => s.code));

    drawMap(g, L, cam, scale, lit, pixel);
    if (pixel) sharpen(g, L, cam);
    const to = ([x, y]) => [(x - cam.x) * cam.k + FOCUS.x, (y - cam.y) * cam.k + FOCUS.y];
    const pen = makePen(g, tg, top, scale, pixel, L);

    // routes: the ones behind us thin, the one we're on bright
    const upTo = t < leg.t0 ? 0 : here;
    P.legs.slice(0, upTo).forEach((l, i) => pen.line(l.line.map(to), L.old, !ending && upTo - i > 2 ? 0.45 : 0.85, l.fly));
    const at = leg.at(go);
    if (t >= leg.t0 && !landed) {
      const k = Math.floor(go * 48);
      pen.line([...leg.line.slice(0, k + 1), at].map(to), L.now, 1, leg.fly, true);
    }
    // cities
    const cities = new Map();
    P.stops.slice(0, here + 1).forEach((s, i) => { const key = s.lat + ',' + s.lon; cities.set(key, {s, p: P.pts[i], times: (cities.get(key)?.times || 0) + 1, last: i}); });
    const taken = [];
    const list = [...cities.values()].sort((a, b) => b.last - a.last);
    if (ending) list.sort((a, b) => b.times - a.times);
    for (const c of [...list].reverse()) pen.dot(to(c.p), c.s.lat === P.stops[0].lat && c.s.lon === P.stops[0].lon ? L.home : L.now);
    for (const c of list) {
      const [x, y] = to(c.p), w = pen.width(c.s.name, 1), box = [x - w / 2 - 2, y + 5, x + w / 2 + 2, y + 16];
      if (box[0] < 3 || box[2] > W - 3 || y < 92 || box[3] > 322 || taken.some(b => b[0] < box[2] && b[2] > box[0] && b[1] < box[3] && b[3] > box[1])) continue;
      taken.push(box);
      pen.text(c.s.name, x, y + 7, 1, L.text);
    }
    if (t >= leg.t0 && !landed) {
      const p = to(at), q = to(leg.at(Math.min(1, go + 0.02))), r = to(leg.at(Math.max(0, go - 0.02)));
      pen.vehicle(leg.mode, p, Math.atan2(q[1] - r[1], q[0] - r[0]));
    }

    // words and numbers
    pen.text(title || ' ', W / 2, 50, fitSize(pen, title || ' ', 3, 236), L.text);
    const stop = P.stops[here], m = monthOf(stop);
    if (m != null && !ending) pen.text(MONTHS[m], W / 2, 80, 2, L.soft);
    const now = P.running[here];
    if (ending && now.top) {
      pen.text('Most visited', W / 2, 326, 1, L.text);
      const s = now.top.stop.name + (now.top.times > 1 ? ' ×' + now.top.times : '');
      pen.text(s, W / 2, 339, fitSize(pen, s, 3, 236), L.accent);
    } else {
      pen.text(stop.country, W / 2, 326, 1, L.text);
      pen.text(stop.name, W / 2, 339, fitSize(pen, stop.name, 3, 236), L.text);
    }
    [[now.flights, now.flights === 1 ? 'flight' : 'flights'], [now.countries, now.countries === 1 ? 'country' : 'countries'], [now.km.toLocaleString('en'), 'km']].forEach(([v, word], i) => {
      const x = 50 + i * 85;
      pen.text(String(v), x, 371, 2, L.accent); pen.text(word, x, 389, 1, L.text);
    });

    if (pixel) { out.imageSmoothingEnabled = false; out.drawImage(small, 0, 0, W * ZOOM, H * ZOOM); }
  };
}

const fitSize = (pen, s, k, room) => { while (k > 1 && pen.width(s, k) > room) k--; return k; };

function camera(P, t) {
  const K = P.keys;
  let i = K.findIndex(k => k.t > t);
  if (i < 0) i = K.length;
  const a = K[Math.max(0, i - 1)], b = K[Math.min(K.length - 1, i)];
  const u = b.t > a.t ? clamp((t - a.t) / (b.t - a.t)) : 0, e = u * u * (3 - 2 * u);
  const w = mix(a.v.w, b.v.w, e); // mixing two frames in a straight line keeps the city they share inside
  return {x: mix(a.v.x, b.v.x, e), y: mix(a.v.y, b.v.y, e), k: FOCUS.w / w};
}

const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

const PLANE = { // seen from above, pointing right and pointing up-right
  e: ['.............', '....##.......', '....###......', '.....##......', '##...###.....', '############.', '.############', '############.', '##...###.....', '.....##......', '....###......', '....##.......', '.............'],
  ne: ['.............', '.........##..', '........####.', '######.#####.', '###########..', '..########...', '....#####....', '...#######...', '..########...', '######.###...', '.####..###...', '..##....##...', '...#....##...'],
};
const CARS = {
  road: ['..#####...', '.#..#..#..', '.#..#..##.', '##########', '##########', '.##....##.'],
  train: ['.########.', '.#..#..##.', '.#..#..###', '##########', '##########', '.#.#..#.#.'],
  boat: ['....#.....', '....##....', '....###...', '....#.....', '##########', '.########.', '..######..'],
};

function makePen(g, tg, top, scale, pixel, L) {
  const px = (x, y, c) => { g.fillStyle = c; g.fillRect(x, y, 1, 1); };
  const stamp = (rows, x, y) => {
    x = Math.round(x - rows[0].length / 2); y = Math.round(y - rows.length / 2);
    const each = f => rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] === '#') f(x + i, y + j); });
    each((a, b) => { g.fillStyle = L.ink; g.fillRect(a - 1, b - 1, 3, 3); });
    each((a, b) => px(a, b, '#ffffff'));
  };
  const font = k => `700 ${k * (k > 1 ? 9.5 : 10)}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  const measure = (s, k) => { tg.font = font(k); return tg.measureText(s).width; };
  return {
    line(pts, color, alpha, fly, bright) {
      if (!pixel) {
        g.save(); g.scale(scale, scale); g.globalAlpha = alpha * (bright ? 1 : 0.7); g.strokeStyle = color; g.lineWidth = bright ? 1.8 : 1.1; g.lineCap = g.lineJoin = 'round';
        if (!fly) g.setLineDash([2, 3]);
        g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke(); g.restore();
        return;
      }
      // one square at a time, so the line has steps and no blur
      let step = 0;
      const cells = [];
      for (let i = 1; i < pts.length; i++) {
        const [ax, ay] = pts[i - 1], [bx, by] = pts[i], n = Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay))));
        for (let k = 0; k < n; k++) {
          const x = Math.round(ax + (bx - ax) * k / n), y = Math.round(ay + (by - ay) * k / n), last = cells.at(-1);
          if (!last || last[0] !== x || last[1] !== y) cells.push([x, y, step++]);
        }
      }
      const on = c => fly || c[2] % 4 < 2;
      g.globalAlpha = bright ? 1 : alpha;
      for (const c of cells) if (on(c)) { if (bright) { g.fillStyle = L.ink; g.fillRect(c[0] - 1, c[1] - 1, 4, 4); } }
      g.fillStyle = color;
      for (const c of cells) if (on(c)) g.fillRect(c[0], c[1], bright ? 2 : 1, bright ? 2 : 1);
      g.globalAlpha = 1;
    },
    dot([x, y], color) {
      if (pixel) {
        x = Math.round(x); y = Math.round(y);
        g.fillStyle = L.ink; g.fillRect(x - 3, y - 2, 7, 5); g.fillRect(x - 2, y - 3, 5, 7);
        g.fillStyle = color; g.fillRect(x - 2, y - 1, 5, 3); g.fillRect(x - 1, y - 2, 3, 5);
        px(x - 1, y - 1, '#ffffff');
      } else {
        g.save(); g.scale(scale, scale); g.fillStyle = L.ink; g.beginPath(); g.arc(x, y, 3.6, 0, 7); g.fill();
        g.fillStyle = color === L.home ? L.home : L.accent; g.beginPath(); g.arc(x, y, 2.4, 0, 7); g.fill(); g.restore();
      }
    },
    width: (s, k) => pixel && canWrite(s) ? width(s, k) : measure(s, k),
    text(s, x, y, k, color) {
      if (pixel && canWrite(s)) {
        x = Math.round(x - width(s, k) / 2); y = Math.round(y);
        for (const [i, j] of k > 1 ? [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1], [0, 2], [1, 2], [-1, 2]] : [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]]) write(g, s, x + i, y + j, k, L.ink);
        write(g, s, x, y, k, color);
        return;
      }
      const G = pixel ? tg : g;
      G.save();
      if (pixel) G.clearRect(0, 0, W, H); else G.scale(scale, scale);
      G.font = font(k); G.textAlign = 'center'; G.textBaseline = 'top';
      G.lineJoin = 'round'; G.lineWidth = pixel ? 2 : 2.2; G.strokeStyle = L.ink; G.strokeText(s, x, y - k); G.fillStyle = color; G.fillText(s, x, y - k);
      G.restore();
      if (pixel) { // other alphabets: the device's letters, cut to hard squares
        const img = G.getImageData(0, 0, W, H), d = img.data;
        for (let i = 3; i < d.length; i += 4) d[i] = d[i] > 127 ? 255 : 0;
        G.putImageData(img, 0, 0); g.drawImage(top, 0, 0);
      }
    },
    vehicle(mode, [x, y], angle) {
      if (pixel) {
        if (mode !== 'fly') return stamp(Math.cos(angle) < 0 ? CARS[mode].map(flip) : CARS[mode], x, y - 5);
        const turn = ((Math.round(-angle / (Math.PI / 4)) % 8) + 8) % 8; // 0 right, 1 up-right, 2 up ...
        let rows = turn % 2 ? PLANE.ne : PLANE.e;
        for (let i = 0; i < turn >> 1; i++) rows = left(rows);
        return stamp(rows, x, y);
      }
      g.save(); g.scale(scale, scale); g.translate(x, y); g.fillStyle = L.body; g.strokeStyle = L.ink; g.lineWidth = 1.6; g.lineJoin = 'round';
      g.beginPath();
      if (mode === 'fly') {
        g.rotate(angle);
        [[9, 0], [7, -1.3], [3, -1.4], [-2, -8], [-4, -8], [-1.6, -1.4], [-5.5, -1.1], [-7.5, -3.6], [-9, -3.6], [-7.8, 0], [-9, 3.6], [-7.5, 3.6], [-5.5, 1.1], [-1.6, 1.4], [-4, 8], [-2, 8], [3, 1.4], [7, 1.3]].forEach(([a, b], i) => i ? g.lineTo(a, b) : g.moveTo(a, b));
        g.closePath();
      } else g.arc(0, 0, 3.4, 0, 7);
      g.stroke(); g.fill(); g.restore();
    },
  };
}
const flip = r => [...r].reverse().join('');
const left = rows => Array.from({length: rows[0].length}, (_, i) => rows.map(r => r[rows[0].length - 1 - i]).join(''));
