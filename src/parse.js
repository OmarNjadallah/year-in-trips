// Reads a Google Maps Timeline export. Three layouts exist:
//   Android  Timeline.json           {semanticSegments: [...]}   places as "31.95°, 35.93°"
//   iPhone   location-history.json   [...]                       places as "geo:31.95,35.93", numbers as text
//   Takeout  2023_MARCH.json         {timelineObjects: [...]}    places as whole numbers (E7)
// Only visits and movements are read. Wi-Fi scans, place ids and frequent places are never looked at.

export class NotATimeline extends Error {}

export function place(x) {
  if (!x) return null;
  if (typeof x === 'object') {
    const lat = x.latitudeE7 ?? x.latE7, lon = x.longitudeE7 ?? x.lngE7;
    if (lat != null) return valid(lat / 1e7, lon / 1e7);
    return place(x.latLng || x.LatLng || x.placeLocation);
  }
  const m = String(x).match(/-?\d+(?:\.\d+)?/g);
  return m && m.length >= 2 ? valid(+m[0], +m[1]) : null;
}
function valid(lat, lon) {
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0) ? [lat, lon] : null;
}

// {t: milliseconds, off: minutes ahead of UTC, or null when the file doesn't say}
export function time(s, minutes) {
  if (s == null) return null;
  const t = /^\d{12,}$/.test(s) ? +s : Date.parse(s);
  if (!(t > Date.UTC(2000, 0, 1) && t < Date.UTC(2100, 0, 1))) return null; // 1970 and 9999 turn up in real files
  const m = String(s).match(/([+-])(\d\d):?(\d\d)$/);
  return {t, off: minutes != null ? +minutes : m ? (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3]) : null};
}

export function mode(type) {
  const s = String(type || '').toUpperCase().replace(/[\s-]+/g, '_');
  if (s === 'FLYING') return 'fly';
  if (/TRAIN|RAIL/.test(s)) return 'train';
  if (/FERRY|BOAT|SAIL/.test(s)) return 'boat';
  return 'road';
}

export function parse(json) {
  const out = {visits: [], moves: []};
  const old = json && Array.isArray(json.timelineObjects);
  const list = Array.isArray(json) ? json : json && (json.semanticSegments || json.timelineObjects);
  if (!Array.isArray(list)) {
    if (json && Array.isArray(json.locations)) throw new NotATimeline('This is Records.json, the raw log. It has no trips in it. Export Timeline from the phone instead.');
    throw new NotATimeline('This doesn’t look like a Timeline file. It is usually called Timeline.json or location-history.json.');
  }
  for (const item of list) {
    try { (old ? takeout : phone)(item, out); } catch { /* one damaged entry must not cost the whole file */ }
  }
  if (!out.visits.length && !out.moves.length) throw new NotATimeline('This file has no visits or trips in it.');
  out.visits.sort((a, b) => a.s - b.s);
  out.moves.sort((a, b) => a.s - b.s);
  return out;
}

function phone(x, out) {
  const a = time(x.startTime, x.startTimeTimezoneUtcOffsetMinutes), b = time(x.endTime, x.endTimeTimezoneUtcOffsetMinutes);
  if (!a || !b || b.t < a.t) return;
  if (x.visit) {
    if (+x.visit.hierarchyLevel > 0) return; // a shop inside a mall, already covered by the mall
    const p = place(x.visit.topCandidate?.placeLocation);
    if (p) out.visits.push({s: a.t, e: b.t, off: a.off, offEnd: b.off, p});
  } else if (x.activity) {
    const from = place(x.activity.start), to = place(x.activity.end);
    if (from && to) out.moves.push({s: a.t, e: b.t, off: a.off, offEnd: b.off, from, to, mode: mode(x.activity.topCandidate?.type)});
  }
}

function takeout(x, out) {
  const y = x.placeVisit || x.activitySegment, d = y?.duration;
  if (!d) return;
  const a = time(d.startTimestamp ?? d.startTimestampMs), b = time(d.endTimestamp ?? d.endTimestampMs);
  if (!a || !b || b.t < a.t) return;
  if (x.placeVisit) {
    const p = place(y.location) || place(y.otherCandidateLocations?.[0]);
    if (p) out.visits.push({s: a.t, e: b.t, off: null, offEnd: null, p});
  } else {
    const from = place(y.startLocation), to = place(y.endLocation);
    if (from && to) out.moves.push({s: a.t, e: b.t, off: null, offEnd: null, from, to, mode: mode(y.activityType)});
  }
}
