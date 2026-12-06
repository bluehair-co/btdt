// BT•DT parser: turns Google Timeline exports into a flat list of trips
// {start, end, day, mode, km, est} with their GPS tracks, plus the places stayed.
// Runs inside a Web Worker (or on the main thread as a fallback).
// Supported: on-device Timeline.json (Android), iPhone Timeline export,
// Takeout Semantic Location History monthly files, Takeout Records.json, Dawarich exports,
// Strava exports, and GPX, KML/KMZ, GeoJSON, TCX and FIT files from any app or device.

var MODE_ALIASES = {
  WALKING: ['WALKING', 'ON_FOOT', 'WALK', 'HIKING'],
  RUNNING: ['RUNNING'],
  CYCLING: ['CYCLING', 'ON_BICYCLE', 'BIKING'],
  CAR: ['IN_PASSENGER_VEHICLE', 'DRIVING', 'IN_CAR', 'CAR'],
  TAXI: ['IN_TAXI', 'TAXI'],
  // Generic "in a vehicle" without the kind; Google Maps shows these as "Moving".
  VEHICLE: ['IN_VEHICLE', 'MOTOR_VEHICLE', 'IN_ROAD_VEHICLE'],
  MOTORCYCLE: ['MOTORCYCLING', 'ON_MOTORCYCLE'],
  BUS: ['IN_BUS', 'BUS'],
  TRAIN: ['IN_TRAIN', 'IN_RAIL_VEHICLE', 'TRAIN'],
  TRAM: ['IN_TRAM', 'TRAM'],
  SUBWAY: ['IN_SUBWAY', 'SUBWAY'],
  FERRY: ['IN_FERRY', 'FERRY'],
  BOAT: ['SAILING', 'KAYAKING', 'ROWING', 'IN_BOAT', 'MOTOR_BOAT', 'BOATING'],
  FLYING: ['FLYING', 'IN_PLANE', 'IN_AIRPLANE'],
  SKIING: ['SKIING', 'SNOWBOARDING', 'SLEDDING'],
  OTHER: ['HORSEBACK_RIDING', 'SWIMMING', 'SKATING', 'SKATEBOARDING', 'INLINE_SKATING', 'WHEELCHAIR'],
  CABLE: ['IN_CABLECAR', 'IN_CABLE_CAR', 'IN_GONDOLA_LIFT', 'IN_FUNICULAR'],
  UNKNOWN: ['UNKNOWN_ACTIVITY_TYPE', 'UNKNOWN', 'TILTING', 'EXITING_VEHICLE', 'STILL', 'STATIONARY', '']
};
var ALIAS = {};
Object.keys(MODE_ALIASES).forEach(function (k) {
  MODE_ALIASES[k].forEach(function (a) { ALIAS[a] = k; });
});
function normMode(raw) {
  var s = String(raw == null ? '' : raw).trim().toUpperCase().replace(/[\s-]+/g, '_');
  return ALIAS[s] || ALIAS['IN_' + s] || 'UNKNOWN';
}

// "52.37°, 4.89°" | "geo:52.37,4.89" | {latLng: "..."} | {latitudeE7, longitudeE7}
var LL_RE = /(-?\d+(?:\.\d+)?)[^\d-]+?(-?\d+(?:\.\d+)?)/;
function parseLL(v) {
  if (v == null) return null;
  if (typeof v === 'object') {
    if (v.latitudeE7 != null) return e7(v.latitudeE7, v.longitudeE7);
    if (v.latE7 != null) return e7(v.latE7, v.lngE7);
    v = v.latLng || v.LatLng || v.point || v.location;
    if (v == null || typeof v === 'object') return null;
  }
  var m = LL_RE.exec(String(v));
  if (!m) return null;
  var a = parseFloat(m[1]), b = parseFloat(m[2]);
  if (!(a >= -90 && a <= 90 && b >= -180 && b <= 180) || (a === 0 && b === 0)) return null;
  return [a, b];
}
function e7(a, b) {
  if (a == null || b == null) return null;
  if (a > 900000000) a -= 4294967296;
  if (b > 1800000000) b -= 4294967296;
  return [a / 1e7, b / 1e7];
}
function km(a, b) {
  if (!a || !b) return 0;
  return kmLL(a[0], a[1], b[0], b[1]);
}
// km between two points given as numbers, without making arrays for them.
function kmLL(la1, lo1, la2, lo2) {
  var R = 6371.0088, r = Math.PI / 180;
  var dLa = (la2 - la1) * r, dLo = (lo2 - lo1) * r;
  var h = Math.sin(dLa / 2) * Math.sin(dLa / 2) + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(dLo / 2) * Math.sin(dLo / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Returns {ms, off} where off is the UTC offset in minutes written in the
// timestamp (so dates follow local time where you were), or null.
var OFF_RE = /([+-])(\d{2}):?(\d{2})$/;
function parseTime(s) {
  if (s == null || s === '') return null;
  if (typeof s === 'number') return { ms: s, off: null };
  s = String(s);
  if (/^\d+$/.test(s)) return { ms: Number(s), off: null };
  var ms = Date.parse(s);
  if (!isFinite(ms)) return null;
  var m = /T.*/.test(s) ? OFF_RE.exec(s) : null;
  var off = m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : null;
  return { ms: ms, off: off };
}
function dayOf(t) {
  if (!t) return null;
  if (t.off != null) return Math.floor((t.ms + t.off * 60000) / 864e5);
  var d = new Date(t.ms);
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
}

// Trip collector. est: 0 = distance from Timeline, 1 = from the GPS path,
// 2 = straight line between start and end (an underestimate on the ground).
// Each trip's GPS track is kept as lat/lng pairs in one flat list (pathPts),
// with pathOff[i]..pathOff[i+1] marking trip i's slice, and pathT holding each
// point's time in seconds after the trip started.
// Places stayed (visits) are kept alongside: start, end, position, kind (1 home, 2 work),
// name (Takeout only) and Google's place ID (the same ID every time you're at that place).
function Collector() {
  this.start = []; this.end = []; this.day = []; this.mode = []; this.km = []; this.est = []; this.off = []; this.orig = []; this.from = []; this.to = [];
  this.pathPts = []; this.pathT = []; this.pathOff = [0];
  this.vs = []; this.ve = []; this.vday = []; this.voff = []; this.vll = []; this.vtype = []; this.vname = []; this.vpid = []; this.vgoog = [];
}
// Trips Timeline couldn't classify get a mode guessed from their average speed,
// marked with the GUESSED bit in est.
var GUESSED = 4, GUESS_BIKE_KMH = 20;
function guessMode(dist, hours) {
  if (!(hours > 0)) return null;
  var v = dist / hours;
  if (v < 7) return 'WALKING';
  // 20, not 25: a drive through town averages 15 to 25 km/h, and a ride over 20 mostly has your own
  // rides between the same places to settle it (see TripIndex).
  if (v < GUESS_BIKE_KMH) return 'CYCLING';
  // Up to 300 km/h a car is likelier than a plane, though no car goes that fast: such a trip is a GPS
  // jump, which cleanJumps looks at (it would leave a flight alone).
  if (v < 300) return 'CAR';
  return 'FLYING';
}
// Fastest believable average speed per mode (km/h). Timeline sometimes stores an
// absurd distance on a typed trip (e.g. 5,843 km for a car hop across Amsterdam).
var MAX_KMH = { WALKING: 15, RUNNING: 25, CYCLING: 50, CAR: 160, TAXI: 160, VEHICLE: 160, MOTORCYCLE: 160, BUS: 150, TRAIN: 350,
  TRAM: 100, SUBWAY: 120, FERRY: 80, BOAT: 80, CABLE: 60, SKIING: 120, OTHER: 60, FLYING: 1100 };
var FIXED = 8, NO_OFF = 32767;
Collector.prototype.add = function (mode, st, et, dist, est, a, b, pts, ptsT) {
  if (!st || !(dist > 0) || dist > 25000) return;
  var given = dist;
  var cap = MAX_KMH[mode], hours = et ? (et.ms - st.ms) / 36e5 : 0;
  // A distance measured along a full GPS recording (Strava) is kept as it is.
  if (cap && hours > 0 && dist / hours > cap && !this.gps) {
    // Too fast for this mode: trust the GPS track if there is one, else the straight line, never more than Timeline said.
    var ln = km(a, b), trail = pts && pts.length ? pathKm([a].concat(pts, [b]).filter(Boolean)) : 0;
    var alt = trail > ln && trail / hours <= cap ? trail : ln, altEst = alt === trail && trail > ln ? 1 : 2;
    // A flight whose distance matches its ends just has a broken duration: keep it.
    if (mode === 'FLYING' && dist <= 1.2 * ln + 50) alt = dist;
    if (dist - alt > 1 && alt < dist * 0.8) { dist = alt; est = altEst | FIXED; }
    // Still far too fast over 250+ km: that was a flight Timeline typed as ground transport.
    // (Not trains: a 300+ km/h train is a fast train with a squeezed duration.)
    if (mode !== 'FLYING' && mode !== 'TRAIN' && ln >= 250 && dist / hours >= 500) { mode = 'FLYING'; est |= GUESSED; }
    if (!(dist > 0)) return;
  }
  if (mode === 'UNKNOWN' && et) {
    // Untyped trips often carry a broken distance (e.g. 148 km for a 16 km hop).
    // When it's far longer than the straight line between the ends, use the straight line.
    // A ride or walk that comes back to where it started has a short straight line, so the trail between
    // the ends counts too when there is one.
    var line = km(a, b), path = pts && pts.length ? pathKm([a].concat(pts, [b]).filter(Boolean)) : 0, far = Math.max(line, path);
    if (far > 0 && dist > 3 * far + 5 && !this.gps) { dist = far; est = path > line ? 1 : 2; }
    var g = guessMode(dist, (et.ms - st.ms) / 36e5);
    // Too fast for the ground but under 250 km apart is a GPS jump, not a flight: leave it out.
    if (g === 'FLYING' && !(line >= 250)) g = null;
    if (g) { mode = g; est |= GUESSED; }
  }
  var d = dayOf(st);
  if (d == null || !isFinite(d)) return;
  this.start.push(st.ms); this.end.push(et ? et.ms : st.ms); this.day.push(d);
  this.mode.push(mode); this.km.push(dist); this.est.push(est);
  // UTC offset in minutes (NO_OFF when the file doesn't say) and Timeline's own distance when we replaced it.
  this.off.push(st.off != null ? st.off : NO_OFF); this.orig.push(dist !== given ? given : 0);
  this.from.push(a ? a[0] : NaN, a ? a[1] : NaN); this.to.push(b ? b[0] : NaN, b ? b[1] : NaN);
  // No GPS in the air, so flights keep only their two ends.
  if (mode !== 'FLYING') {
    var dur = et ? Math.max(0, (et.ms - st.ms) / 1000) : 0, trail = [], times = [], i;
    if (a) { trail.push(a); times.push(0); }
    for (i = 0; pts && i < pts.length; i++) {
      if (!pts[i]) continue;
      trail.push(pts[i]);
      var tt = ptsT && ptsT[i] != null ? (ptsT[i] - st.ms) / 1000 : NaN;
      times.push(tt >= 0 && tt <= dur ? tt : NaN);
    }
    if (b) { trail.push(b); times.push(dur); }
    fillTimes(trail, times, dur);
    var last = null;
    for (i = 0; i < trail.length; i++) {
      // Skip points within ~20 m of the previous one; they add size but nothing visible.
      if (last && Math.abs(trail[i][0] - last[0]) < 0.0002 && Math.abs(trail[i][1] - last[1]) < 0.0003) {
        // The trip still ends when it ends, even if its last point repeats the one before.
        if (i === trail.length - 1) this.pathT[this.pathT.length - 1] = times[i];
        continue;
      }
      this.pathPts.push(trail[i][0], trail[i][1]); this.pathT.push(times[i]); last = trail[i];
    }
  }
  this.pathOff.push(this.pathPts.length / 2);
};
// Points without a timestamp get one by distance between the nearest timed points around them,
// and times are kept in order.
function fillTimes(pts, t, dur) {
  var n = pts.length, i, j;
  if (!n) return;
  if (!(t[0] >= 0)) t[0] = 0;
  if (!(t[n - 1] >= 0)) t[n - 1] = dur;
  for (i = 1; i < n; i++) if (t[i] < t[i - 1]) t[i] = NaN;
  if (!(t[n - 1] >= t[0])) t[n - 1] = Math.max(t[0], dur);
  for (i = 1; i < n; i++) {
    if (t[i] >= 0) continue;
    for (j = i + 1; j < n && !(t[j] >= 0); j++);
    var total = 0, k, seg = [];
    for (k = i; k <= j; k++) { total += km(pts[k - 1], pts[k]); seg.push(total); }
    for (k = i; k < j; k++) t[k] = t[i - 1] + (t[j] - t[i - 1]) * (total ? seg[k - i] / total : (k - i + 1) / (j - i + 1));
    i = j;
  }
}
// Google's home and work tags (semanticType) are left out: they often don't match what you
// labelled yourself. vtype stays in the data (always 0) so saved data keeps its shape.
// goog: Google's location for the place, when the stay was moved off it to where your GPS was (see
// movedPlaces); kept so the app can put it back (vgoog, NaN for every other stay).
Collector.prototype.visit = function (st, et, ll, type, name, pid, goog) {
  if (!st || !et || !ll || !(et.ms > st.ms)) return;
  var d = dayOf(st);
  if (d == null || !isFinite(d)) return;
  this.vs.push(st.ms); this.ve.push(et.ms); this.vday.push(d); this.voff.push(st.off != null ? st.off : NO_OFF);
  this.vll.push(ll[0], ll[1]); this.vtype.push(0); this.vname.push(name || ''); this.vpid.push(pid ? String(pid) : '');
  this.vgoog.push(goog ? goog[0] : NaN, goog ? goog[1] : NaN);
};
function pathKm(pts) {
  var t = 0;
  for (var i = 1; i < pts.length; i++) t += km(pts[i - 1], pts[i]);
  return t;
}
// A corrupted GPS fix (a digit dropped from the longitude, a stale position such as home showing up
// again) puts a point km off the route, which draws a spike and inflates the distance. A point is left
// out when reaching it means moving impossibly fast for the trip's transport and:
// - inside the trail, the trail goes out to it and comes straight back (an out-and-back spike);
// - at either end, the rest of the trail is consistent and the end is wrong rather than the times
//   being a little off: the trip couldn't even have gone between its two ends in its time, or the
//   end repeats a point from inside the trail (a stale fix), or both ends are the same stale point,
//   or what comes right before or after the trip (nb: the trip or stay next to it in time, if any)
//   is where the trail is next to the end, not at the end.
//   A jump under 5 km at an end also needs a minute between the end and the next point, as
//   Timeline's first and last points are often only seconds apart from the ends.
// The worst point goes first and the check is repeated, so neighbouring bad points come out one by one.
// pts are [lat, lng]; t is seconds; cap is km/h; nb is [before, after], each [lat, lng] or null;
// spike (km/h, optional) is a lower speed for the out-and-back spikes inside the trail.
// Returns the indices kept.
function jumpKeep(pts, t, cap, nb, spike) {
  var keep = [], i;
  for (i = 0; i < pts.length; i++) keep.push(i);
  if (pts.length < 3 || !(cap > 0)) return keep;
  var endCap = Math.max(2 * cap, 150);
  // Speed of a leg over 1 km (shorter ones are GPS jitter, however short the time), else 0.
  function v(a, b) {
    var d = km(pts[a], pts[b]), h = Math.abs(t[b] - t[a]) / 3600;
    if (!(d > 1)) return 0;
    return h > 0 ? d / h : Infinity;
  }
  // Whether point p is within 100 m of one of the kept points inside the trail.
  function repeats(p) {
    for (var k = 1; k < keep.length - 1; k++) if (keep[k] !== p && km(pts[p], pts[keep[k]]) < 0.1) return true;
    return false;
  }
  // Whether the end at index j (0 or the last) is a bad point; 2 when the other end is the same bad point.
  function badEnd(j) {
    var n = keep.length, p = keep[j], q = keep[j ? n - 2 : 1], r = keep[j ? n - 3 : 2], o = keep[j ? 0 : n - 1];
    if (!(v(p, q) > endCap) || v(q, r) > cap) return 0;
    var d = km(pts[p], pts[q]);
    if (d < 5 && Math.abs(t[q] - t[p]) < 60) return 0;
    if (km(pts[p], pts[o]) < 0.1) {
      var q2 = keep[j ? 1 : n - 2], r2 = keep[j ? 2 : n - 3];
      return n >= 5 && v(o, q2) > endCap && v(q2, r2) <= cap && (km(pts[o], pts[q2]) >= 5 || Math.abs(t[q2] - t[o]) >= 60) ? 2 : 0;
    }
    var h = Math.abs(t[o] - t[p]) / 3600;
    var w = nb && nb[j ? 1 : 0];
    return !(h > 0) || km(pts[p], pts[o]) / h > cap || repeats(p) || w && km(pts[q], w) <= 0.2 * d ? 1 : 0;
  }
  for (;;) {
    var n = keep.length, best = -1, top = 0, both = false, j;
    if (n < 3) break;
    for (j = 0; j < n; j++) {
      var p = keep[j], score = 0, end = 0;
      if (j === 0 || j === n - 1) {
        end = badEnd(j);
        if (end) score = km(pts[p], pts[keep[j ? n - 2 : 1]]);
      } else {
        var a = keep[j - 1], b = keep[j + 1];
        if (Math.max(v(a, p), v(p, b)) > (spike || cap)) {
          var din = km(pts[a], pts[p]), dout = km(pts[p], pts[b]), dd = km(pts[a], pts[b]);
          if (din + dout > 2 * dd + 1) score = din + dout - dd;
        }
      }
      if (score > top) { top = score; best = j; both = end === 2; }
    }
    if (best < 0) break;
    if (both) { keep.pop(); keep.shift(); } else keep.splice(best, 1);
  }
  return keep;
}
// Trips that lost bad GPS jumps, marked with the JUMPS bit in est.
var JUMPS = 128;
// Single legs may beat a mode's average by half, except on the road, where nothing beats 160 km/h.
var ROAD = { CAR: 1, TAXI: 1, VEHICLE: 1, MOTORCYCLE: 1, BUS: 1 };
function jumpCap(mode) { return ROAD[mode] ? MAX_KMH.CAR : 1.5 * (MAX_KMH[mode] || 200); }
// For each trip in R, where you were right before it and right after it: the end of the trip or stay
// that ends within STAY_GAP before it starts, and the start of the one that starts within STAY_GAP after
// it ends (the nearest in time), each [lat, lng] or null.
function tripNeighbours(R) {
  var n = R.start.length, nv = R.vs ? R.vs.length : 0, E = [], S = [], i, out = [];
  function ll(a, k) { return isFinite(a[2 * k]) && isFinite(a[2 * k + 1]) ? [a[2 * k], a[2 * k + 1]] : null; }
  for (i = 0; i < n; i++) {
    var a = ll(R.from, i), b = ll(R.to, i);
    if (b) E.push({ t: R.end[i], ll: b, k: i });
    if (a) S.push({ t: R.start[i], ll: a, k: i });
  }
  for (i = 0; i < nv; i++) {
    var v = ll(R.vll, i);
    if (v) { E.push({ t: R.ve[i], ll: v, k: -1 }); S.push({ t: R.vs[i], ll: v, k: -1 }); }
  }
  function by(x, y) { return x.t - y.t; }
  E.sort(by); S.sort(by);
  // The entry of A (sorted by t) other than trip k nearest to t within [lo, hi].
  function near(A, k, t, lo, hi) {
    var a = 0, b = A.length, best = null, bd = Infinity;
    while (a < b) { var m = (a + b) >> 1; if (A[m].t < lo) a = m + 1; else b = m; }
    for (var j = a; j < A.length && A[j].t <= hi; j++) if (A[j].k !== k && Math.abs(A[j].t - t) < bd) { bd = Math.abs(A[j].t - t); best = A[j].ll; }
    return best;
  }
  for (i = 0; i < n; i++) out.push([near(E, i, R.start[i], R.start[i] - STAY_GAP, R.start[i]), near(S, i, R.end[i], R.end[i], R.end[i] + STAY_GAP)]);
  return out;
}
// A regular train goes up to 200 km/h, so a point the line goes out to and straight back from faster
// than that is a stray fix, unless the train is a high-speed one: one whose line has at least 3 legs of
// over 1 km between 200 and 400 km/h (faster ones are jumps themselves).
var TRAIN_SPIKE_KMH = 200;
function highSpeed(pts, t) {
  var n = 0;
  for (var i = 1; i < pts.length; i++) {
    var d = km(pts[i - 1], pts[i]), h = (t[i] - t[i - 1]) / 3600;
    if (d > 1 && h > 0 && d / h > TRAIN_SPIKE_KMH && d / h <= 400 && ++n >= 3) return true;
  }
  return false;
}
// Leaves bad GPS jumps out of every trip's line in R and fixes the distance they inflated (see jumpKm).
// Strava, simulated trips and flights are left as they are.
function cleanTrails(R) {
  var n = R.start.length, i, q, any = false, out = [], nb = tripNeighbours(R);
  for (i = 0; i < n; i++) {
    var o0 = R.pathOff[i], o1 = R.pathOff[i + 1], s = R.srcs ? R.srcs[i] : R.src, mode = MODES[R.mode[i]];
    out.push(null);
    if (o1 - o0 < 3 || mode === 'FLYING' || s === SRC.strava || s === SRC.sim || R.est[i] & STRAVA) continue;
    var pts = [], t = [];
    for (q = o0; q < o1; q++) { pts.push([R.pathPts[2 * q], R.pathPts[2 * q + 1]]); t.push(R.pathT[q]); }
    var keep = jumpKeep(pts, t, jumpCap(mode), nb[i], mode === 'TRAIN' && !highSpeed(pts, t) ? TRAIN_SPIKE_KMH : 0);
    if (keep.length === pts.length) continue;
    out[i] = keep; any = true;
    var e = R.est[i], raw = pathKm(pts), clean = pathKm(keep.map(function (k) { return pts[k]; })), first = pts[keep[0]], last = pts[keep[keep.length - 1]];
    var ends = keep[0] !== 0 || keep[keep.length - 1] !== pts.length - 1;
    // The trip now starts and ends where its first and last good points are.
    if (keep[0] !== 0) { R.from[2 * i] = first[0]; R.from[2 * i + 1] = first[1]; }
    if (keep[keep.length - 1] !== pts.length - 1) { R.to[2 * i] = last[0]; R.to[2 * i + 1] = last[1]; }
    jumpKm(R, i, raw, clean, ends, first, last);
  }
  if (!any) return R;
  var np = 0, w = 0;
  for (i = 0; i < n; i++) np += out[i] ? out[i].length : R.pathOff[i + 1] - R.pathOff[i];
  var P = new Float32Array(2 * np), T = new Float32Array(np), O = new Uint32Array(n + 1);
  for (i = 0; i < n; i++) {
    var o = R.pathOff[i];
    if (out[i]) for (q = 0; q < out[i].length; q++, w++) { P[2 * w] = R.pathPts[2 * (o + out[i][q])]; P[2 * w + 1] = R.pathPts[2 * (o + out[i][q]) + 1]; T[w] = R.pathT[o + out[i][q]]; }
    else for (q = o; q < R.pathOff[i + 1]; q++, w++) { P[2 * w] = R.pathPts[2 * q]; P[2 * w + 1] = R.pathPts[2 * q + 1]; T[w] = R.pathT[q]; }
    O[i + 1] = w;
  }
  R.pathPts = P; R.pathT = T; R.pathOff = O;
  return R;
}
// Trip i's distance after its line lost a detour of raw - clean km: a straight line is redrawn between
// the new ends, and a distance from Timeline or along the trail loses the detour when it counted it
// (it is over half of it longer than the clean line). Timeline's own figure is kept in orig.
function jumpKm(R, i, raw, clean, ends, first, last) {
  var e = R.est[i], d = R.km[i], was = d;
  if ((e & 3) === 2) { if (ends) d = Math.max(km(first, last), 0.01); }
  else if (d > clean + (raw - clean) / 2) d = Math.max(clean, d - (raw - clean), 0.01);
  if (d > 0 && Math.abs(d - was) > 0.001) {
    if ((e & 3) === 0 && !(e & FIXED) && !(R.orig[i] > 0)) R.orig[i] = was;
    R.km[i] = d;
  }
  R.est[i] = e | JUMPS;
  // A type guessed from the speed is guessed again from the speed it really had.
  if (e & GUESSED && !(e & (PATH_TRIP | STRAVA)) && Math.abs(R.km[i] - was) > 0.001) {
    var g = guessMode(R.km[i], (R.end[i] - R.start[i]) / 36e5);
    if (g && g !== 'FLYING') R.mode[i] = MODE_IDX[g];
  }
}
// A trip's end or a whole stay can sit at a bad position too (a stray fix, or a place Timeline matched
// wrongly), which no trail shows when the trip has only its two ends: a 3-minute walk from home to
// 34 km away. Every trip end and stay, in time order, is a track of where you were, and ends and stays
// in a row within 1 km of each other are one stop. A stop is a bad position when it holds one end of a
// trip with no line of its own, lasted under 6 hours, is at least 5 km from the stops on both sides
// while those are close together (the track goes out and straight back), and the track reaches or
// leaves it faster than anything on the ground (STOP_KMH; within a day of a flight, faster than a plane). Its trip ends and
// stays move to the stop next to it in time, and those trips' lines and distances follow (see jumpKm).
var STOP_KMH = 300;
function cleanStops(R) {
  var n = R.start.length, nv = R.vs ? R.vs.length : 0, A = [], fly = [], i, j;
  function ll(a, k) { return isFinite(a[2 * k]) && isFinite(a[2 * k + 1]) ? [a[2 * k], a[2 * k + 1]] : null; }
  for (i = 0; i < n; i++) {
    if (MODES[R.mode[i]] === 'FLYING') fly.push([R.start[i], R.end[i]]);
    var a = ll(R.from, i), b = ll(R.to, i);
    if (a) A.push({ t: R.start[i], ll: a, trip: i, end: 0, o: 1 });
    if (b) A.push({ t: R.end[i], ll: b, trip: i, end: 1, o: 0 });
  }
  for (i = 0; i < nv; i++) {
    var v = ll(R.vll, i);
    if (v) { A.push({ t: R.vs[i], ll: v, visit: i, o: 1 }); A.push({ t: R.ve[i], ll: v, visit: i, o: 0 }); }
  }
  if (A.length < 3) return R;
  // At the same time, what ends comes before what starts.
  A.sort(function (x, y) { return x.t - y.t || x.o - y.o; });
  // Whether a flight is in the air at some time in [a, b]: flights by start, with the latest end so far.
  fly.sort(function (x, y) { return x[0] - y[0]; });
  var flyEnd = [], m = -Infinity;
  for (i = 0; i < fly.length; i++) { m = Math.max(m, fly[i][1]); flyEnd.push(m); }
  function flying(a, b) {
    var lo = 0, hi = fly.length;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (fly[mid][0] <= b) lo = mid + 1; else hi = mid; }
    return lo > 0 && flyEnd[lo - 1] >= a;
  }
  var S = [];
  for (i = 0; i < A.length; i++) {
    var last = S[S.length - 1];
    if (last && km(last.ll, A[i].ll) < 1) { last.t2 = A[i].t; last.m.push(A[i]); }
    else S.push({ t1: A[i].t, t2: A[i].t, ll: A[i].ll, m: [A[i]] });
    A[i].s = S.length - 1;
  }
  // Stops holding one end of a trip with no line of its own (the other end elsewhere): only such a
  // trip shows a bad end that its line didn't already.
  var at = {};
  A.forEach(function (x) { if (x.trip != null) (at[x.trip] = at[x.trip] || [])[x.end] = x.s; });
  Object.keys(at).forEach(function (k) {
    var e = at[k];
    if (e[0] == null || e[1] == null || e[0] === e[1] || R.pathOff[+k + 1] - R.pathOff[+k] > 2 || MODES[R.mode[+k]] === 'FLYING') return;
    S[e[0]].two = S[e[1]].two = true;
  });
  var ns = S.length, prev = new Int32Array(ns), next = new Int32Array(ns), gone = new Uint8Array(ns), any = false;
  for (i = 0; i < ns; i++) { prev[i] = i - 1; next[i] = i + 1 < ns ? i + 1 : -1; }
  function speed(p, q) {
    var d = km(S[p].ll, S[q].ll), h = (S[q].t1 - S[p].t2) / 36e5;
    if (!(d > 1) || flying(S[p].t2, S[q].t1)) return 0;
    return h > 0 ? d / h : Infinity;
  }
  function score(c) {
    var p = prev[c], q = next[c];
    if (p < 0 || q < 0 || !S[c].two || S[c].t2 - S[c].t1 > 6 * 36e5) return 0;
    var din = km(S[p].ll, S[c].ll), dout = km(S[c].ll, S[q].ll), dd = km(S[p].ll, S[q].ll);
    if (din < 5 || dout < 5 || dd > 0.2 * Math.min(din, dout)) return 0;
    // Within a day of a flight, a layover Timeline missed a flight for is fast but real: there it takes
    // a jump faster than a plane.
    var cap = flying(S[c].t1 - 864e5, S[c].t2 + 864e5) ? MAX_KMH.FLYING : STOP_KMH;
    return Math.max(speed(p, c), speed(c, q)) > cap ? din + dout - dd : 0;
  }
  // One pass, taking out each stop that scores higher than both its neighbours: a bad position is a
  // single stop, and going on from the stops left would start moving real ones.
  var sc = new Float64Array(ns);
  for (i = 0; i < ns; i++) sc[i] = score(i);
  for (i = 0; i < ns; i++) {
    var p = prev[i], q = next[i];
    if (!(sc[i] > 0) || p >= 0 && sc[p] >= sc[i] || q >= 0 && sc[q] >= sc[i]) continue;
    // The bad stop takes the place of the stop next to it in time.
    S[i].fix = S[q].t1 - S[i].t2 < S[i].t1 - S[p].t2 ? S[q].ll : S[p].ll;
    gone[i] = 1; any = true;
  }
  if (!any) return R;
  var trips = {};
  for (j = 0; j < ns; j++) {
    if (!gone[j]) continue;
    S[j].m.forEach(function (x) {
      if (x.visit != null) { R.vll[2 * x.visit] = S[j].fix[0]; R.vll[2 * x.visit + 1] = S[j].fix[1]; return; }
      var k = x.trip, s = R.srcs ? R.srcs[k] : R.src;
      if (MODES[R.mode[k]] === 'FLYING' || s === SRC.strava || s === SRC.sim || R.est[k] & STRAVA) return;
      (trips[k] = trips[k] || [])[x.end] = S[j].fix;
    });
  }
  Object.keys(trips).forEach(function (key) {
    var k = +key, o0 = R.pathOff[k], o1 = R.pathOff[k + 1], q, old = [], now = [];
    for (q = o0; q < o1; q++) old.push([R.pathPts[2 * q], R.pathPts[2 * q + 1]]);
    var a = [R.from[2 * k], R.from[2 * k + 1]], b = [R.to[2 * k], R.to[2 * k + 1]];
    if (old.length < 2) old = [a, b];
    var fa = trips[k][0], fb = trips[k][1];
    // The line's first and last points are the trip's ends.
    now = old.slice();
    if (fa) { R.from[2 * k] = fa[0]; R.from[2 * k + 1] = fa[1]; if (km(now[0], a) < 0.05) now[0] = fa; }
    if (fb) { R.to[2 * k] = fb[0]; R.to[2 * k + 1] = fb[1]; if (km(now[now.length - 1], b) < 0.05) now[now.length - 1] = fb; }
    if (o1 - o0 >= 2) {
      R.pathPts[2 * o0] = now[0][0]; R.pathPts[2 * o0 + 1] = now[0][1];
      R.pathPts[2 * (o1 - 1)] = now[now.length - 1][0]; R.pathPts[2 * (o1 - 1) + 1] = now[now.length - 1][1];
    }
    jumpKm(R, k, pathKm(old), pathKm(now), true, [R.from[2 * k], R.from[2 * k + 1]], [R.to[2 * k], R.to[2 * k + 1]]);
  });
  return R;
}
// Timeline sometimes matches a stay to the wrong place (km away) and puts the ends of the trips on
// either side of it there too, while those trips' own trails say where you really were: the trail
// before it runs out to the place and the trail after it comes straight back, both faster than the
// trips could go. cleanTrails keeps such ends (a few seconds off is normal for Timeline's ends) and
// cleanStops only looks at trips without a line, so this check uses the trails on both sides: two
// trips in a row with lines, less than 6 hours apart with a stay between them or back to back (the
// same stray point ending one leg and starting the next), whose facing ends (and the stays) are one stop at least 1 km from the trails' points next to them, those points close together, and
// reached or left at over STOP_KMH and both legs too fast for their trip. The stop moves to the trail
// point nearer in time, and the trips' lines and distances follow (see jumpKm).
function cleanStays(R) {
  var n = R.start.length, nv = R.vs ? R.vs.length : 0, ord = [], i, j;
  function ok(k) {
    var s = R.srcs ? R.srcs[k] : R.src;
    return R.pathOff[k + 1] - R.pathOff[k] >= 3 && MODES[R.mode[k]] !== 'FLYING' && s !== SRC.strava && s !== SRC.sim && !(R.est[k] & STRAVA);
  }
  function pt(q) { return [R.pathPts[2 * q], R.pathPts[2 * q + 1]]; }
  // Speed between line points p and q over 1 km apart (as in jumpKeep), else 0.
  function leg(p, q) {
    var d = km(pt(p), pt(q)), h = Math.abs(R.pathT[q] - R.pathT[p]) / 3600;
    return d > 1 ? (h > 0 ? d / h : Infinity) : 0;
  }
  for (i = 0; i < n; i++) ord.push(i);
  ord.sort(function (a, b) { return R.start[a] - R.start[b]; });
  var vord = [];
  for (j = 0; j < nv; j++) if (isFinite(R.vll[2 * j])) vord.push(j);
  vord.sort(function (a, b) { return R.vs[a] - R.vs[b]; });
  var vi = 0;
  for (var x = 0; x + 1 < ord.length; x++) {
    var a = ord[x], b = ord[x + 1];
    if (!ok(a) || !ok(b) || R.start[b] < R.end[a] || R.start[b] - R.end[a] > 6 * 36e5) continue;
    var stop = [R.to[2 * a], R.to[2 * a + 1]], la = R.pathOff[a + 1] - 1, fb = R.pathOff[b];
    // The trails' facing ends are the trips' ends, and the trips' ends are one stop.
    if (!(km(pt(la), stop) < 0.05) || !(km(pt(fb), [R.from[2 * b], R.from[2 * b + 1]]) < 0.05) || !(km(pt(fb), stop) < 1)) continue;
    // The stays between the two trips, all at the stop.
    while (vi < vord.length && R.vs[vord[vi]] < R.end[a] - STAY_GAP) vi++;
    var vs = [], far = false;
    for (j = vi; j < vord.length && R.vs[vord[j]] <= R.start[b]; j++) {
      var v = vord[j];
      if (R.ve[v] > R.start[b] + STAY_GAP) break;
      if (km([R.vll[2 * v], R.vll[2 * v + 1]], stop) < 1) vs.push(v); else far = true;
    }
    // Without a stay between them, only trips back to back (one leg after another, often with the same
    // stray point at the end of one and the start of the next).
    if (far || !vs.length && R.start[b] - R.end[a] > STAY_GAP) continue;
    // The trails' points next to the stop, and when they were.
    var pin = pt(la - 1), pout = pt(fb + 1), tin = R.end[a] - 1000 * (R.pathT[la] - R.pathT[la - 1]), tout = R.start[b] + 1000 * (R.pathT[fb + 1] - R.pathT[fb]);
    var din = km(pin, stop), dout = km(stop, pout), dd = km(pin, pout);
    var hin = (R.end[a] - tin) / 36e5, hout = (tout - R.start[b]) / 36e5, hdd = (tout - tin) / 36e5;
    // Those points are close together, or a bit further apart but within reach of each other in the
    // time between them (moving on while the stray point was recorded).
    var capAB = Math.min(jumpCap(MODES[R.mode[a]]), jumpCap(MODES[R.mode[b]]));
    if (din < 1 || dout < 1 || dd > 0.2 * Math.min(din, dout) && !(dd <= 0.5 * Math.min(din, dout) && hdd > 0 && dd / hdd <= capAB)) continue;
    var vin = hin > 0 ? din / hin : Infinity, vout = hout > 0 ? dout / hout : Infinity;
    // The trails go on from those points at a believable speed (else they are the stray ones).
    if (leg(la - 2, la - 1) > jumpCap(MODES[R.mode[a]]) || leg(fb + 1, fb + 2) > jumpCap(MODES[R.mode[b]])) continue;
    if (!(Math.max(vin, vout) > STOP_KMH) || !(vin > jumpCap(MODES[R.mode[a]])) || !(vout > jumpCap(MODES[R.mode[b]]))) continue;
    var fix = R.end[a] - tin <= tout - R.start[b] ? pin : pout;
    vs.forEach(function (v) { R.vll[2 * v] = fix[0]; R.vll[2 * v + 1] = fix[1]; });
    [[a, la, 'to'], [b, fb, 'from']].forEach(function (e) {
      var k = e[0], o0 = R.pathOff[k], o1 = R.pathOff[k + 1], old = [], q;
      for (q = o0; q < o1; q++) old.push(pt(q));
      R[e[2]][2 * k] = R.pathPts[2 * e[1]] = fix[0];
      R[e[2]][2 * k + 1] = R.pathPts[2 * e[1] + 1] = fix[1];
      var now = [];
      for (q = o0; q < o1; q++) now.push(pt(q));
      // Timeline's distance that is only the straight line to the wrong place, or a route there (at most
      // 1.3 times that line) well over the trail without it: the trail measures it.
      var est = R.est[k], clean = pathKm(now), h = (R.end[k] - R.start[k]) / 36e5, line = km(old[0], old[old.length - 1]);
      if ((est & 3) === 0 && !(est & FIXED) && (R.km[k] <= 1.05 * line + 0.05 || R.km[k] <= 1.3 * line + 0.05 && R.km[k] > 1.3 * clean) && clean > 0 && !(h > 0 && clean / h > jumpCap(MODES[R.mode[k]]))) {
        if (!(R.orig[k] > 0)) R.orig[k] = R.km[k];
        R.km[k] = clean; R.est[k] = (est & ~3) | 1 | JUMPS;
      } else jumpKm(R, k, pathKm(old), clean, true, [R.from[2 * k], R.from[2 * k + 1]], [R.to[2 * k], R.to[2 * k + 1]]);
    });
  }
  return R;
}
// Timeline's trips often disagree with the stays on either side of them, and the stays are right:
// - a trip's first or last point is a stale position (home, or where the car was earlier) km away
//   from the stay it starts from or ends at, while the trail next to it is at the stay;
// - a car trip starts long before it leaves (or ends long after it arrives): the time parked next
//   to the stay is counted as driving, and its GPS jitter as distance;
// - Timeline's distance is just the straight line between the trip's ends (0.1 km for a 7 km loop),
//   or shorter than the straight line between where it really started and ended.
// A stay counts as the trip's own when it ends (or starts) within 5 minutes of the trip.
var STAY_GAP = 5 * 60000, PARKED_KM = 1, PARKED_MS = 10 * 60000;
// Index of the point where the trail leaves for good: the first of two points in a row over
// PARKED_KM from the stay (a single point out there is jitter). -1 if it never does.
function leaves(pts, at) {
  for (var i = 0; i + 1 < pts.length; i++) if (km(pts[i], at) > PARKED_KM && km(pts[i + 1], at) > PARKED_KM) return i;
  return -1;
}
function cleanEnds(R) {
  var n = R.start.length, nv = R.vs ? R.vs.length : 0, i, q, any = false, out = [];
  if (!nv) return R;
  var byEnd = [], byStart = [];
  for (i = 0; i < nv; i++) if (isFinite(R.vll[2 * i])) { byEnd.push(i); byStart.push(i); }
  byEnd.sort(function (a, b) { return R.ve[a] - R.ve[b]; });
  byStart.sort(function (a, b) { return R.vs[a] - R.vs[b]; });
  // The stay in idx (sorted by key) whose key is nearest to t, within STAY_GAP; -1 if none.
  function near(idx, key, t) {
    var lo = 0, hi = idx.length, best = -1, bd = STAY_GAP + 1;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (key[idx[mid]] < t) lo = mid + 1; else hi = mid; }
    for (var j = Math.max(0, lo - 2); j < Math.min(idx.length, lo + 2); j++) {
      var d = Math.abs(key[idx[j]] - t);
      if (d < bd) { bd = d; best = idx[j]; }
    }
    return best;
  }
  function vll(v) { return [R.vll[2 * v], R.vll[2 * v + 1]]; }
  function dayAt(ms, off) { return off === NO_OFF ? null : Math.floor((ms + off * 60000) / 864e5); }
  for (i = 0; i < n; i++) {
    out.push(null);
    var o0 = R.pathOff[i], o1 = R.pathOff[i + 1], s = R.srcs ? R.srcs[i] : R.src, mode = MODES[R.mode[i]];
    if (o1 - o0 < 3 || mode === 'FLYING' || s === SRC.strava || s === SRC.sim || R.est[i] & STRAVA) continue;
    var P = near(byEnd, R.ve, R.start[i]), N = near(byStart, R.vs, R.end[i]);
    var pts = [], t = [];
    for (q = o0; q < o1; q++) { pts.push([R.pathPts[2 * q], R.pathPts[2 * q + 1]]); t.push(R.pathT[q]); }
    var raw = pts.map(function (p) { return p.slice(); }), changed = false, last = pts.length - 1;
    // Stale ends: over 1 km from the stay, while the next point is closer to the stay than to the end.
    if (P >= 0 && km(pts[0], vll(P)) > PARKED_KM && km(pts[1], vll(P)) < km(pts[1], pts[0])) { pts[0] = vll(P); changed = true; }
    if (N >= 0 && km(pts[last], vll(N)) > PARKED_KM && km(pts[last - 1], vll(N)) < km(pts[last - 1], pts[last])) { pts[last] = vll(N); changed = true; }
    // Parked time at either end of a road trip.
    var a = 0, b = last;
    if (ROAD[mode]) {
      var k = P >= 0 ? leaves(pts, vll(P)) : -1;
      if (k > 1 && t[k - 1] - t[0] >= PARKED_MS / 1000) a = k - 1;
      var rp = pts.slice().reverse();
      k = N >= 0 ? leaves(rp, vll(N)) : -1;
      if (k > 1 && t[last] - t[last - k + 1] >= PARKED_MS / 1000) b = last - k + 1;
      if (b - a < 1) { a = 0; b = last; }
    }
    var e = R.est[i], was = R.km[i], dur = t[b] - t[a], t0 = t[a], gline = km(raw[0], raw[last]);
    // Timeline's own distance: kept unless it is only the straight line between its ends, or shorter
    // than the straight line between the real ends; then the trail measures it, if that is drivable.
    var short = (e & 3) === 0 && (was <= 1.05 * gline + 0.05 || was < km(pts[a], pts[b]));
    if (!changed && a === 0 && b === last && !(short && pathKm(pts) > was + 0.05)) continue;
    pts = pts.slice(a, b + 1); t = t.slice(a, b + 1).map(function (x) { return x - t0; });
    if (a > 0) {
      R.start[i] += t0 * 1000;
      var d0 = dayAt(R.start[i], R.off[i]); if (d0 != null) R.day[i] = d0;
      R.ve[P] = R.start[i];
    }
    if (b < last) {
      R.end[i] = R.start[i] + dur * 1000;
      R.vs[N] = R.end[i];
      var dv = dayAt(R.vs[N], R.voff[N]); if (dv != null) R.vday[N] = dv;
    }
    R.from[2 * i] = pts[0][0]; R.from[2 * i + 1] = pts[0][1];
    R.to[2 * i] = pts[pts.length - 1][0]; R.to[2 * i + 1] = pts[pts.length - 1][1];
    out[i] = { pts: pts, t: t }; any = true;
    var clean = pathKm(pts), h = dur / 3600;
    if ((e & 3) === 1) R.km[i] = clean;
    else if ((e & 3) === 2) R.km[i] = Math.max(km(pts[0], pts[pts.length - 1]), 0.01);
    if (changed || a > 0 || b < last) R.est[i] |= JUMPS;
    if (short && clean > was && !(h > 0 && clean / h > jumpCap(mode))) {
      if (!(R.orig[i] > 0)) R.orig[i] = was;
      R.km[i] = clean; R.est[i] = (R.est[i] & ~3) | 1;
    }
  }
  if (!any) return R;
  var np = 0;
  for (i = 0; i < n; i++) np += out[i] ? out[i].pts.length : R.pathOff[i + 1] - R.pathOff[i];
  var PP = new Float32Array(2 * np), T = new Float32Array(np), O = new Uint32Array(n + 1), w = 0;
  for (i = 0; i < n; i++) {
    O[i] = w;
    if (out[i]) for (q = 0; q < out[i].pts.length; q++, w++) { PP[2 * w] = out[i].pts[q][0]; PP[2 * w + 1] = out[i].pts[q][1]; T[w] = out[i].t[q]; }
    else for (q = R.pathOff[i]; q < R.pathOff[i + 1]; q++, w++) { PP[2 * w] = R.pathPts[2 * q]; PP[2 * w + 1] = R.pathPts[2 * q + 1]; T[w] = R.pathT[q]; }
  }
  O[n] = w;
  R.pathPts = PP; R.pathT = T; R.pathOff = O;
  return R;
}
// Leaves bad GPS jumps out of the trips in R (the parsed or saved trips): first stays Timeline put at
// the wrong place between two trails, then inside each trip's line, then at trip ends and stays, then where trips disagree with
// the stays next to them. Running it again changes nothing, so it runs on every load and
// picks up data saved before it existed.
function cleanJumps(R) {
  cleanStays(R);
  cleanTrails(R);
  cleanStops(R);
  cleanEnds(R);
  retypeGuessed(R);
  return R;
}
// ---------- Cell-tower and Wi-Fi fixes ----------
// Without a GPS fix (indoors, in a station, in a tunnel) the phone places itself at a cell tower or a
// Wi-Fi router, at the spot Google's database has for it, often hundreds of metres off. The same tower
// gives the very same coordinates every time, so these fixes pile up in a few spots across many days,
// while real GPS points never repeat to the centimetre. A point whose coordinates (as stored, Float32)
// turn up in trips on NET_DAYS or more different days is such a fix. On the author's data, nine in ten
// of them that Records.json also has are marked there as cell or Wi-Fi fixes over 200 m off. Fixes of
// one tower a few metres apart aren't caught: points near such a spot looked the same as good GPS on
// a much-walked street, so they are left alone.
// They are left out of a trip's line, except its very first and last points (where Timeline says the
// trip starts and ends: the station or the airport you went to has its own Wi-Fi, which you pass
// often, and leaving it out would cut the trip short), and the ones before the first real point (or
// after the last) within NET_END_KM of it: most often the Wi-Fi at home or work, which is where you were.
// Out-and-back jumps go the same way: a point in the middle of a trip that sits NET_JUMP_KM or more from
// both of its neighbours, where going there and back is NET_JUMP_X times the way between them or more.
// The gaps between Timeline's points are often minutes long, so the speed looks fine and cleanJumps lets
// such a point be. On the author's data (Records.json 2017–2019), 85% of these were Wi-Fi or cell fixes,
// most over 100 m off, and 6% good GPS (most likely a quick errand there and back between two points).
// A trip whose points are all such fixes, or that would keep fewer than two, is left as it is, and so are
// flights and recorded activities (their own GPS).
// netFixes(R, order): { trip index: [indices (from the trip's first point) of the points to keep] },
// for the trips that lose any. order: the trips in time order (any order works, a little slower).
var NET_DAYS = 3, NET_END_KM = 0.15, NET_JUMP_KM = 1, NET_JUMP_X = 3;
function netFixes(R, order) {
  var n = R.start.length, P = R.pathPts, O = R.pathOff, fly = MODE_IDX.FLYING, i, k, q;
  var bits = new Uint32Array(P.buffer, P.byteOffset, P.length);
  function skip(j) { return R.mode[j] === fly || R.est[j] & STRAVA || O[j + 1] - O[j] < 3; }
  // Days each spot was seen on: the last day and how many, as trips come in time order. Spots are
  // keyed by their latitude's bits, then their longitude's (no string per point), and each point
  // keeps its spot (at) for the second pass.
  var seen = new Map(), at = new Array(P.length >> 1);
  for (k = 0; k < n; k++) {
    i = order ? order[k] : k;
    if (skip(i)) continue;
    for (q = O[i]; q < O[i + 1]; q++) {
      var row = seen.get(bits[2 * q]);
      if (!row) seen.set(bits[2 * q], row = new Map());
      var s = row.get(bits[2 * q + 1]);
      if (!s) row.set(bits[2 * q + 1], s = { d: R.day[i], n: 1, m: null });
      else if (s.d !== R.day[i]) {
        if (order) { s.d = R.day[i]; s.n++; }
        else { if (!s.m) s.m = new Set([s.d]); s.m.add(R.day[i]); s.n = s.m.size; s.d = R.day[i]; }
      }
      at[q] = s;
    }
  }
  var out = {};
  for (i = 0; i < n; i++) {
    if (skip(i)) continue;
    var o0 = O[i], len = O[i + 1] - o0, net = [], any = false, first = -1, last = -1;
    for (q = 0; q < len; q++) {
      var bad = at[o0 + q].n >= NET_DAYS;
      if (!bad && q > 0 && q < len - 1) {
        var a = o0 + q - 1, b = o0 + q, c = o0 + q + 1;
        var ab = kmLL(P[2 * a], P[2 * a + 1], P[2 * b], P[2 * b + 1]), bc = kmLL(P[2 * b], P[2 * b + 1], P[2 * c], P[2 * c + 1]);
        bad = Math.min(ab, bc) >= NET_JUMP_KM && ab + bc >= NET_JUMP_X * Math.max(0.05, kmLL(P[2 * a], P[2 * a + 1], P[2 * c], P[2 * c + 1]));
      }
      net.push(bad);
      if (bad) any = true; else { if (first < 0) first = q; last = q; }
    }
    if (!any || first < 0) continue;
    var keep = [];
    for (q = 0; q < len; q++) {
      if (!net[q] || q === 0 || q === len - 1) { keep.push(q); continue; }
      // At the ends: kept when near the first (last) real point.
      var ref = q < first ? first : q > last ? last : -1;
      if (ref >= 0 && kmLL(P[2 * (o0 + q)], P[2 * (o0 + q) + 1], P[2 * (o0 + ref)], P[2 * (o0 + ref) + 1]) < NET_END_KM) keep.push(q);
    }
    if (keep.length < len && keep.length >= 2) out[i] = keep;
  }
  return out;
}
// A guessed type is worked out again every time the data opens, from the speed and then from what
// else the data knows (see retypeGuessed), so saved trips pick up a better guess without a reload.
// Motorised types a guessed car trip can take from a labelled trip on the same line.
var CORRIDOR_MODES = ['CAR', 'TAXI', 'MOTORCYCLE', 'BUS', 'TRAIN', 'TRAM', 'SUBWAY', 'FERRY'];
// Corridor cells are about 150 m, and a point of a guessed trip is on a labelled line that crosses its
// cell or one next to it (within 150 to 300 m, as loose points are often minutes apart and cut corners).
// A guessed trip takes the type of labelled trips whose lines cover CORRIDOR_SHARE of its own, when no
// other type covers nearly as much.
var CELL_LAT = 0.00135, CORRIDOR_SHARE = 0.6, CORRIDOR_LEAD = 0.15;
// A stay named like a railway station. Gas, police, fire, bus, metro and charging stations aren't.
var STATION_RE = /\b(station|centraal|centrale|central|hbf|hauptbahnhof|bahnhof|gare|estaci[oó]n|stazione|stacja|railway|amtrak)\b/i;
var NOT_STATION_RE = /\b(gas|petrol|fuel|service|police|fire|charging|power|bus|metro|subway|u-?bahn|tram|radio|space|weather|tank|polizei|politie|brandweer|tankstation)\b/i;
function isStation(name) { return !!name && STATION_RE.test(name) && !NOT_STATION_RE.test(name); }
// [[ms, [lat, lng]], …] of trip i's saved line.
function tripRun(R, i) {
  var o0 = R.pathOff[i], o1 = R.pathOff[i + 1], run = [];
  for (var q = o0; q < o1; q++) run.push([R.start[i] + R.pathT[q] * 1000, [R.pathPts[2 * q], R.pathPts[2 * q + 1]]]);
  return run;
}
// Points along a line at most step km apart (the line's own points included), with the cosine of
// the latitude for each (taken once a leg, as a leg is short next to the earth).
function densify(pts, step, fn) {
  for (var j = 0; j < pts.length; j++) {
    if (j > 0) {
      var a = pts[j - 1], b = pts[j], dy = b[0] - a[0], dx = (b[1] - a[1]) * cs;
      var n = Math.min(2000, Math.floor(111.2 * Math.sqrt(dy * dy + dx * dx) / step));
      for (var k = 1; k <= n; k++) fn(a[0] + (b[0] - a[0]) * k / (n + 1), a[1] + (b[1] - a[1]) * k / (n + 1), cs);
    }
    var cs = Math.max(0.2, Math.cos(pts[j][0] * Math.PI / 180));
    fn(pts[j][0], pts[j][1], cs);
  }
}
// A corridor cell's row and column, and a 32-bit hash of them as the key (a rare clash only joins
// two cells' types).
function cellY(lat) { return Math.floor((lat + 90) / CELL_LAT); }
function cellX(lng, cs) { return Math.floor((lng + 180) * cs / CELL_LAT); }
function cellKey(y, x) { return Math.imul(y, 73856093) ^ Math.imul(x, 19349663); }
// Train-like speed: most of the distance at a steady 50+ km/h, which a drive through town never has
// (a motorway drive can, so this only settles a trip one station already points to).
function steadyFast(run) {
  var v = [], tot = 0;
  for (var j = 1; j < run.length; j++) {
    var h = (run[j][0] - run[j - 1][0]) / 36e5, d = km(run[j - 1][1], run[j][1]);
    if (h > 0 && d > 0.05) { v.push([d / h, d]); tot += d; }
  }
  if (v.length < 3) return false;
  v.sort(function (x, y) { return x[0] - y[0]; });
  var med = 0, acc = 0, j2;
  for (j2 = 0; j2 < v.length; j2++) { acc += v[j2][1]; if (acc >= tot / 2) { med = v[j2][0]; break; } }
  if (med < 50) return false;
  var steady = 0;
  for (j2 = 0; j2 < v.length; j2++) if (v[j2][0] >= 0.6 * med && v[j2][0] <= 1.6 * med) steady += v[j2][1];
  return steady >= 0.85 * tot;
}
// ---------- learning from your own trips ----------
// Types that count as one way of travelling when trips vote (a taxi is a car, a boat a ferry).
var VOTE_GROUP = { WALKING: 'WALKING', RUNNING: 'RUNNING', CYCLING: 'CYCLING', CAR: 'CAR', TAXI: 'CAR', VEHICLE: 'CAR', MOTORCYCLE: 'CAR',
  BUS: 'BUS', TRAM: 'TRAM', TRAIN: 'TRAIN', SUBWAY: 'SUBWAY', FERRY: 'FERRY', BOAT: 'FERRY' };
// The average speeds (km/h) a trip of each group can have: a vote for a group outside them is left out.
var VOTE_KMH = { WALKING: [0, 9], RUNNING: [4, 22], CYCLING: [4, 32], CAR: [4, 160], BUS: [4, 100], TRAM: [4, 60], SUBWAY: [6, 100], TRAIN: [12, 350], FERRY: [2, 80] };
// Two trips are between the same places when both their ends are within END_KM of each other's
// (either way round), and alike when their average speeds differ by under VOTE_DKMH or VOTE_DREL of it.
var END_KM = 0.4, VOTE_DKMH = 6, VOTE_DREL = 0.35;
var END_LAT = 0.004, END_LNG = 0.006;
function endKey(ya, xa, yb, xb) { return Math.imul(ya, 73856093) ^ Math.imul(xa, 19349663) ^ Math.imul(yb, 83492791) ^ Math.imul(xb, 50331653); }
function tripAvg(R, i) { var h = (R.end[i] - R.start[i]) / 36e5; return h > 0 ? R.km[i] / h : 0; }
// The trips of R that may vote, by the cells of their two ends. weight(i) is how much trip i's type
// counts (0 leaves it out): 1 for a type from your files, more for one you set yourself.
function TripIndex(R, weight) {
  this.R = R; this.w = new Float32Array(R.mode.length); this.m = new Map();
  // Each trip's average speed, and the vote it was last seen in (so votes needs no Set of its own).
  this.avg = new Float64Array(R.mode.length); this.seen = new Uint32Array(R.mode.length); this.stamp = 0;
  for (var i = 0; i < R.mode.length; i++) {
    this.avg[i] = tripAvg(R, i);
    var w = weight(i), la = R.from[2 * i], lb = R.to[2 * i];
    if (!(w > 0) || !VOTE_GROUP[MODES[R.mode[i]]] || !isFinite(la) || !isFinite(lb)) continue;
    var k = endKey(Math.floor(la / END_LAT), Math.floor(R.from[2 * i + 1] / END_LNG), Math.floor(lb / END_LAT), Math.floor(R.to[2 * i + 1] / END_LNG));
    var L = this.m.get(k);
    if (L) L.push(i); else this.m.set(k, [i]);
    this.w[i] = w;
  }
}
// What your other trips between trip i's two places at a like speed were, by group:
// { mode, group, share, n (their weight), trips (how many), alt } for the group with the most weight, or null when there are none.
// mode is the type most used within the group, alt the runner-up group.
TripIndex.prototype.votes = function (i, avg) {
  var R = this.R, S = this.R, a0 = R.from[2 * i], a1 = R.from[2 * i + 1], b0 = R.to[2 * i], b1 = R.to[2 * i + 1];
  if (!isFinite(a0) || !isFinite(b0)) return null;
  if (avg == null) avg = tripAvg(R, i);
  var tol = Math.max(VOTE_DKMH, VOTE_DREL * avg), by = {}, raw = {}, tot = 0, cnt = 0, self = this;
  var seen = this.seen, AV = this.avg, stamp = this.stamp = this.stamp + 1 >>> 0 || 1;
  if (stamp === 1) seen.fill(0);
  var ya = Math.floor(a0 / END_LAT), xa = Math.floor(a1 / END_LNG), yb = Math.floor(b0 / END_LAT), xb = Math.floor(b1 / END_LNG);
  // Whether two ends are within END_KM: further apart in latitude alone is a quick no; else a flat
  // estimate (with the cosine at the first end, off by well under 0.5 % this close) settles all but
  // the ends right at END_KM, which km measures.
  var dLat = END_KM / 111.19, KD = 6371.0088 * Math.PI / 180, lo2 = END_KM * 0.995 / KD, hi2 = END_KM * 1.005 / KD;
  lo2 *= lo2; hi2 *= hi2;
  function near(la, lo, lb, lob, cs) {
    var dy = lb - la;
    if (dy > dLat || dy < -dLat) return false;
    var dx = (lob - lo) * cs, d2 = dy * dy + dx * dx;
    return d2 < lo2 || d2 <= hi2 && kmLL(la, lo, lb, lob) <= END_KM;
  }
  function look(y0, x0, y1, x1, p0, p1, q0, q1) {
    var cp = Math.cos(p0 * Math.PI / 180), cq = Math.cos(q0 * Math.PI / 180);
    for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) for (var ey = -1; ey <= 1; ey++) for (var ex = -1; ex <= 1; ex++) {
      var L = self.m.get(endKey(y0 + dy, x0 + dx, y1 + ey, x1 + ex));
      if (!L) continue;
      for (var k = 0; k < L.length; k++) {
        var j = L[k];
        if (j === i || seen[j] === stamp) continue;
        seen[j] = stamp;
        if (!near(p0, p1, S.from[2 * j], S.from[2 * j + 1], cp) || !near(q0, q1, S.to[2 * j], S.to[2 * j + 1], cq)) continue;
        if (Math.abs(AV[j] - avg) > tol) continue;
        var m = MODES[S.mode[j]], g = VOTE_GROUP[m], w = self.w[j];
        by[g] = (by[g] || 0) + w; raw[m] = (raw[m] || 0) + w; tot += w; cnt++;
      }
    }
  }
  look(ya, xa, yb, xb, a0, a1, b0, b1);
  look(yb, xb, ya, xa, b0, b1, a0, a1);
  if (!tot) return null;
  var best = null, alt = null;
  Object.keys(by).forEach(function (g) {
    if (!best || by[g] > by[best]) { alt = best; best = g; } else if (!alt || by[g] > by[alt]) alt = g;
  });
  var mode = null;
  Object.keys(raw).forEach(function (m) { if (VOTE_GROUP[m] === best && (!mode || raw[m] > raw[mode])) mode = m; });
  return { mode: mode, group: best, share: by[best] / tot, n: tot, trips: cnt, alt: alt, by: by, tot: tot };
};
// The type your own trips settle for trip i: at least VOTE_MIN of them (by weight), VOTE_SHARE of
// that weight on one group, and trip i's speed within that group's range. With its confidence.
var VOTE_MIN = 3, VOTE_SHARE = 0.6;
TripIndex.prototype.decide = function (i, avg) {
  var v = this.votes(i, avg), r = VOTE_KMH[v && v.group];
  if (avg == null) avg = tripAvg(this.R, i);
  if (!v || v.n < VOTE_MIN || v.share < VOTE_SHARE || !r || avg < r[0] || avg > r[1]) return null;
  v.conf = Math.round(40 + 50 * v.share * Math.min(1, v.n / 6));
  return v;
};

// Speed legs of a run ([[ms, ll], …]): [km/h, km] for each stretch of at least a minute.
function runLegs(run) {
  var v = [], cd = 0, ch = 0;
  for (var j = 1; j < run.length; j++) {
    cd += km(run[j - 1][1], run[j][1]); ch += (run[j][0] - run[j - 1][0]) / 36e5;
    if (ch >= 1 / 60) { if (cd > 0.05) v.push([cd / ch, cd]); cd = 0; ch = 0; }
  }
  return v;
}
// The speed along the way, for a trip typed from its average (guessMode). A walk or ride with a
// stretch of PROFILE_FAST_KM, and a quarter of its distance, at over PROFILE_FAST_KMH was in a
// vehicle that stopped a lot (a drive through town, a tram). A drive averaging under 30 km/h that
// never went over PROFILE_BIKE_KMH on any stretch of 200 m or more, over at least three of them,
// is a bike ride (a car in traffic still has a quicker stretch somewhere).
var PROFILE_FAST_KMH = 40, PROFILE_FAST_KM = 1.5, PROFILE_BIKE_KMH = 26;
function profileMode(g, run, avg) {
  var v = runLegs(run), tot = 0, quick = 0, top = 0, long = 0;
  if (v.length < 3) return g;
  v.forEach(function (x) { tot += x[1]; if (x[0] > PROFILE_FAST_KMH) quick += x[1]; if (x[1] >= 0.2) { long++; top = Math.max(top, x[0]); } });
  if ((g === 'WALKING' || g === 'CYCLING') && quick >= PROFILE_FAST_KM && quick >= tot / 4) return 'CAR';
  if (g === 'CAR' && avg < 30 && long >= 3 && top < PROFILE_BIKE_KMH) return 'CYCLING';
  return g;
}
// How sure a type from the average speed is: low near the edges between walking, cycling and
// driving (7 and GUESS_BIKE_KMH), higher away from them.
function speedConf(avg) {
  var d = Math.min(Math.abs(Math.log(avg / 7)), Math.abs(Math.log(avg / GUESS_BIKE_KMH)));
  return Math.round(30 + Math.min(40, 40 * d / Math.log(1.6)));
}
// How a guessed type was found (R.gby), and how sure it is (R.gconf, 0 to 100). Trips under
// CHECK_CONF are offered for checking.
var BY_SPEED = 1, BY_PROFILE = 2, BY_HISTORY = 3, BY_CORRIDOR = 4, BY_STATION = 5, BY_FAST = 6, BY_PACK = 7, CHECK_CONF = 50;

// Guessed trips (no type from Timeline, or one that didn't fit) get their type from, in order:
// 1. the speed: from the GPS legs for trips made from GPS points (loose Timeline points, Dawarich;
//    runMode), else the average (guessMode), checked against the speed along the way (profileMode).
//    Up to 300 km/h is a car at this point, so the GPS jump cleaning above treats it
//    as road traffic and leaves bad fixes out;
// 2. a car guess averaging over 160 km/h (MAX_KMH.CAR), once cleaned, is a train;
// 3. your other trips between the same two places at a like speed (TripIndex): the type most of them have;
// 4. a car guess whose line mostly follows labelled trips of one motorised type takes that type
//    (your commute by train, typed by Timeline on other days);
// 5. a car guess between two stays named like railway stations is a train, and so is one with a
//    station at one end and a train-like speed (steadyFast).
// Strava activities and guessed flights are left as they are. Your edits corrections count in step 3
// too, on the main thread (mrLearn).
// only (optional): retype just the trips marked in it, leaving the others' guesses as they are (the
// legs of a trip split where Timeline merged two, see splitTrips).
function retypeGuessed(R, only) {
  var n = R.mode.length, i, q, todo = [], hist = null;
  if (!only || !R.gby || R.gby.length !== n) { R.gby = new Uint8Array(n); R.gconf = new Uint8Array(n); }
  for (i = 0; i < n; i++) {
    var e = R.est[i];
    if (only && !only[i]) continue;
    if (!(e & GUESSED) || e & STRAVA || MODES[R.mode[i]] === 'FLYING') continue;
    var hrs = (R.end[i] - R.start[i]) / 36e5, avg = hrs > 0 ? R.km[i] / hrs : 0, g, by = BY_SPEED, conf = speedConf(avg);
    var src = R.srcs ? R.srcs[i] : R.src, np = R.pathOff[i + 1] - R.pathOff[i];
    if ((e & PATH_TRIP || src === SRC.dawarich || src === SRC.gps) && np >= 2) g = runMode(tripRun(R, i));
    else {
      g = guessMode(R.km[i], hrs);
      if (!g || g === 'FLYING') continue;
      if (np >= 4) { var g2 = profileMode(g, tripRun(R, i), avg); if (g2 !== g) { g = g2; by = BY_PROFILE; conf = 60; } }
    }
    if (g === 'CAR' && avg > MAX_KMH.CAR) { g = 'TRAIN'; by = BY_FAST; conf = 80; }
    if (by !== BY_FAST) {
      if (!hist) hist = new TripIndex(R, function (j) { return R.est[j] & (GUESSED | STRAVA) ? 0 : 1; });
      var h = hist.decide(i, avg);
      if (h) { g = h.mode; by = BY_HISTORY; conf = h.conf; }
    }
    R.mode[i] = MODE_IDX[g]; R.gby[i] = by; R.gconf[i] = conf;
    if (g === 'CAR' && by !== BY_HISTORY) todo.push([i, avg]);
  }
  if (!todo.length) return;
  // Cells crossed by labelled motorised trips, as a bit per CORRIDOR_MODES type: only the parts of
  // their lines in 0.1° tiles a guessed car trip goes through (or next to), which keeps this quick.
  var tiles = new Set(), cells = new Map(), bit = {};
  function tile(la, lo) { return Math.floor(la * 10 + 900) * 4000 + Math.floor(lo * 10 + 1800); }
  todo.forEach(function (t) {
    var pts = [];
    for (q = R.pathOff[t[0]]; q < R.pathOff[t[0] + 1]; q++) pts.push([R.pathPts[2 * q], R.pathPts[2 * q + 1]]);
    densify(pts, 2, function (la, lo) { var k = tile(la, lo); for (var d = -1; d <= 1; d++) tiles.add(k + d * 4000 - 1).add(k + d * 4000).add(k + d * 4000 + 1); });
  });
  CORRIDOR_MODES.forEach(function (m, k) { bit[MODE_IDX[m]] = 1 << k; });
  for (i = 0; i < n; i++) {
    var b = bit[R.mode[i]];
    if (!b || R.est[i] & (GUESSED | STRAVA) || R.pathOff[i + 1] - R.pathOff[i] < 2) continue;
    for (q = R.pathOff[i] + 1; q < R.pathOff[i + 1]; q++) {
      var a0 = R.pathPts[2 * q - 2], o0 = R.pathPts[2 * q - 1], a1 = R.pathPts[2 * q], o1 = R.pathPts[2 * q + 1];
      if (!tiles.has(tile(a0, o0)) && !tiles.has(tile(a1, o1)) && !tiles.has(tile((a0 + a1) / 2, (o0 + o1) / 2))) continue;
      var last = null;
      densify([[a0, o0], [a1, o1]], 0.15, function (la, lo, cs) {
        var k = cellKey(cellY(la), cellX(lo, cs));
        if (k !== last) { cells.set(k, (cells.get(k) || 0) | b); last = k; }
      });
    }
  }
  // Stays by end and by start time, to find the ones a trip leaves from and arrives at.
  var nv = R.vs ? R.vs.length : 0, byEnd = [], byStart = [];
  for (i = 0; i < nv; i++) if (isFinite(R.vll[2 * i]) && isStation(R.vname[i])) { byEnd.push(i); byStart.push(i); }
  byEnd.sort(function (a, b) { return R.ve[a] - R.ve[b]; });
  byStart.sort(function (a, b) { return R.vs[a] - R.vs[b]; });
  function stationAt(idx, key, t, ll) {
    var lo = 0, hi = idx.length;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (key[idx[mid]] < t) lo = mid + 1; else hi = mid; }
    for (var j = Math.max(0, lo - 3); j < Math.min(idx.length, lo + 3); j++) {
      var v = idx[j];
      if (Math.abs(key[v] - t) <= 30 * 60000 && (!ll || !isFinite(ll[0]) || km(ll, [R.vll[2 * v], R.vll[2 * v + 1]]) <= 0.5)) return true;
    }
    return false;
  }
  todo.forEach(function (t) {
    var i = t[0], avg = t[1], o0 = R.pathOff[i], o1 = R.pathOff[i + 1];
    var a = [R.from[2 * i], R.from[2 * i + 1]], z = [R.to[2 * i], R.to[2 * i + 1]];
    if (cells.size && o1 - o0 >= 2) {
      var pts = [], hit = {}, all = 0;
      for (q = o0; q < o1; q++) pts.push([R.pathPts[2 * q], R.pathPts[2 * q + 1]]);
      densify(pts, 0.15, function (la, lo, cs) {
        all++;
        var c = 0, y = cellY(la), x = cellX(lo, cs);
        for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) c |= cells.get(cellKey(y + dy, x + dx)) || 0;
        for (var k = 0; c >> k; k++) if (c >> k & 1) hit[k] = (hit[k] || 0) + 1;
      });
      var best = -1, bs = 0, second = 0;
      for (var k in hit) {
        var sh = hit[k] / all;
        if (sh > bs) { second = bs; bs = sh; best = +k; } else if (sh > second) second = sh;
      }
      var m = best >= 0 ? CORRIDOR_MODES[best] : null;
      if (m && bs >= CORRIDOR_SHARE && bs - second >= CORRIDOR_LEAD && avg <= MAX_KMH[m]) { R.mode[i] = MODE_IDX[m]; R.gby[i] = BY_CORRIDOR; R.gconf[i] = 75; return; }
    }
    var s0 = stationAt(byEnd, R.ve, R.start[i], a), s1 = stationAt(byStart, R.vs, R.end[i], z);
    if (s0 && s1 || (s0 || s1) && o1 - o0 >= 4 && steadyFast(tripRun(R, i))) { R.mode[i] = MODE_IDX.TRAIN; R.gby[i] = BY_STATION; R.gconf[i] = s0 && s1 ? 85 : 70; }
  });
}
function addActivity(c, type, st, et, meters, a, b, pts, ptsT) {
  var mode = normMode(type), d = Number(meters) / 1000, est = 0;
  if (!(d > 0) && pts && pts.length > 1) { d = pathKm(pts); est = 1; }
  if (!(d > 0)) { d = km(a, b); est = 2; }
  c.add(mode, st, et, d, est, a, b, pts, ptsT);
}
// [[ms, ll], …] → {pts, ts}
function split(list) {
  if (!list) return { pts: null, ts: null };
  return { pts: list.map(function (x) { return x[1]; }), ts: list.map(function (x) { return x[0]; }) };
}

// Known bad points in the owner's Timeline, fixed by hand. Each is a single stray
// location fix: points within 50 km of `bad` inside [from, to] are ignored, and a
// trip that starts or ends there takes `fix` (and the straight-line distance) instead.
var BAD_POINTS = [
  // 12 Apr 2026 Toronto → Amsterdam: one fix in Playa del Carmen, Mexico, mid-flight.
  { from: '2026-04-12T20:00:00Z', to: '2026-04-13T05:00:00Z', bad: [20.6733, -87.024], fix: [43.6777, -79.6248] }
];
function badPoint(ms, ll) {
  for (var i = 0; ll && i < BAD_POINTS.length; i++) {
    var b = BAD_POINTS[i];
    if (ms >= Date.parse(b.from) && ms <= Date.parse(b.to) && km(ll, b.bad) < 50) return b;
  }
  return null;
}
// Timeline keeps a stay as a place and that place's location today, not where it was when you were
// there: when a business moves, every old stay there moves with it (years of office days showing up
// across town, or a few streets away), along with the ends of the trips to and from them. The GPS
// points recorded during a stay say where you really were. A stay's GPS spot is the middle of its
// points when most of them are within SPOT_KM of that middle; a stay with no points of its own uses
// the last point before it and the first after it (each within 10 minutes, within 500 m of each
// other). A place moved when, of its stays whose spot is over MOVED_KM from it, at least 3 and
// MOVED_SHARE of them are within SPOT_KM of the middle of those spots (one spot, not GPS spread
// around), and in time they come before or after the stays whose spot agrees with the place, give or
// take MOVED_OFF of them (the old building, then the new one; GPS that is off now and then is mixed in
// time). The stays from the first to the last of them take that middle, except those whose spot
// agrees with the place (indoors, GPS is often too scattered to give a spot at all), and the trips
// ending or starting within 10 minutes of them at the place's location follow. Later visits to the
// new building are left alone, as is a place that is off only once or twice.
// Airports are left alone: they are big, and Google's pin is often far from the terminal or station
// where your phone was, on every visit, which looks just like a place that moved. A place within
// MOVED_AIRPORT_KM of an airport with scheduled flights is one (the app's airport list: sent to the
// worker as MOVED_AIRPORTS, or nearestAirport when this runs on the main thread).
// V: [{st, et, ll, pid}] (ms); paths: [[ms, ll], …] by time. Sets fix on the moved stays.
var MOVED_AIRPORTS = null, MOVED_AIRPORT_KM = 4;
function nearAirport(ll) {
  var L = MOVED_AIRPORTS, i;
  if (L) { for (i = 0; i < L.length; i++) if (Math.abs(L[i][0] - ll[0]) < 0.1 && km(ll, L[i]) < MOVED_AIRPORT_KM) return true; return false; }
  var a = typeof nearestAirport === 'function' ? nearestAirport(ll[0], ll[1]) : null;
  return !!a && km(ll, [a.lat, a.lng]) < MOVED_AIRPORT_KM;
}
var MOVED_KM = 0.6, SPOT_KM = 0.5, MOVED_SHARE = 0.6, MOVED_OFF = 0.1;
function movedPlaces(V, paths) {
  function mid(L) {
    var a = L.map(function (x) { return x[0]; }).sort(function (x, y) { return x - y; }), b = L.map(function (x) { return x[1]; }).sort(function (x, y) { return x - y; });
    return [a[a.length >> 1], b[b.length >> 1]];
  }
  function at(ms) {
    var lo = 0, hi = paths.length;
    while (lo < hi) { var m = (lo + hi) >> 1; if (paths[m][0] < ms) lo = m + 1; else hi = m; }
    return lo;
  }
  function spot(v) {
    var i = at(v.st), pts = [], k;
    for (k = i; k < paths.length && paths[k][0] <= v.et; k++) pts.push(paths[k][1]);
    if (pts.length) {
      var g = mid(pts), n = 0;
      for (k = 0; k < pts.length; k++) if (km(pts[k], g) < SPOT_KM) n++;
      return 2 * n >= pts.length ? g : null;
    }
    var p = paths[i - 1], q = paths[i];
    if (!p || !q || v.st - p[0] > 6e5 || q[0] - v.et > 6e5 || km(p[1], q[1]) > 0.5) return null;
    return [(p[1][0] + q[1][0]) / 2, (p[1][1] + q[1][1]) / 2];
  }
  // The fewest stays that would have to go for all of a's to come before all of b's, or after.
  function handover(a, b) {
    var ev = a.map(function (t) { return [t, 0]; }).concat(b.map(function (t) { return [t, 1]; })).sort(function (x, y) { return x[0] - y[0]; });
    var best = Infinity;
    [0, 1].forEach(function (first) {
      var after = ev.filter(function (e) { return e[1] === first; }).length, before = 0;
      best = Math.min(best, after);
      ev.forEach(function (e) { if (e[1] === first) after--; else before++; best = Math.min(best, after + before); });
    });
    return best;
  }
  var by = {};
  V.forEach(function (v) {
    if (!v.ll || !(v.et > v.st)) return;
    var k = v.pid || v.ll.join();
    (by[k] = by[k] || []).push({ v: v, g: spot(v) });
  });
  Object.keys(by).forEach(function (k) {
    var A = by[k], ll = A[0].v.ll, L = A.filter(function (x) { return x.g; }), far = L.filter(function (x) { return km(x.g, ll) > MOVED_KM; });
    if (far.length < 3) return;
    var c = mid(far.map(function (x) { return x.g; })), near = far.filter(function (x) { return km(x.g, c) < SPOT_KM; });
    if (near.length < 3 || near.length < MOVED_SHARE * far.length || km(c, ll) <= MOVED_KM || nearAirport(ll)) return;
    var here = L.filter(function (x) { return km(x.g, ll) <= MOVED_KM; }).map(function (x) { return x.v.st; });
    if (handover(near.map(function (x) { return x.v.st; }), here) > Math.floor(MOVED_OFF * near.length)) return;
    // The old building's period: from the first of them to the last, and on to the stays that agree
    // with the place on either side (so the very first or last visits there go too).
    var t0 = Math.min.apply(null, near.map(function (x) { return x.v.st; })), t1 = Math.max.apply(null, near.map(function (x) { return x.v.st; }));
    var before = here.filter(function (t) { return t < t0; }), after = here.filter(function (t) { return t > t1; });
    t0 = before.length ? Math.max.apply(null, before) : -Infinity;
    t1 = after.length ? Math.min.apply(null, after) : Infinity;
    A.forEach(function (x) { if (x.v.st >= t0 && x.v.st <= t1 && !(x.g && km(x.g, x.v.ll) <= MOVED_KM) && km(c, x.v.ll) > MOVED_KM) x.v.fix = c; });
  });
}
// The stays among Timeline's segments (or iOS items), in order: {st, et, ll, type, pid}.
function visitsOf(segs) {
  var V = [];
  for (var i = 0; i < segs.length; i++) {
    var s = segs[i];
    if (!s || !s.visit) continue;
    var tc = s.visit.topCandidate || {}, st = parseTime(s.startTime), et = parseTime(s.endTime);
    V.push({ st: st ? st.ms : NaN, et: et ? et.ms : NaN, ll: parseLL(tc.placeLocation), type: tc.semanticType, pid: tc.placeId || tc.placeID });
  }
  return V;
}
// The fixed stays among V, and a lookup for a trip end at time ms and position ll: the fix of a moved
// stay that starts (end 1) or ends (end 0) within 10 minutes of it at the place's location, else null.
function movedEnds(V) {
  var F = V.filter(function (v) { return v.fix; });
  return function (ms, ll, end) {
    if (!ll) return null;
    for (var i = 0; i < F.length; i++) {
      var v = F[i];
      if (Math.abs((end ? v.st : v.et) - ms) <= 6e5 && km(ll, v.ll) < 0.2) return v.fix;
    }
    return null;
  };
}
// Adds a trip from Timeline, with its ends moved off a moved place (see movedPlaces); its distance is
// then measured along its trail between the new ends.
function addMoved(c, moved, type, st, et, meters, a, b, pts, ts) {
  var a2 = st && moved(st.ms, a, 0), b2 = et && moved(et.ms, b, 1), n = c.start.length;
  if (a2) a = a2;
  if (b2) b = b2;
  if (a2 || b2) meters = pathKm([a].concat(pts || [], [b])) * 1000;
  addActivity(c, type, st, et, meters, a, b, pts, ts);
  if ((a2 || b2) && c.start.length > n) c.est[n] |= JUMPS;
}
// A flight Timeline wrote with no distance and the same place at both ends (it only knows where you took off):
// it lands at the next stay, which starts when it ends. Google then often keeps a second, typeless trip
// between the same two places, timed after you had already landed; that one is left out.
var FLY_TYPE = /^(FLYING|IN_PLANE|IN_AIRPLANE)$/;
function fixedFlights(segs, V) {
  var out = {}, vi = 0, i, s, fl = [];
  for (i = 0; i < segs.length; i++) {
    s = segs[i];
    if (s.visit) { vi++; continue; }
    if (!s.activity) continue;
    var ac = s.activity, ty = ac.topCandidate && ac.topCandidate.type, nx = V[vi], et = parseTime(s.endTime);
    var aLL = parseLL(ac.start), bLL = parseLL(ac.end);
    if (!FLY_TYPE.test(ty || '') || ac.distanceMeters > 0 || !aLL || !bLL || km(aLL, bLL) > 1 || !nx || !nx.ll || !et || !(Math.abs(nx.st - et.ms) <= 72e5)) continue;
    var to = nx.fix || nx.ll;
    if (km(aLL, to) < 250) continue;
    out[i] = { ll: to, meters: km(aLL, to) * 1000 };
    fl.push({ a: aLL, b: to, t: et.ms });
  }
  return { at: out, dup: function (st, a, b) {
    if (!fl.length || !st || !a || !b || km(a, b) < 250) return false;
    for (var k = 0; k < fl.length; k++) if (st.ms >= fl[k].t - 36e5 && st.ms <= fl[k].t + 3 * 864e5 && km(a, fl[k].a) < 50 && km(b, fl[k].b) < 50) return true;
    return false;
  } };
}
function parseAndroid(o, c) {
  var segs = o.semanticSegments || [], i, s, paths = [];
  // Path points are stored in separate segments; index them by time so trips without a distance can use them.
  for (i = 0; i < segs.length; i++) {
    s = segs[i];
    if (s.timelinePath) for (var j = 0; j < s.timelinePath.length; j++) {
      var p = s.timelinePath[j], t = parseTime(p.time) || parseTime(s.startTime), ll = parseLL(p.point);
      if (t && ll && !badPoint(t.ms, ll)) paths.push([t.ms, ll, t.off]);
    }
  }
  paths.sort(function (x, y) { return x[0] - y[0]; });
  var V = visitsOf(segs), vi = 0;
  movedPlaces(V, paths);
  var moved = movedEnds(V), ff = fixedFlights(segs, V);
  for (i = 0; i < segs.length; i++) {
    s = segs[i];
    var st = parseTime(s.startTime), et = parseTime(s.endTime);
    if (s.visit) {
      var v = V[vi++];
      c.visit(st, et, v.fix || v.ll, v.type, '', v.pid, v.fix && v.ll);
    }
    if (!s.activity) continue;
    var a = s.activity, p = split(st && et ? between(paths, st.ms, et.ms) : null);
    var aLL = parseLL(a.start), bLL = parseLL(a.end), meters = a.distanceMeters, bad;
    if (ff.at[i]) { bLL = ff.at[i].ll; meters = ff.at[i].meters; }
    else if (ff.dup(st, aLL, bLL)) continue;
    if (st && (bad = badPoint(st.ms, aLL))) { aLL = bad.fix; meters = km(aLL, bLL) * 1000; }
    if (et && (bad = badPoint(et.ms, bLL))) { bLL = bad.fix; meters = km(aLL, bLL) * 1000; }
    addMoved(c, moved, a.topCandidate && a.topCandidate.type, st, et, meters, aLL, bLL, p.pts, p.ts);
  }
  pathTrips(segs, paths, c);
}
// Timeline sometimes keeps GPS points while moving but no trip for them (older data often has a
// day of driving as a few stays and nothing else). Points outside every trip and stay are joined
// into trips: a run ends at a gap of over 30 minutes, a jump of over 50 km, or a trip or stay.
// A run that gets at least 500 m from where it started becomes a trip with its type guessed from
// its speed (see runMode), marked with the PATH_TRIP and GUESSED bits in est.
var PATH_TRIP = 64;
// The type from how fast it went while moving (the average would count every stop on the way):
// the speed half the distance was covered at or above, so a long fast stretch outweighs a few
// slow legs at the ends. It is never below the overall average: 20 km in 30 minutes is no bike ride.
var RUN_BIKE_KMH = 45, RUN_FAST_KM = 2;
function runMode(run) {
  // Legs under a minute (a dense recording, a point every few seconds) are joined until they last one.
  var v = [], tot = 0, dist = 0, cd = 0, ch = 0;
  for (var j = 1; j < run.length; j++) {
    var h = (run[j][0] - run[j - 1][0]) / 36e5, d = km(run[j - 1][1], run[j][1]);
    dist += d; cd += d; ch += h;
    if (ch >= 1 / 60) { if (cd > 0.05) { v.push([cd / ch, cd]); tot += cd; } cd = 0; ch = 0; }
  }
  if (!v.length) return 'WALKING';
  v.sort(function (x, y) { return x[0] - y[0]; });
  var fast = v[v.length - 1][0], acc = 0;
  for (j = 0; j < v.length; j++) { acc += v[j][1]; if (acc >= tot / 2) { fast = v[j][0]; break; } }
  var hrs = (run[run.length - 1][0] - run[0][0]) / 36e5;
  if (hrs > 0) fast = Math.max(fast, dist / hrs);
  // Several km at over 45 km/h is no bike ride either, however slow the rest (a ride to the station
  // and the train after it, kept as one run): RUN_FAST_KM, and at least a fifth of the distance.
  var quick = 0;
  for (j = 0; j < v.length; j++) if (v[j][0] > RUN_BIKE_KMH) quick += v[j][1];
  if (quick >= RUN_FAST_KM && quick >= tot / 5) return 'CAR';
  return fast >= 30 ? 'CAR' : fast >= 10 ? 'CYCLING' : 'WALKING';
}
function pathTrips(segs, paths, c) {
  var spans = [], i, k = 0, M = 2 * 60000;
  for (i = 0; i < segs.length; i++) {
    var s = segs[i];
    if (!s.visit && !s.activity) continue;
    var st = parseTime(s.startTime), et = parseTime(s.endTime);
    if (st && et) spans.push([st.ms, et.ms]);
  }
  spans.sort(function (a, b) { return a[0] - b[0]; });
  // Covered: inside a trip or stay (with a little slack at the ends). k only moves forward, and
  // the furthest end so far catches spans nested in a longer one.
  var run = [], lastEnd = -Infinity;
  function covered(ms) {
    while (k < spans.length && spans[k][0] - M <= ms) { lastEnd = Math.max(lastEnd, spans[k][1]); k++; }
    return ms <= lastEnd + M;
  }
  function flush() {
    // Bad GPS jumps out first, so they neither make the trip nor decide its type (at a car's top speed, as the type isn't known yet).
    var n0 = run.length;
    if (run.length >= 3) run = jumpKeep(run.map(function (x) { return x[1]; }), run.map(function (x) { return x[0] / 1000; }), jumpCap('CAR')).map(function (k) { return run[k]; });
    if (run.length >= 2) {
      var a = run[0], b = run[run.length - 1], far = 0;
      for (var j = 1; j < run.length; j++) far = Math.max(far, km(a[1], run[j][1]));
      if (far >= 0.5) {
        var inner = run.slice(1, -1), before = c.start.length, off = a[2];
        c.add(runMode(run), { ms: a[0], off: off }, { ms: b[0], off: b[2] != null ? b[2] : off }, pathKm(run.map(function (x) { return x[1]; })), 1 | GUESSED, a[1], b[1],
          inner.map(function (x) { return x[1]; }), inner.map(function (x) { return x[0]; }));
        if (c.start.length > before) c.est[before] |= PATH_TRIP | (run.length < n0 ? JUMPS : 0);
      }
    }
    run = [];
  }
  for (i = 0; i < paths.length; i++) {
    var p = paths[i], prev = run[run.length - 1], kBefore = k;
    if (covered(p[0])) { flush(); continue; }
    // A trip or stay that started since the previous point splits the run.
    if (prev && (k > kBefore && spans[k - 1][0] > prev[0] || p[0] - prev[0] > 30 * 60000 || km(prev[1], p[1]) > 50)) flush();
    run.push(p);
  }
  flush();
}
function between(L, a, b) {
  var lo = 0, hi = L.length;
  while (lo < hi) { var mid = (lo + hi) >> 1; if (L[mid][0] < a) lo = mid + 1; else hi = mid; }
  var out = [];
  for (var i = lo; i < L.length && L[i][0] <= b; i++) out.push(L[i]);
  return out;
}

function parseIos(arr, c) {
  var paths = [], i, it;
  for (i = 0; i < arr.length; i++) {
    it = arr[i];
    var st0 = it && it.timelinePath && parseTime(it.startTime);
    if (st0) for (var j = 0; j < it.timelinePath.length; j++) {
      var p = it.timelinePath[j], ll = parseLL(p.point);
      if (ll) paths.push([st0.ms + (Number(p.durationMinutesOffsetFromStartTime) || 0) * 60000, ll]);
    }
  }
  paths.sort(function (x, y) { return x[0] - y[0]; });
  var V = visitsOf(arr), vi = 0;
  movedPlaces(V, paths);
  var moved = movedEnds(V);
  for (i = 0; i < arr.length; i++) {
    it = arr[i];
    if (!it) continue;
    var st = parseTime(it.startTime), et = parseTime(it.endTime);
    if (it.visit) {
      var v = V[vi++];
      c.visit(st, et, v.fix || v.ll, v.type, '', v.pid, v.fix && v.ll);
    }
    if (!it.activity) continue;
    var a = it.activity, p = split(st && et ? between(paths, st.ms, et.ms) : null);
    addMoved(c, moved, a.topCandidate && a.topCandidate.type, st, et, a.distanceMeters, parseLL(a.start), parseLL(a.end), p.pts, p.ts);
  }
}

function parseSemantic(o, c) {
  var objs = o.timelineObjects || [];
  for (var i = 0; i < objs.length; i++) {
    var v = objs[i].placeVisit;
    if (v) {
      var vd = v.duration || {}, loc = v.location || {};
      c.visit(parseTime(vd.startTimestamp || vd.startTimestampMs), parseTime(vd.endTimestamp || vd.endTimestampMs),
        parseLL(loc) || parseLL(v.centerLatE7 != null ? { latE7: v.centerLatE7, lngE7: v.centerLngE7 } : null), loc.semanticType, loc.name, loc.placeId);
    }
    var a = objs[i].activitySegment;
    if (!a) continue;
    var d = a.duration || {}, pts = [], j, w;
    w = (a.waypointPath && a.waypointPath.waypoints) || [];
    for (j = 0; j < w.length; j++) pts.push(parseLL(w[j]));
    // Prefer the recorded raw path when it is more detailed than the waypoints.
    var raw = ((a.simplifiedRawPath && a.simplifiedRawPath.points) || []).map(parseLL).filter(Boolean);
    pts = pts.filter(Boolean);
    if (raw.length > pts.length) pts = raw;
    var meters = a.distance != null ? a.distance : (a.waypointPath && a.waypointPath.distanceMeters);
    var type = a.activityType || (a.activities && a.activities[0] && a.activities[0].activityType);
    addActivity(c, type, parseTime(d.startTimestamp || d.startTimestampMs), parseTime(d.endTimestamp || d.endTimestampMs),
      meters, parseLL(a.startLocation), parseLL(a.endLocation), pts);
  }
}

// Records.json has raw points only, so trips are rebuilt: consecutive points
// with the same transport mode form a trip, and a long fast jump between
// two points (no data while in the air) counts as a flight.
// Every usable point is also kept in a compact track (time, position, phone), which
// later gives the trips from Timeline exports their full GPS track (see withTrack).
function RecordTrips(c) { this.c = c; this.prev = null; this.cur = null; this.tt = []; this.tll = []; this.tdev = []; }
RecordTrips.prototype.point = function (ll, t, mode, dev) {
  if (!ll || !t) return;
  this.tt.push(t.ms); this.tll.push(ll[0], ll[1]); this.tdev.push(dev | 0);
  var p = this.prev;
  this.prev = { ll: ll, t: t };
  if (!p || t.ms <= p.t.ms) return;
  var d = km(p.ll, ll), h = (t.ms - p.t.ms) / 36e5;
  if (d > 150 && h < 20 && d / h > 180) { this.flush(); this.c.add('FLYING', p.t, t, d, 2, p.ll, ll, null); return; }
  if (h > 0.5) { this.flush(); return; }
  var cur = this.cur;
  if (mode === 'UNKNOWN') { if (!cur || d < 0.1) return; mode = cur.mode; }
  if (!cur || cur.mode !== mode) { this.flush(); this.cur = cur = { mode: mode, st: p.t, a: p.ll, d: 0, pts: [], ts: [] }; }
  cur.d += d; cur.et = t; cur.b = ll; cur.pts.push(ll); cur.ts.push(t.ms);
};
RecordTrips.prototype.flush = function () {
  var cur = this.cur;
  if (cur && cur.mode !== 'UNKNOWN' && cur.d > 0.05) this.c.add(cur.mode, cur.st, cur.et, cur.d, 1, cur.a, cur.b, cur.pts.slice(0, -1), cur.ts.slice(0, -1));
  this.cur = null;
};
function recordMode(L) {
  var a = L.activity && L.activity[0] && L.activity[0].activity, best = null;
  if (!a) return 'UNKNOWN';
  for (var k = 0; k < a.length; k++) if (!best || a[k].confidence > best.confidence) best = a[k];
  return best ? normMode(best.type) : 'UNKNOWN';
}
// Fixes worse than this (mostly cell towers, often kilometres off) are left out.
var MAX_ACCURACY = 200;
function addRecord(L, rt) {
  if (L.accuracy > MAX_ACCURACY) return;
  rt.point(e7(L.latitudeE7, L.longitudeE7), parseTime(L.timestamp != null ? L.timestamp : L.timestampMs), recordMode(L), L.deviceTag);
}
// The track in time order (a file is almost always in order already).
RecordTrips.prototype.track = function () {
  var n = this.tt.length, t = this.tt, ord = null, i;
  for (i = 1; i < n; i++) if (t[i] < t[i - 1]) break;
  if (i < n) ord = Array.from({ length: n }, function (_, k) { return k; }).sort(function (a, b) { return t[a] - t[b]; });
  var T = new Float64Array(n), LL = new Float32Array(2 * n), DV = new Int32Array(n);
  for (i = 0; i < n; i++) {
    var k = ord ? ord[i] : i;
    T[i] = t[k]; LL[2 * i] = this.tll[2 * k]; LL[2 * i + 1] = this.tll[2 * k + 1]; DV[i] = this.tdev[k];
  }
  return { t: T, ll: LL, dev: DV };
};
function finishRecords(c, rt) {
  rt.flush();
  var r = finish(c, SRC.records);
  r.track = rt.track();
  return r;
}
function parseRecords(o, c) {
  var locs = o.locations || [], rt = new RecordTrips(c);
  for (var i = 0; i < locs.length; i++) addRecord(locs[i], rt);
  return rt;
}

// ---------- Records GPS under Timeline trips ----------
// Timeline exports keep a point every few minutes; Records.json keeps one about every minute,
// from the same phone. withTrack gives each Timeline trip the Records points recorded during it,
// so its line and the heatmap follow the real route. Marked with the RECORDS_GPS bit in est.
var RECORDS_GPS = 32;
// Several tracks (one per Records file) as one, in time order; a point loaded twice is kept once.
function mergeTracks(list) {
  list = list.filter(function (x) { return x && x.t && x.t.length; });
  if (!list.length) return null;
  if (list.length === 1) return list[0];
  list.sort(function (a, b) { return a.t[0] - b.t[0]; });
  var n = 0, i, j, sorted = true;
  for (i = 0; i < list.length; i++) { n += list[i].t.length; if (i && list[i].t[0] < list[i - 1].t[list[i - 1].t.length - 1]) sorted = false; }
  var t = new Float64Array(n), ll = new Float32Array(2 * n), dev = new Int32Array(n), w = 0;
  for (i = 0; i < list.length; i++) {
    t.set(list[i].t, w); ll.set(list[i].ll, 2 * w); dev.set(list[i].dev, w); w += list[i].t.length;
  }
  var ord = null;
  if (!sorted) ord = Uint32Array.from(Array.from({ length: n }, function (_, k) { return k; }).sort(function (a, b) { return t[a] - t[b]; }));
  var T = new Float64Array(n), LL = new Float32Array(2 * n), DV = new Int32Array(n);
  for (i = 0, j = 0; i < n; i++) {
    var k = ord ? ord[i] : i;
    if (j && t[k] === T[j - 1]) continue;
    T[j] = t[k]; LL[2 * j] = ll[2 * k]; LL[2 * j + 1] = ll[2 * k + 1]; DV[j] = dev[k]; j++;
  }
  return { t: T.slice(0, j), ll: LL.slice(0, 2 * j), dev: DV.slice(0, j) };
}
function firstAt(t, ms) {
  var lo = 0, hi = t.length;
  while (lo < hi) { var mid = (lo + hi) >> 1; if (t[mid] < ms) lo = mid + 1; else hi = mid; }
  return lo;
}
// The Records points for trip i of R: from one phone only (the one whose points match the
// trip's own trail, which Timeline took from that phone), without single stray jumps.
function trackFor(R, T, i, mode) {
  var lo = firstAt(T.t, R.start[i]), hi = firstAt(T.t, R.end[i] + 1), k, j;
  if (hi - lo < 3) return null;
  var count = {}, devs = [];
  for (k = lo; k < hi; k++) { if (!count[T.dev[k]]) { count[T.dev[k]] = 0; devs.push(T.dev[k]); } count[T.dev[k]]++; }
  var dev = devs[0];
  if (devs.length > 1) {
    var own = [[R.from[2 * i], R.from[2 * i + 1]], [R.to[2 * i], R.to[2 * i + 1]]], score = {}, best = -1;
    for (j = R.pathOff[i]; j < R.pathOff[i + 1]; j++) own.push([R.pathPts[2 * j], R.pathPts[2 * j + 1]]);
    for (k = lo; k < hi; k++) {
      var p = [T.ll[2 * k], T.ll[2 * k + 1]];
      for (j = 0; j < own.length; j++) if (km(p, own[j]) < 0.05) { score[T.dev[k]] = (score[T.dev[k]] || 0) + 1; break; }
    }
    devs.forEach(function (d) {
      var s = (score[d] || 0) * 1e6 + count[d];
      if (s > best) { best = s; dev = d; }
    });
  }
  var pts = [], ts = [];
  for (k = lo; k < hi; k++) if (T.dev[k] === dev) { pts.push([T.ll[2 * k], T.ll[2 * k + 1]]); ts.push(T.t[k]); }
  // A point far off the line that the next point comes straight back from is a bad fix.
  var cap = Math.max(30, 1.5 * (MAX_KMH[mode] || 200)), keep = [pts[0]], kt = [ts[0]];
  for (k = 1; k < pts.length; k++) {
    var a = keep[keep.length - 1], h1 = (ts[k] - kt[kt.length - 1]) / 36e5, d1 = km(a, pts[k]);
    if (k + 1 < pts.length && d1 > 1 && (h1 <= 0 || d1 / h1 > cap)) {
      var h2 = (ts[k + 1] - ts[k]) / 36e5, d2 = km(pts[k], pts[k + 1]);
      if ((h2 <= 0 || d2 / h2 > cap) && km(a, pts[k + 1]) < d1) continue;
    }
    keep.push(pts[k]); kt.push(ts[k]);
  }
  return keep.length >= 3 ? { pts: keep, ts: kt } : null;
}
// R with the trips from Timeline exports re-drawn on the Records track T. The distance is
// measured along the track too (smoothed to 25 m, so GPS jitter adds nothing) when it covers the whole trip (no gap over 15 minutes, and
// within 10 minutes of both ends); Timeline's own distance is kept in orig.
function withTrack(R, T) {
  if (!T || !T.t.length) return R;
  var n = R.start.length, paths = new Array(n), any = false, i, mode;
  var est = Uint8Array.from(R.est), kmv = Float32Array.from(R.km), orig = Float32Array.from(R.orig);
  for (i = 0; i < n; i++) {
    var s = R.srcs ? R.srcs[i] : R.src;
    mode = MODES[R.mode[i]];
    if (isPointsSrc(s) || s === SRC.strava || s === SRC.sim || est[i] & (RECORDS_GPS | STRAVA) || mode === 'FLYING') continue;
    var tr = trackFor(R, T, i, mode);
    if (!tr || tr.pts.length <= R.pathOff[i + 1] - R.pathOff[i]) continue;
    var a = [R.from[2 * i], R.from[2 * i + 1]], b = [R.to[2 * i], R.to[2 * i + 1]], dur = (R.end[i] - R.start[i]) / 1000;
    var trail = [], times = [];
    if (isFinite(a[0])) { trail.push(a); times.push(0); }
    tr.pts.forEach(function (p, k) { trail.push(p); times.push((tr.ts[k] - R.start[i]) / 1000); });
    if (isFinite(b[0])) { trail.push(b); times.push(dur); }
    var keep = simplify(trail, 6);
    paths[i] = { pts: keep.map(function (k) { return trail[k]; }), t: keep.map(function (k) { return times[k]; }) };
    est[i] |= RECORDS_GPS; any = true;
    var gap = Math.max(tr.ts[0] - R.start[i], R.end[i] - tr.ts[tr.ts.length - 1]), inner = 0;
    for (var k = 1; k < tr.ts.length; k++) inner = Math.max(inner, tr.ts[k] - tr.ts[k - 1]);
    if (gap > 10 * 60000 || inner > 15 * 60000 || mode === 'UNKNOWN') continue;
    var d = pathKm(simplify(trail, 25).map(function (k) { return trail[k]; })), hours = dur / 3600;
    if (!(d > 0) || (hours > 0 && d / hours > (MAX_KMH[mode] || 200))) continue;
    if (!(est[i] & FIXED)) orig[i] = (est[i] & 3) === 0 ? kmv[i] : 0;
    kmv[i] = d; est[i] = (est[i] & ~3) | 1;
  }
  if (!any) return R;
  var O = {}, w = 0, np = 0;
  Object.keys(R).forEach(function (key) { O[key] = R[key]; });
  for (i = 0; i < n; i++) np += paths[i] ? paths[i].pts.length : R.pathOff[i + 1] - R.pathOff[i];
  O.pathPts = new Float32Array(2 * np); O.pathT = new Float32Array(np); O.pathOff = new Uint32Array(n + 1);
  for (i = 0; i < n; i++) {
    if (paths[i]) for (var q = 0; q < paths[i].pts.length; q++, w++) { O.pathPts[2 * w] = paths[i].pts[q][0]; O.pathPts[2 * w + 1] = paths[i].pts[q][1]; O.pathT[w] = paths[i].t[q]; }
    else for (q = R.pathOff[i]; q < R.pathOff[i + 1]; q++, w++) { O.pathPts[2 * w] = R.pathPts[2 * q]; O.pathPts[2 * w + 1] = R.pathPts[2 * q + 1]; O.pathT[w] = R.pathT[q]; }
    O.pathOff[i + 1] = w;
  }
  O.est = est; O.km = kmv; O.orig = orig;
  return O;
}

// Source codes, highest priority first when the same day appears in several exports.
// Strava activities don't compete per day; they replace the Timeline trips they cover (see withStrava).
// Simulated trips (an on-device-format file with "simulated": true at the top) don't compete per day
// either; they replace whatever overlaps them in time (see merge).
var SRC = { device: 0, ios: 1, semantic: 2, records: 3, dawarich: 4, gps: 5, sim: 8, strava: 9 };
// Exports of raw GPS points, whose trips and stays are worked out from them.
function isPointsSrc(s) { return s === SRC.records || s === SRC.dawarich || s === SRC.gps; }
var KIND_LABEL = ['Timeline.json (on-device)', 'iPhone Timeline export', 'Takeout Semantic Location History', 'Takeout Records.json'];
KIND_LABEL[SRC.dawarich] = 'Dawarich';
KIND_LABEL[SRC.gps] = 'GPS tracks';
KIND_LABEL[SRC.strava] = 'Strava';
KIND_LABEL[SRC.sim] = 'Simulated trips';
var MODES = Object.keys(MODE_ALIASES);
var MODE_IDX = {};
MODES.forEach(function (m, i) { MODE_IDX[m] = i; });

// A guessed flight next to a flight Timeline already recorded (same airport, within
// a few hours) is the same journey seen twice: keep only the recorded one.
function dropDuplicateFlights(c) {
  var real = [], drop = {}, i, j, any = false;
  for (i = 0; i < c.mode.length; i++) if (c.mode[i] === 'FLYING' && !(c.est[i] & GUESSED)) real.push(i);
  for (i = 0; i < c.mode.length; i++) {
    if (c.mode[i] !== 'FLYING' || !(c.est[i] & GUESSED)) continue;
    for (j = 0; j < real.length; j++) {
      var r = real[j];
      if (Math.abs(c.start[r] - c.start[i]) > 6 * 36e5) continue;
      var a = [c.from[2 * i], c.from[2 * i + 1]], b = [c.from[2 * r], c.from[2 * r + 1]];
      if (km(a, b) < 100) { drop[i] = true; any = true; break; }
    }
  }
  if (!any) return c;
  var o = new Collector();
  ['vs', 've', 'vday', 'voff', 'vll', 'vtype', 'vname', 'vpid', 'vgoog'].forEach(function (k) { o[k] = c[k]; });
  for (i = 0; i < c.mode.length; i++) {
    if (drop[i]) continue;
    o.start.push(c.start[i]); o.end.push(c.end[i]); o.day.push(c.day[i]); o.mode.push(c.mode[i]); o.km.push(c.km[i]); o.est.push(c.est[i]); o.off.push(c.off[i]); o.orig.push(c.orig[i]);
    o.from.push(c.from[2 * i], c.from[2 * i + 1]); o.to.push(c.to[2 * i], c.to[2 * i + 1]);
    for (j = c.pathOff[i]; j < c.pathOff[i + 1]; j++) { o.pathPts.push(c.pathPts[2 * j], c.pathPts[2 * j + 1]); o.pathT.push(c.pathT[j]); }
    o.pathOff.push(o.pathPts.length / 2);
  }
  return o;
}
function finish(c, src) {
  c = dropDuplicateFlights(c);
  return {
    src: src, kind: KIND_LABEL[src],
    start: Float64Array.from(c.start), end: Float64Array.from(c.end), day: Int32Array.from(c.day),
    mode: Uint8Array.from(c.mode.map(function (m) { return MODE_IDX[m]; })),
    km: Float32Array.from(c.km), est: Uint8Array.from(c.est), off: Int16Array.from(c.off), orig: Float32Array.from(c.orig),
    from: Float32Array.from(c.from), to: Float32Array.from(c.to),
    pathPts: Float32Array.from(c.pathPts), pathT: Float32Array.from(c.pathT), pathOff: Uint32Array.from(c.pathOff),
    vs: Float64Array.from(c.vs), ve: Float64Array.from(c.ve), vday: Int32Array.from(c.vday), voff: Int16Array.from(c.voff),
    vll: Float32Array.from(c.vll), vtype: Uint8Array.from(c.vtype), vname: c.vname, vpid: c.vpid,
    vgoog: c.vgoog.some(isFinite) ? Float32Array.from(c.vgoog) : null
  };
}
var NOT_TIMELINE = "This file doesn’t look like location data that can be loaded. Pick Timeline.json from your phone, Records.json or Semantic Location History from Google Takeout, a Dawarich or Strava export, or GPX, KML, GeoJSON, TCX or FIT files.";
function parseTimeline(o) {
  var c = new Collector(), src;
  if (Array.isArray(o)) { src = SRC.ios; parseIos(o, c); }
  else if (o && o.semanticSegments) { src = o.simulated === true ? SRC.sim : SRC.device; parseAndroid(o, c); }
  else if (o && o.locations) return finishRecords(c, parseRecords(o, c));
  else if (o && o.timelineObjects) { src = SRC.semantic; parseSemantic(o, c); }
  else throw new Error(NOT_TIMELINE);
  return finish(c, src);
}

// What kind of file is this, judging by its first few KB (so huge unrelated
// Takeout files such as "Timeline Edits.json" are skipped without reading them).
function sniff(head) {
  if (/^\s*\[/.test(head)) return 'ios';
  if (/"semanticSegments"\s*:/.test(head)) return 'device';
  if (/"timelineObjects"\s*:/.test(head)) return 'semantic';
  if (/^\s*\{\s*"locations"\s*:/.test(head)) return 'records';
  return null;
}

// Records.json can be several hundred MB, too big to load as one string.
// Read it as a stream and parse one location entry at a time.
function parseRecordsStream(file, onProgress) {
  var c = new Collector(), rt = new RecordTrips(c);
  return streamText(file.stream(), file.size, jsonItems(function (o) { addRecord(o, rt); }), onProgress)
    .then(function () { return finishRecords(c, rt); });
}
// Feeds the text of a byte stream to onText piece by piece (total bytes for the progress).
function streamText(stream, total, onText, onProgress) {
  var reader = stream.getReader(), dec = new TextDecoder(), got = 0, shown = -1;
  return (function pump() {
    return reader.read().then(function (r) {
      if (r.done) { onText(dec.decode(), true); return; }
      got += r.value.byteLength;
      onText(dec.decode(r.value, { stream: true }));
      var pc = total ? Math.min(99, Math.floor(got / total * 100)) : 0;
      if (onProgress && pc !== shown) { shown = pc; onProgress(pc / 100); }
      return pump();
    });
  })();
}
// A text handler for streamText that parses each object in the list one level down in the
// top-level object ({"locations": [{…}, …]}, {"type": "FeatureCollection", "features": [{…}, …]})
// and hands it to onItem, without ever holding the whole file.
function jsonItems(onItem) {
  var buf = '', pos = 0, depth = 0, inStr = false, esc = false, start = -1;
  return function (text) {
    buf += text;
    for (var i = pos, n = buf.length; i < n; i++) {
      var ch = buf.charCodeAt(i);
      if (inStr) { if (esc) esc = false; else if (ch === 92) esc = true; else if (ch === 34) inStr = false; continue; }
      if (ch === 34) inStr = true;
      else if (ch === 123 || ch === 91) { depth++; if (depth === 3 && ch === 123) start = i; }
      else if (ch === 125 || ch === 93) {
        depth--;
        if (depth === 2 && ch === 125 && start >= 0) {
          try { onItem(JSON.parse(buf.slice(start, i + 1))); } catch (e) { /* skip a damaged entry */ }
          start = -1;
        }
      }
    }
    if (start >= 0) { buf = buf.slice(start); start = 0; pos = buf.length; } else { buf = ''; pos = 0; }
  };
}
// A text handler for streamText that parses one JSON object per line (JSON Lines).
function jsonLines(onItem) {
  var buf = '';
  function line(l) { l = l.trim(); if (l) try { onItem(JSON.parse(l)); } catch (e) { /* skip a damaged line */ } }
  return function (text, end) {
    buf += text;
    if (end) { buf.split('\n').forEach(line); buf = ''; return; }
    var k = buf.lastIndexOf('\n');
    if (k < 0) return;
    buf.slice(0, k).split('\n').forEach(line);
    buf = buf.slice(k + 1);
  };
}

// ---------- Strava ----------
// Strava's account export is a ZIP with activities.csv (one row per activity, with its
// type and file name) and an activities/ folder holding each recording as .gpx, .tcx or
// .fit, often gzipped. Single activity files work too. Every activity with GPS becomes a
// trip marked with the STRAVA bit in est; its track is thinned for the map, but the
// distance is measured on the full track.
var STRAVA = 16;
var NO_STRAVA = 'No Strava activities with GPS were found in this file.';
function isStravaName(name) { return /\.(zip|gpx|tcx|fit)(\.gz)?$/i.test(name); }

// Strava's sports. Each one belongs to a transport mode (its parent in the filters and the
// colour on the map) and is kept on the trip as its index in SPORTS (0 = none). They are
// matched by their English names and common translations, in this order, so the more
// specific names (E-Mountain Bike Ride, Trail Run…) are tried before the general ones.
// Saved trips store the index, so new sports go at the end.
var SPORTS = [null,
  ['emtb', 'E-mountain bike', 'CYCLING', /e-?mountain|e-?mtb/],
  ['mtb', 'Mountain bike', 'CYCLING', /mountain|mtb|vtt|ciclismo de monta|bicicleta de monta/],
  ['ebike', 'E-bike', 'CYCLING', /e-?bike|elektr|électrique|eléctrica|elettrica/],
  ['gravel', 'Gravel ride', 'CYCLING', /gravel/],
  ['velomobile', 'Velomobile', 'CYCLING', /velomobil/],
  ['handcycle', 'Handcycle', 'CYCLING', /handcycl|handbike/],
  ['ride', 'Ride', 'CYCLING', /ride|bik|cycl|fiets|bici|v[ée]lo|rad/],
  ['trailrun', 'Trail run', 'RUNNING', /trail|carrera por monta/],
  ['run', 'Run', 'RUNNING', /\brun|hardloop|carrera|course|lauf|corsa|corrida/],
  ['rollerski', 'Roller ski', 'OTHER', /roller.?ski|rollski|skiroll/],
  ['backcountry', 'Backcountry ski', 'SKIING', /backcountry|skitour|ski de rando|randonnée à ski|travesía|alpinisme/],
  ['nordic', 'Nordic ski', 'SKIING', /nordic|cross.?country|langlauf|fondo|nordique|de fond|nórdico|langlaufen/],
  ['snowboard', 'Snowboard', 'SKIING', /snowboard/],
  ['snowshoe', 'Snowshoe', 'SKIING', /snowshoe|schneeschuh|raquette|sneeuwschoen|raquetas/],
  ['iceskate', 'Ice skate', 'SKIING', /ice.?skat|eislauf|schaats|patinaje sobre hielo|patin à glace/],
  ['alpine', 'Alpine ski', 'SKIING', /ski|esqu[ií]/],
  ['wheelchair', 'Wheelchair', 'WALKING', /wheelchair|rollstuhl|rolstoel|fauteuil|silla de ruedas/],
  ['hike', 'Hike', 'WALKING', /hik|wanderung|senderismo|randonn|escursion|caminhada/],
  ['walk', 'Walk', 'WALKING', /walk|wandel|spazier|camin|marche|passeggiat/],
  ['kayak', 'Kayaking', 'BOAT', /kayak|kajak/],
  ['canoe', 'Canoeing', 'BOAT', /cano|kano/],
  ['sup', 'Stand-up paddle', 'BOAT', /stand.?up|paddl|\bsup\b/],
  ['row', 'Rowing', 'BOAT', /row|roei|remo|aviron|ruder|rudern/],
  ['kitesurf', 'Kitesurf', 'BOAT', /kite/],
  ['windsurf', 'Windsurf', 'BOAT', /windsurf/],
  ['surf', 'Surfing', 'BOAT', /surf/],
  ['sail', 'Sailing', 'BOAT', /sail|zeil|segel|vela\b|voile/],
  ['swim', 'Swim', 'BOAT', /swim|zwem|schwimm|nataci|nuoto|natação|nage/],
  ['skateboard', 'Skateboard', 'OTHER', /skateboard/],
  ['inline', 'Inline skate', 'OTHER', /inline|skeeler|skat/],
  ['golf', 'Golf', 'OTHER', /golf/],
  ['climb', 'Climbing', 'OTHER', /climb|klett|klim|escalad|arrampic/],
  ['workout', 'Workout', 'OTHER', /workout|training|crossfit|hiit|weight|yoga|pilates|ellipti|stair|entrenamiento|entraînement/]
];
// Strava's GPX files give the type as a number, FIT files as their own number.
var GPX_TYPE = { 1: 'Ride', 4: 'Hike', 9: 'Run', 10: 'Walk', 18: 'Ride' };
var FIT_SPORT = { 1: 'Run', 2: 'Ride', 5: 'Swim', 11: 'Walk', 12: 'Nordic Ski', 13: 'Alpine Ski', 14: 'Snowboard', 15: 'Rowing', 17: 'Hike',
  21: 'E-Bike Ride', 30: 'Inline Skate', 31: 'Rock Climbing', 32: 'Sail', 33: 'Ice Skate', 35: 'Snowshoe', 37: 'Stand Up Paddling',
  38: 'Surfing', 41: 'Kayaking', 43: 'Windsurf', 44: 'Kitesurf' };
// Activity type → { mode, sport }. mode null means skip (virtual rides happen on a map that
// isn't the world); a type that matches no sport keeps sport 0 and a mode guessed from speed.
function stravaSport(t) {
  var s = String(t == null ? '' : t).trim().toLowerCase();
  if (/^\d+$/.test(s)) { if (s === '17') return { mode: null, sport: 0 }; s = (GPX_TYPE[s] || '').toLowerCase(); }
  if (!s) return { mode: 'UNKNOWN', sport: 0 };
  if (/virtu/.test(s)) return { mode: null, sport: 0 };
  for (var k = 1; k < SPORTS.length; k++) if (SPORTS[k][3].test(s)) return { mode: SPORTS[k][2], sport: k };
  return { mode: normMode(s), sport: 0 };
}

function gunzip(buf) {
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
function maybeGunzip(name, buf) { return /\.gz$/i.test(name) ? gunzip(buf) : Promise.resolve(buf); }

// GPX and TCX are small enough XML to read with patterns (Web Workers have no DOMParser).
function attr(s, name) { var m = new RegExp('\\b' + name + '\\s*=\\s*["\']([^"\']+)').exec(s); return m ? parseFloat(m[1]) : NaN; }
function tag(s, name) { var m = new RegExp('<(?:\\w+:)?' + name + '\\b[^>]*>([^<]*)<').exec(s); return m ? m[1].trim() : ''; }
function xmlText(s) {
  return s.replace(/^<!\[CDATA\[|\]\]>$/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&amp;/g, '&').trim();
}
function readGpx(txt) {
  var re = /<trkpt\b([^>]*)>([\s\S]*?)<\/trkpt>/g, m, pts = [], ts = [], hr = { t: [], v: [] };
  while ((m = re.exec(txt))) {
    var lat = attr(m[1], 'lat'), lng = attr(m[1], 'lon'), t = parseTime(tag(m[2], 'time'));
    if (t && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 && (lat || lng)) { pts.push([lat, lng]); ts.push(t.ms); }
    // Heart rate from the Garmin extension (<gpxtpx:hr>), as Strava writes it.
    var b = t && /<(?:\w+:)?hr>/.test(m[2]) ? parseFloat(tag(m[2], 'hr')) : NaN;
    if (b > 0 && b < 255) { hr.t.push(t.ms); hr.v.push(b); }
  }
  var trk = /<trk\b[^>]*>([\s\S]*?)<trkseg/.exec(txt);
  return { type: tag(txt, 'type'), name: trk ? xmlText(tag(trk[1], 'name')) : '', pts: pts, ts: ts, hr: hr, app: gpxApp(txt.slice(0, 2000)) };
}
function readTcx(txt) {
  var re = /<Trackpoint\b[^>]*>([\s\S]*?)<\/Trackpoint>/g, m, pts = [], ts = [], hr = { t: [], v: [] }, sp = /<Activity\b[^>]*Sport\s*=\s*"([^"]*)"/.exec(txt);
  while ((m = re.exec(txt))) {
    var lat = parseFloat(tag(m[1], 'LatitudeDegrees')), lng = parseFloat(tag(m[1], 'LongitudeDegrees')), t = parseTime(tag(m[1], 'Time'));
    if (t && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 && (lat || lng)) { pts.push([lat, lng]); ts.push(t.ms); }
    var h = /<HeartRateBpm\b[^>]*>\s*<(?:\w+:)?Value>\s*([\d.]+)/.exec(m[1]), b = h ? parseFloat(h[1]) : NaN;
    if (t && b > 0 && b < 255) { hr.t.push(t.ms); hr.v.push(b); }
  }
  var cr = /<(Creator|Author)\b[^>]*>[\s\S]*?<Name>([^<]*)</.exec(txt);
  return { type: sp ? sp[1] : '', pts: pts, ts: ts, hr: hr, app: cr ? appOf(cr[2]) : '' };
}
// FIT is Garmin's binary format. Only the record messages (time, position and heart rate) and the
// sport are read; everything else is skipped by the sizes its definitions give.
var FIT_EPOCH = 631065600000;
function readFit(buf) {
  var v = new DataView(buf), hs = v.getUint8(0), end = Math.min(buf.byteLength, hs + v.getUint32(4, true)), p = hs;
  if (buf.byteLength < 14 || String.fromCharCode(v.getUint8(8), v.getUint8(9), v.getUint8(10), v.getUint8(11)) !== '.FIT') throw new Error(NOT_FIT);
  var defs = {}, lastTs = 0, pts = [], ts = [], hr = { t: [], v: [] }, sport = null, subSport = null, virtual = false, maker = null;
  while (p < end) {
    var h = v.getUint8(p++), local, d, ct = null;
    if (h & 0x80) { local = (h >> 5) & 3; var o = h & 0x1f; ct = (lastTs & ~0x1f) + o; if (o < (lastTs & 0x1f)) ct += 0x20; }
    else if (h & 0x40) {
      var le = v.getUint8(p + 1) === 0, gnum = v.getUint16(p + 2, le), nf = v.getUint8(p + 4), fields = [], size = 0;
      p += 5;
      for (var f = 0; f < nf; f++, p += 3) { fields.push([v.getUint8(p), v.getUint8(p + 1), size]); size += v.getUint8(p + 1); }
      if (h & 0x20) { var nd = v.getUint8(p++); for (f = 0; f < nd; f++, p += 3) size += v.getUint8(p + 1); }
      defs[h & 0x0f] = { le: le, g: gnum, fields: fields, size: size };
      continue;
    } else local = h & 0x0f;
    d = defs[local];
    if (!d || p + d.size > buf.byteLength) break;
    var rec = {};
    for (var k = 0; k < d.fields.length; k++) {
      var fd = d.fields[k], at = p + fd[2];
      if (fd[1] === 4) rec[fd[0]] = fd[0] === 0 || fd[0] === 1 ? v.getInt32(at, d.le) : v.getUint32(at, d.le);
      else if (fd[1] === 1) rec[fd[0]] = v.getUint8(at);
      else if (fd[1] === 2 && d.g === 0) rec[fd[0]] = v.getUint16(at, d.le);
    }
    p += d.size;
    if (rec[253] != null) lastTs = rec[253];
    if (d.g === 20) {
      var t = rec[253] != null ? rec[253] : ct, la = rec[0], lo = rec[1];
      if (t != null && la != null && lo != null && la !== 0x7fffffff && lo !== 0x7fffffff && (la || lo)) {
        pts.push([la * 180 / 2147483648, lo * 180 / 2147483648]); ts.push(FIT_EPOCH + t * 1000);
      }
      // Field 3 is the heart rate (255 when there is none).
      if (t != null && rec[3] > 0 && rec[3] < 255) { hr.t.push(FIT_EPOCH + t * 1000); hr.v.push(rec[3]); }
    } else if (d.g === 0) {
      // File id: field 1 is who made the device or app.
      if (maker == null && rec[1] != null) maker = rec[1];
    } else if (d.g === 18 || d.g === 12) {
      var sp = rec[d.g === 18 ? 5 : 0], sub = rec[d.g === 18 ? 6 : 1];
      if (sp != null && sp !== 255 && sport == null) { sport = sp; subSport = sub; }
      if (sub === 58 || sub === 6) virtual = true;
    }
  }
  // Mountain bike and trail run are cycling and running with a sub-sport.
  var name = sport === 2 && subSport === 8 ? 'Mountain Bike Ride' : sport === 1 && subSport === 3 ? 'Trail Run' : FIT_SPORT[sport] || '';
  return { type: virtual ? 'virtual' : name, sport: sport, subSport: subSport, pts: pts, ts: ts, hr: hr, app: FIT_MAKER[maker] || '' };
}
function readActivity(name, buf) {
  var n = name.replace(/\.gz$/i, '');
  if (/\.fit$/i.test(n)) return readFit(buf);
  var txt = new TextDecoder().decode(buf);
  return /\.tcx$/i.test(n) ? readTcx(txt.trim()) : readGpx(txt);
}

// Douglas–Peucker on a local flat projection; tol is in metres.
function simplify(pts, tol) {
  var n = pts.length;
  if (n < 3) return pts.map(function (_, i) { return i; });
  var keep = new Uint8Array(n), stack = [[0, n - 1]], r = Math.PI / 180, kx = Math.cos(pts[0][0] * r) * 111320, ky = 110540, t2 = tol * tol;
  keep[0] = keep[n - 1] = 1;
  while (stack.length) {
    var s = stack.pop(), a = s[0], b = s[1], ax = pts[a][1] * kx, ay = pts[a][0] * ky, dx = pts[b][1] * kx - ax, dy = pts[b][0] * ky - ay, L = dx * dx + dy * dy, best = 0, bi = -1;
    for (var i = a + 1; i < b; i++) {
      var px = pts[i][1] * kx - ax, py = pts[i][0] * ky - ay, u = L ? Math.max(0, Math.min(1, (px * dx + py * dy) / L)) : 0;
      var ex = px - u * dx, ey = py - u * dy, e2 = ex * ex + ey * ey;
      if (e2 > best) { best = e2; bi = i; }
    }
    if (bi >= 0 && best > t2) { keep[bi] = 1; stack.push([a, bi], [bi, b]); }
  }
  var out = [];
  for (i = 0; i < n; i++) if (keep[i]) out.push(i);
  return out;
}
// Heart rate over the activity, for the trip's chart: { t: seconds after the start, v: bpm }, at most
// one sample every HR_STEP seconds (the average of the samples in it) and HR_MAX samples in all.
var HR_STEP = 5, HR_MAX = 1500;
function hrSeries(h, t0, t1) {
  if (!h || !h.t.length) return null;
  var step = Math.max(HR_STEP, Math.ceil((t1 - t0) / 1000 / HR_MAX)), out = { t: [], v: [] }, cur = -1, sum = 0, k = 0;
  function flush() { if (k) { out.t.push(cur * step); out.v.push(Math.round(sum / k)); } }
  for (var i = 0; i < h.t.length; i++) {
    var s = (h.t[i] - t0) / 1000;
    if (s < 0 || s > (t1 - t0) / 1000) continue;
    var b = Math.floor(s / step);
    if (b !== cur) { flush(); cur = b; sum = 0; k = 0; }
    sum += h.v[i]; k++;
  }
  flush();
  return out.t.length >= 2 ? out : null;
}
// Speed over the activity from every recorded point (the saved line keeps fewer), for the same chart:
// { t: seconds after the start, v: km/h } every few seconds, each over the 20 seconds around it.
function speedSeries(pts, ts) {
  var n = pts.length, cum = [0], i;
  if (n < 3) return null;
  for (i = 1; i < n; i++) cum.push(cum[i - 1] + km(pts[i - 1], pts[i]));
  var t0 = ts[0], dur = (ts[n - 1] - t0) / 1000, step = Math.max(HR_STEP, Math.ceil(dur / HR_MAX)), out = { t: [], v: [] }, j = 0;
  function at(s) {
    var ms = t0 + s * 1000;
    while (j > 0 && ts[j] > ms) j--;
    while (j < n - 2 && ts[j + 1] < ms) j++;
    var f = ts[j + 1] > ts[j] ? Math.max(0, Math.min(1, (ms - ts[j]) / (ts[j + 1] - ts[j]))) : 0;
    return cum[j] + (cum[j + 1] - cum[j]) * f;
  }
  for (var s = 0; s <= dur; s += step) {
    var a = Math.max(0, s - 10), b = Math.min(dur, s + 10);
    if (b > a) { out.t.push(s); out.v.push(Math.round((at(b) - at(a)) / ((b - a) / 3600) * 10) / 10); }
  }
  return out.t.length >= 2 ? out : null;
}
function addStrava(c, type, a, meta) {
  var st = stravaSport(type), mode = st.mode;
  if (mode === null || a.pts.length < 2) return false;
  // Keep time order and drop repeated timestamps (paused recordings can repeat them).
  var pts = [], ts = [], i;
  for (i = 0; i < a.pts.length; i++) if (!ts.length || a.ts[i] > ts[ts.length - 1]) { pts.push(a.pts[i]); ts.push(a.ts[i]); }
  if (pts.length < 2) return false;
  // Distance on a lightly smoothed track, so GPS jitter while standing still doesn't add up.
  var dist = pathKm(simplify(pts, 2).map(function (i) { return pts[i]; })), keep = simplify(pts, 6);
  var inner = keep.slice(1, -1), n = pts.length - 1, before = c.start.length;
  c.gps = true;
  c.add(mode || 'UNKNOWN', { ms: ts[0], off: null }, { ms: ts[n], off: null }, dist, 1, pts[0], pts[n],
    inner.map(function (i) { return pts[i]; }), inner.map(function (i) { return ts[i]; }));
  if (c.start.length === before) return false;
  (c.sport || (c.sport = [])).push(st.sport);
  // A type BT•DT doesn't know is kept by name, to show on the trip.
  (c.stype || (c.stype = [])).push(st.sport ? '' : String(type == null || /^\d+$/.test(String(type).trim()) ? '' : type).trim());
  // What the export said about the activity, for the trip's raw data.
  var sm = Object.assign({ typeUsed: type == null ? '' : String(type), fileType: a.type || '' }, a.sport != null ? { fitSport: a.sport, fitSubSport: a.subSport } : {}, meta || {});
  if (!sm.name && a.name) sm.name = a.name;
  if (sm.app == null) sm.app = a.app || '';
  var hr = hrSeries(a.hr, ts[0], ts[n]), spd = speedSeries(pts, ts);
  if (hr) sm.hr = hr;
  if (spd) sm.spd = spd;
  (c.smeta || (c.smeta = [])).push(sm);
  return true;
}
function finishStrava(c, kind) {
  if (!c.start.length) throw new Error(NO_STRAVA);
  var r = finish(c, SRC.strava);
  if (kind) r.kind = kind;
  for (var i = 0; i < r.est.length; i++) r.est[i] |= STRAVA;
  r.sport = Uint8Array.from(c.sport); r.stype = c.stype; r.smeta = c.smeta;
  r.strava = true;
  return r;
}
function parseStravaFile(file) {
  return file.arrayBuffer().then(function (buf) { return maybeGunzip(file.name, buf); }).then(function (buf) {
    var c = new Collector(), a = readActivity(file.name, buf);
    addStrava(c, a.type, a, { file: file.name });
    return finishStrava(c);
  });
}

// A small ZIP reader: reads the central directory at the end of the file, then only the
// entries it needs, so a multi-GB export with photos is never loaded whole.
function u64(v, at) { return v.getUint32(at, true) + v.getUint32(at + 4, true) * 4294967296; }
function zipEntries(file) {
  var tail = Math.min(file.size, 65557 + 20);
  return file.slice(file.size - tail).arrayBuffer().then(function (ab) {
    var v = new DataView(ab), e = -1, i;
    for (i = ab.byteLength - 22; i >= 0; i--) if (v.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('This ZIP file looks damaged.');
    var count = v.getUint16(e + 10, true), cdSize = v.getUint32(e + 12, true), cdOff = v.getUint32(e + 16, true);
    if ((cdOff === 0xffffffff || count === 0xffff) && e >= 20 && v.getUint32(e - 20, true) === 0x07064b50) {
      var z = u64(v, e - 12);
      return file.slice(z, z + 56).arrayBuffer().then(function (b) {
        var w = new DataView(b);
        return readCd(file, u64(w, 48), u64(w, 40));
      });
    }
    return readCd(file, cdOff, cdSize);
  });
}
function readCd(file, off, size) {
  return file.slice(off, off + size).arrayBuffer().then(function (ab) {
    var v = new DataView(ab), p = 0, out = [], dec = new TextDecoder();
    while (p + 46 <= ab.byteLength && v.getUint32(p, true) === 0x02014b50) {
      var method = v.getUint16(p + 10, true), comp = v.getUint32(p + 20, true), raw = v.getUint32(p + 24, true);
      var nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), lho = v.getUint32(p + 42, true);
      var name = dec.decode(new Uint8Array(ab, p + 46, nl)), x = p + 46 + nl, xe = x + xl;
      while (x + 4 <= xe) {
        var id = v.getUint16(x, true), len = v.getUint16(x + 2, true), q = x + 4;
        if (id === 1) {
          if (raw === 0xffffffff) { raw = u64(v, q); q += 8; }
          if (comp === 0xffffffff) { comp = u64(v, q); q += 8; }
          if (lho === 0xffffffff) lho = u64(v, q);
        }
        x += 4 + len;
      }
      out.push({ name: name, method: method, comp: comp, raw: raw, off: lho });
      p = xe + cl;
    }
    return out;
  });
}
function zipRead(file, en) {
  return zipStream(file, en).then(function (st) { return new Response(st).arrayBuffer(); });
}
// An entry's uncompressed bytes as a stream, for entries too big to hold whole.
function zipStream(file, en) {
  return file.slice(en.off, en.off + 30).arrayBuffer().then(function (ab) {
    var v = new DataView(ab), start = en.off + 30 + v.getUint16(26, true) + v.getUint16(28, true);
    var blob = file.slice(start, start + en.comp);
    if (en.method === 0) return blob.stream();
    if (en.method !== 8) throw new Error('Unsupported compression in ' + en.name);
    return blob.stream().pipeThrough(new DecompressionStream('deflate-raw'));
  });
}
// activities.csv → {"activities/123.fit.gz": "Ride", …}
function csvRows(txt) {
  var rows = [], row = [], cell = '', q = false;
  for (var i = 0; i < txt.length; i++) {
    var ch = txt[i];
    if (q) { if (ch === '"') { if (txt[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && txt[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
// Each activity's type, name, description and gear by its file. Headers in English are found by
// name; in another language the columns are Strava's usual order (name 3rd, description 5th, gear 12th).
function stravaTypes(txt) {
  var rows = csvRows(txt.replace(/^\uFEFF/, '')), head = rows[0] || [], ti = -1, fi = -1, ni = -1, di = -1, gi = -1, out = {}, i;
  for (i = 0; i < head.length; i++) {
    if (ti < 0 && /activity type/i.test(head[i])) ti = i;
    if (fi < 0 && /filename/i.test(head[i])) fi = i;
    if (ni < 0 && /activity name/i.test(head[i])) ni = i;
    if (di < 0 && /activity description/i.test(head[i])) di = i;
    if (gi < 0 && /activity gear/i.test(head[i])) gi = i;
  }
  var english = ti >= 0;
  // Headers in another language: find the file column by its values; the type is the fourth column.
  if (fi < 0 && rows[1]) for (i = 0; i < rows[1].length; i++) if (/^activities\//.test(rows[1][i])) fi = i;
  if (ti < 0) ti = 3;
  if (!english) { ni = 2; di = 4; gi = head.length > 12 ? 11 : -1; }
  if (fi < 0) return out;
  // The first columns (ID, date, name, type, description, time, distance…) are kept for the trip's raw data.
  for (i = 1; i < rows.length; i++) if (rows[i][fi]) {
    var csv = {};
    for (var k = 0; k < Math.min(head.length, 13); k++) if (rows[i][k]) csv[head[k]] = rows[i][k];
    var r = rows[i], cell = function (k) { return k >= 0 && r[k] ? r[k].trim() : ''; };
    out[r[fi].trim()] = { type: r[ti], csv: csv, name: cell(ni), desc: cell(di), gear: cell(gi) };
  }
  return out;
}
// Every activity in activities.csv with its start (the export writes it in UTC, as "Jan 5, 2024, 6:30:00 PM"),
// elapsed seconds, type, name and its file, for the ones with no GPS (see stravaWorkouts).
function stravaRows(txt) {
  var rows = csvRows(txt.replace(/^\uFEFF/, '')), head = rows[0] || [], di = -1, ei = -1, ti = -1, ni = -1, fi = -1, out = [], i;
  for (i = 0; i < head.length; i++) {
    if (di < 0 && /activity date/i.test(head[i])) di = i;
    if (ei < 0 && /^elapsed time/i.test(head[i])) ei = i;
    if (ti < 0 && /activity type/i.test(head[i])) ti = i;
    if (ni < 0 && /activity name/i.test(head[i])) ni = i;
    if (fi < 0 && /filename/i.test(head[i])) fi = i;
  }
  if (di < 0) di = 1;
  if (ni < 0) ni = 2;
  if (ti < 0) ti = 3;
  if (ei < 0) ei = 5;
  if (fi < 0 && rows[1]) for (i = 0; i < rows[1].length; i++) if (/^activities\//.test(rows[1][i])) fi = i;
  for (i = 1; i < rows.length; i++) {
    var r = rows[i], t = Date.parse(String(r[di] || '').trim() + ' UTC'), dur = parseFloat(r[ei]);
    if (!(t > 0) || !(dur > 0)) continue;
    out.push({ t: t, dur: Math.round(dur), type: (r[ti] || '').trim(), name: (r[ni] || '').trim(), file: fi >= 0 ? (r[fi] || '').trim() : '' });
  }
  return out;
}
// Activities with no GPS track (a swim in a pool, basketball, weights, yoga): no activity file, or a file
// with no positions. They are kept as workouts, placed on your stays later (see placeWorkouts). Virtual
// activities and ones under 5 minutes are left out.
// Strava has no basketball type, so an activity named for it (Basket, Basketball, Basketbal, Pickup basket…)
// is a Basketball workout whatever type it was saved as.
function workoutType(w) { return /basket/i.test(w.name) ? 'Basketball' : w.type; }
function stravaWorkouts(rows, haveTrack) {
  return rows.filter(function (w) {
    return w.dur >= 300 && w.type && !(w.file && haveTrack[w.file]) && stravaSport(w.type).mode !== null;
  }).map(function (w) { return { t: w.t, dur: w.dur, type: workoutType(w), name: w.name }; });
}
// activities.csv sometimes gives a broader type than the activity file (Water Sport where the
// file, like the Strava app, says Kayaking). Its type wins only when it is a known sport, or a
// virtual activity to skip; otherwise the file's type is used when that one is known.
function pickType(csvType, fileType) {
  if (csvType == null || csvType === '') return fileType;
  var c = stravaSport(csvType);
  if (c.sport || c.mode === null) return csvType;
  return stravaSport(fileType).sport ? fileType : csvType;
}
// bikes.csv and shoes.csv list your gear: whether a name is a bike or shoes, with its brand and model.
function stravaGear(txt, kind, out) {
  var rows = csvRows(txt.replace(/^\uFEFF/, ''));
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i], name = (r[0] || '').trim();
    if (name) out[name] = { kind: kind, brand: (r[1] || '').trim(), model: (r[2] || '').trim() };
  }
  return out;
}
function parseStravaZip(file, all, onProgress) {
  return Promise.resolve(all).then(function (all) {
    var acts = all.filter(function (e) { return /(^|\/)activities\/[^/]+\.(gpx|tcx|fit)(\.gz)?$/i.test(e.name); });
    if (!acts.length) throw new Error(NO_STRAVA);
    var csv = all.filter(function (e) { return /(^|\/)activities\.csv$/i.test(e.name); })[0];
    var c = new Collector(), types = {}, skipped = 0, gear = {}, rows = [];
    var gearFiles = all.filter(function (e) { return /(^|\/)(bikes|shoes)\.csv$/i.test(e.name); });
    var ready = Promise.all(gearFiles.map(function (e) {
      return zipRead(file, e).then(function (b) { stravaGear(new TextDecoder().decode(b), /bikes/i.test(e.name) ? 'bike' : 'shoe', gear); }).catch(function () {});
    }));
    return ready.then(function () { return csv ? zipRead(file, csv).then(function (b) { var txt = new TextDecoder().decode(b); types = stravaTypes(txt); rows = stravaRows(txt); }) : null; }).then(function step(_, i) {
      i = i || 0;
      if (i >= acts.length) {
        var r = finishStrava(c), have = {};
        (c.smeta || []).forEach(function (m) { if (m && m.file) have[m.file] = 1; });
        r.skippedActs = skipped; r.workouts = stravaWorkouts(rows, have);
        return r;
      }
      var en = acts[i], key = en.name.replace(/^.*?(activities\/)/, '$1');
      return zipRead(file, en).then(function (b) { return maybeGunzip(en.name, b); }).then(function (b) {
        var a = readActivity(en.name, b), row = types[key], t = row && row.type;
        var meta = { file: key, app: 'Strava', csvType: t == null ? null : t, csv: row ? row.csv : null };
        if (row && row.name) meta.name = row.name;
        if (row && row.desc) meta.desc = row.desc;
        if (row && row.gear) { meta.gear = row.gear; if (gear[row.gear]) meta.gearInfo = gear[row.gear]; }
        if (!addStrava(c, pickType(t, a.type), a, meta)) skipped++;
      }).catch(function () { skipped++; }).then(function () {
        if (i % 20 === 0) onProgress((i + 1) / acts.length);
        return step(null, i + 1);
      });
    });
  });
}

// ---------- Dawarich ----------
// Dawarich (a self-hosted location history app) keeps raw GPS points, like Records.json. Its exports:
// - Export as GeoJSON or GPX (Points page): a ZIP holding one file, either GeoJSON (a Point feature
//   per point, its time in properties.timestamp as Unix seconds) or GPX (creator="Dawarich", one
//   track with every point). The file on its own works too.
// - Export my data (Settings): a ZIP with manifest.json and the points as JSON Lines
//   (points/YYYY/YYYY-MM.jsonl), plus visits (stays at named places) and tracks, whose segments
//   carry the transport Dawarich detected.
// Trips and stays are rebuilt from the points (see dwBuild). The points are also kept as a track, so
// Timeline trips loaded alongside are drawn along them, as with Records.json (see withTrack).
var NO_DAWARICH = 'No GPS points were found in this Dawarich export.';
function DwPoints() { this.t = []; this.ll = []; this.dev = []; this.devs = {}; this.ndev = 0; this.visits = []; this.segs = []; }
DwPoints.prototype.add = function (ms, lat, lng, acc, dev) {
  if (!(ms > 0) || !(lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) || (lat === 0 && lng === 0) || acc > MAX_ACCURACY) return;
  var d = 0;
  if (dev != null && dev !== '') { d = this.devs[dev]; if (d === undefined) d = this.devs[dev] = this.ndev++; }
  this.t.push(ms); this.ll.push(lat, lng); this.dev.push(d);
};
// Unix seconds or milliseconds, or a date string.
function dwTime(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number' || /^\d+(\.\d+)?$/.test(v)) { var n = Number(v); return n > 1e11 ? n : n * 1000; }
  var t = parseTime(v);
  return t ? t.ms : null;
}
// A point from the GeoJSON export (a Feature) or the account export (a line of points/….jsonl).
function dwPoint(o, P) {
  if (!o || typeof o !== 'object') return;
  var p = o.properties || o, g = o.geometry, lat, lng, m;
  if (g) {
    if (g.type !== 'Point' || !g.coordinates) return;
    lng = Number(g.coordinates[0]); lat = Number(g.coordinates[1]);
  } else {
    lat = parseFloat(p.latitude != null ? p.latitude : p.lat);
    lng = parseFloat(p.longitude != null ? p.longitude : p.lon != null ? p.lon : p.lng);
    if (!isFinite(lat) && typeof p.lonlat === 'string' && (m = /(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/.exec(p.lonlat))) { lng = +m[1]; lat = +m[2]; }
  }
  var t = p.timestamp != null ? p.timestamp : p.tst != null ? p.tst : p.recorded_at || p.time || p.datetime;
  P.add(dwTime(t), lat, lng, p.accuracy != null ? Number(p.accuracy) : 0, p.tracker_id);
}
// A visit from the account export: a stay at a place, named by you or by Dawarich. Declined
// suggestions and deleted visits are left out.
function dwVisit(o, P) {
  if (!o || o.status === 'declined' || o.status === 2 || o.deleted_at) return;
  var s = dwTime(o.started_at), e = dwTime(o.ended_at), pl = o.place_reference || {};
  if (!(s > 0 && e > s)) return;
  var lat = parseFloat(pl.latitude), lng = parseFloat(pl.longitude);
  P.visits.push({ s: s, e: e, name: String(o.name || pl.name || ''), ll: isFinite(lat) && isFinite(lng) && (lat || lng) ? [lat, lng] : null });
}
// A track from the account export: its segments say how Dawarich thinks you travelled.
var DW_MODES = [null, null, 'WALKING', 'RUNNING', 'CYCLING', 'CAR', 'BUS', 'TRAIN', 'FLYING', 'BOAT', 'MOTORCYCLE'];
var DW_MODE = { walking: 'WALKING', running: 'RUNNING', cycling: 'CYCLING', driving: 'CAR', bus: 'BUS', train: 'TRAIN', flying: 'FLYING', boat: 'BOAT', motorcycle: 'MOTORCYCLE' };
function dwTrack(o, P) {
  (o && o.segments || []).forEach(function (g) {
    var m = g.transportation_mode, mode = typeof m === 'number' ? DW_MODES[m] : DW_MODE[String(m).toLowerCase()];
    var s = dwTime(g.start_at), e = dwTime(g.end_at);
    if (mode && g.confidence !== 'low' && g.confidence !== 0 && s > 0 && e > s) P.segs.push([s, e, mode]);
  });
}
// A text handler for streamText that reads the track points of a GPX file.
function gpxPoints(P) {
  var buf = '';
  return function (text) {
    buf += text;
    var re = /<trkpt\b([^>]*)>([\s\S]*?)<\/trkpt>/g, m, last = 0;
    while ((m = re.exec(buf))) {
      var t = parseTime(tag(m[2], 'time'));
      P.add(t && t.ms, attr(m[1], 'lat'), attr(m[1], 'lon'), 0);
      last = re.lastIndex;
    }
    var k = buf.indexOf('<trkpt', last);
    buf = k >= 0 ? buf.slice(k) : buf.slice(-8);
  };
}
function dwHandler(kind, P) {
  if (kind === 'gpx') return gpxPoints(P);
  var f = kind === 'visits' ? dwVisit : kind === 'tracks' ? dwTrack : dwPoint;
  return (kind === 'geojson' ? jsonItems : jsonLines)(function (o) { f(o, P); });
}
// What a Dawarich file is, from its name and first few KB, or null.
function dwSniff(name, head) {
  if (/\.gpx$/i.test(name)) return /<gpx\b[^>]*\bcreator\s*=\s*["']Dawarich/i.test(head) ? 'gpx' : null;
  if (/^\s*\{\s*"type"\s*:\s*"FeatureCollection"/.test(head)) return 'geojson';
  // A month of points from the account export, unzipped (the position comes last in each line, often past the first 4 KB).
  if (/\.jsonl$/i.test(name) && /"timestamp"\s*:/.test(head) && /"(battery_status|tracker_id|latitude|lonlat)"\s*:/.test(head)) return 'points';
  return null;
}
// Stays: points that keep within 150 m of their middle for at least 10 minutes (a phone that
// stops reporting while still counts, as long as its next point is there too). Stays at the same
// spot less than 15 minutes apart are one stay (a stray GPS fix doesn't split it).
// Trips: the points between two stays. A run of them ends at a gap of over 30 minutes, and a long
// fast jump between two points (no data while in the air) is a flight, as in Records.json. A run
// that gets at least 500 m from where it started, or ends at least 200 m from it, is a trip; its type is the one Dawarich gave the
// track it is on (account export), or else guessed from its speed (see runMode).
var DW_STAY_KM = 0.15, DW_STAY_MS = 10 * 60000;
function dwBuild(P, src) {
  var n0 = P.t.length, k, i, j, none = src === SRC.gps ? NO_POINTS : NO_DAWARICH;
  if (!n0) throw new Error(none);
  var ord = new Uint32Array(n0);
  for (k = 0; k < n0; k++) ord[k] = k;
  ord.sort(function (a, b) { return P.t[a] - P.t[b]; });
  var T = new Float64Array(n0), LA = new Float64Array(n0), LO = new Float64Array(n0), DV = new Int32Array(n0), n = 0;
  for (k = 0; k < n0; k++) {
    var o = ord[k];
    if (n && P.t[o] === T[n - 1]) continue;
    T[n] = P.t[o]; LA[n] = P.ll[2 * o]; LO[n] = P.ll[2 * o + 1]; DV[n] = P.dev[o]; n++;
  }
  P.t = P.ll = P.dev = null;
  function pt(x) { return [LA[x], LO[x]]; }
  var c = new Collector(), stays = [];
  for (i = 0; i < n;) {
    var sl = LA[i], sg = LO[i], cnt = 1;
    for (j = i + 1; j < n && kmLL(sl / cnt, sg / cnt, LA[j], LO[j]) <= DW_STAY_KM; j++) { sl += LA[j]; sg += LO[j]; cnt++; }
    if (T[j - 1] - T[i] >= DW_STAY_MS) {
      var last = stays[stays.length - 1], la = sl / cnt, lo = sg / cnt;
      if (last && T[i] - T[last.b] < 15 * 60000 && kmLL(last.lat, last.lng, la, lo) <= 0.2) {
        last.lat = (last.lat * last.n + sl) / (last.n + cnt); last.lng = (last.lng * last.n + sg) / (last.n + cnt); last.n += cnt; last.b = j - 1;
      } else stays.push({ a: i, b: j - 1, lat: la, lng: lo, n: cnt });
      i = j;
    } else i++;
  }
  // Dawarich's transport per moment, from its track segments.
  var segs = P.segs.sort(function (a, b) { return a[0] - b[0]; }), segMax = 0;
  segs.forEach(function (g) { segMax = Math.max(segMax, g[1] - g[0]); });
  function modeAt(ms) {
    var lo = 0, hi = segs.length;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (segs[mid][0] <= ms) lo = mid + 1; else hi = mid; }
    for (var q = lo - 1; q >= 0 && segs[q][0] >= ms - segMax; q--) if (segs[q][1] >= ms) return segs[q][2];
    return null;
  }
  function addRun(idx, mode) {
    var jumps = false, given = !!mode;
    if (idx.length >= 3) {
      var keep = jumpKeep(idx.map(pt), idx.map(function (x) { return T[x] / 1000; }), jumpCap(mode || 'CAR'));
      if (keep.length < idx.length) { idx = keep.map(function (x) { return idx[x]; }); jumps = true; }
    }
    if (idx.length < 2) return;
    var a = idx[0], b = idx[idx.length - 1], far = 0, q;
    for (q = 1; q < idx.length; q++) far = Math.max(far, kmLL(LA[a], LO[a], LA[idx[q]], LO[idx[q]]));
    // A trip from or to a stay starts or ends at its middle. Short hops between two places count
    // too (a stay takes the first and last 150 m of the way).
    var ea = edge[a] || pt(a), eb = edge[b] || pt(b);
    if (far < 0.5 && km(ea, eb) < 0.2) return;
    var pts = idx.map(pt), dist = pathKm(simplify(pts, 15).map(function (x) { return pts[x]; }));
    var inner = simplify(pts, 6).slice(1, -1), before = c.start.length;
    if (!mode) mode = runMode(idx.map(function (x) { return [T[x], pt(x)]; }));
    c.add(mode, { ms: T[a], off: null }, { ms: T[b], off: null }, dist, 1 | (given ? 0 : GUESSED), ea, eb,
      inner.map(function (x) { return pts[x]; }), inner.map(function (x) { return T[idx[x]]; }));
    if (jumps && c.start.length > before) c.est[before] |= JUMPS;
  }
  // A run split where Dawarich's transport changes; points it has no transport for join the part they're in.
  function flush(run) {
    if (run.length < 2) return;
    var part = [run[0]], cur = segs.length ? modeAt(T[run[0]]) : null;
    for (var q = 1; q < run.length; q++) {
      var m = segs.length ? modeAt(T[run[q]]) : null;
      part.push(run[q]);
      if (m && cur && m !== cur) { addRun(part, cur); part = [run[q]]; }
      if (m) cur = m;
    }
    addRun(part, cur);
  }
  function stretch(a, b) {
    var run = [a];
    for (var q = a + 1; q <= b; q++) {
      var d = kmLL(LA[q - 1], LO[q - 1], LA[q], LO[q]), h = (T[q] - T[q - 1]) / 36e5;
      if (d > 150 && h < 20 && d / h > 180) {
        flush(run); run = [q];
        c.add('FLYING', { ms: T[q - 1], off: null }, { ms: T[q], off: null }, d, 2, pt(q - 1), pt(q), null);
      } else if (h > 0.5) { flush(run); run = [q]; }
      else run.push(q);
    }
    flush(run);
  }
  var from = 0, edge = {};
  stays.forEach(function (s) { edge[s.a] = edge[s.b] = [s.lat, s.lng]; });
  stays.forEach(function (s) { stretch(from, s.a); from = s.b; });
  stretch(from, n - 1);
  // Stays, named after the Dawarich visit they match (most of either one's time, within 500 m).
  var V = P.visits.sort(function (a, b) { return a.s - b.s; }), vMax = 0;
  V.forEach(function (v) { vMax = Math.max(vMax, v.e - v.s); });
  stays.forEach(function (s) {
    var st = T[s.a], et = T[s.b], ll = [s.lat, s.lng], best = null, bestOv = 0;
    var lo = 0, hi = V.length;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (V[mid].s < st - vMax) lo = mid + 1; else hi = mid; }
    for (var q = lo; q < V.length && V[q].s < et; q++) {
      var v = V[q], ov = Math.min(et, v.e) - Math.max(st, v.s);
      if (ov > bestOv && ov >= 0.5 * Math.min(et - st, v.e - v.s) && (!v.ll || km(v.ll, ll) < 0.5)) { best = v; bestOv = ov; }
    }
    if (best && best.ll && km(best.ll, ll) < 0.3) ll = best.ll;
    c.visit({ ms: st, off: null }, { ms: et, off: null }, ll, 0, best ? best.name : '', '');
  });
  if (!c.start.length && !c.vs.length) throw new Error(none);
  var r = finish(c, src || SRC.dawarich), TL = new Float32Array(2 * n);
  for (k = 0; k < n; k++) { TL[2 * k] = LA[k]; TL[2 * k + 1] = LO[k]; }
  r.track = { t: T.slice(0, n), ll: TL, dev: DV.slice(0, n) };
  return r;
}
// A Dawarich file on its own.
function parseDawarichFile(file, kind, onProgress) {
  var P = new DwPoints();
  return streamText(file.stream(), file.size, dwHandler(kind, P), onProgress).then(function () { return dwBuild(P); });
}
// A Dawarich ZIP: its points (and the visits and tracks of the account export), then trips and stays from them.
function isDawarichZip(all) {
  return all.some(function (e) { return /(^|\/)points\/.*\.jsonl$/i.test(e.name); }) ||
    !all.some(function (e) { return /(^|\/)activities\//i.test(e.name); }) && all.some(function (e) { return /\.(geojson|json|gpx)$/i.test(e.name) && !/(^|\/)manifest\.json$/i.test(e.name); });
}
function parseDawarichZip(file, all, onProgress) {
  var P = new DwPoints(), jobs = [];
  all.forEach(function (e) {
    var m = /(^|\/)(points|visits|tracks)\/.*\.jsonl$/i.exec(e.name);
    if (m) jobs.push([e, m[2].toLowerCase()]);
  });
  if (!jobs.length) all.forEach(function (e) {
    if (/(^|\/)manifest\.json$/i.test(e.name)) return;
    if (/\.gpx$/i.test(e.name)) jobs.push([e, 'gpx']);
    else if (/\.(geojson|json)$/i.test(e.name)) jobs.push([e, 'geojson']);
  });
  var total = 0, done = 0;
  jobs.forEach(function (j) { total += j[0].raw || j[0].comp || 1; });
  return jobs.reduce(function (pr, j) {
    return pr.then(function () {
      var size = j[0].raw || j[0].comp || 1, kind = j[1];
      return zipStream(file, j[0]).then(function (st) {
        // A GPX not written by Dawarich (or a JSON that isn't GeoJSON) is read anyway: inside a Dawarich ZIP there is nothing else it can be.
        return streamText(st, size, dwHandler(kind, P), function (f) { onProgress((done + f * size) / total); });
      }).then(function () { done += size; });
    });
  }, Promise.resolve()).then(function () { return dwBuild(P); });
}

// ---------- Location files from other apps: GPX, KML/KMZ, GeoJSON, TCX, FIT ----------
// Garmin, Komoot, Suunto, Polar, Wahoo, Coros, Fitbit, OsmAnd, GPSLogger and most trackers save
// GPX, and fitness devices FIT (or TCX). A file holds one or more tracks of timed points. A track is
// either a recorded activity (a ride, a run, a hike: one journey, often with its sport), which is
// handled like a Strava activity and replaces the Timeline trips it covers, or a log of where you
// were all day (a phone or tracker that records everything), whose trips and stays are worked out
// from its points as with Dawarich (see dwBuild). TCX and FIT files are always activities. Any other
// track is a log when it lasts over 16 hours, stops recording for over 90 minutes, or stays within
// 150 m for over 90 minutes; otherwise it is an activity. Points with a time but no track (GeoJSON
// points, KML placemarks) join the log. Tracks without times (planned routes) can't be placed in
// time and are left out.
var NO_POINTS = 'No timed GPS points were found in this file.';
var NO_TIMES = 'This file has routes but no times, so there is nothing to place on your timeline (planned routes and courses have no times).';
var NOT_FIT = "This isn’t a FIT file.";
var LOG_HOURS = 16, LOG_GAP_MS = 90 * 60000, LOG_STAY_MS = 90 * 60000;
// The app or device that wrote a file, from its creator, for the trip details and the filters.
var APPS = [['Strava', /strava/i], ['Komoot', /komoot/i], ['Suunto', /suunto/i], ['Polar', /polar/i], ['Wahoo', /wahoo|elemnt/i],
  ['Coros', /coros/i], ['Fitbit', /fitbit/i], ['Zepp', /zepp|amazfit|huami/i], ['Huawei', /huawei/i], ['Samsung Health', /samsung/i],
  ['OsmAnd', /osmand/i], ['Locus Map', /locus/i], ['GPSLogger', /gpslogger/i], ['OpenTracks', /opentracks/i], ['Ride with GPS', /ride ?with ?gps/i],
  ['AllTrails', /alltrails/i], ['Gaia GPS', /gaia ?gps/i], ['Wikiloc', /wikiloc/i], ['Outdooractive', /outdooractive/i], ['Runkeeper', /runkeeper/i],
  ['Hammerhead', /hammerhead|karoo/i], ['Zwift', /zwift/i], ['Bryton', /bryton/i], ['Apple Health', /healthfit|workoutdoors|rungap|apple/i],
  ['Garmin', /garmin|forerunner|f[eē]nix|\bedge\s?\d|venu|vivoactive|instinct|enduro|epix|approach s|basecamp|etrex|gpsmap|oregon|montana/i]];
function appOf(s) {
  s = String(s || '');
  for (var k = 0; k < APPS.length; k++) if (APPS[k][1].test(s)) return APPS[k][0];
  return '';
}
// GPX names its writer in <gpx creator="…">, and some apps only in <metadata>.
function gpxApp(head) {
  var m = /<gpx\b[^>]*\bcreator\s*=\s*["']([^"']*)/i.exec(head);
  return appOf(m ? m[1] : '') || appOf((/<metadata\b[\s\S]*?<\/metadata>/i.exec(head) || [''])[0]);
}
// FIT's manufacturer numbers (FIT profile) for the makers people record with.
var FIT_MAKER = { 1: 'Garmin', 13: 'Garmin', 15: 'Garmin', 23: 'Suunto', 32: 'Wahoo', 71: 'TomTom', 123: 'Polar', 260: 'Zwift', 265: 'Strava', 267: 'Bryton', 289: 'Hammerhead', 294: 'Coros' };

// Tracks and loose points gathered from one or more files, then sorted into activities and a log.
function LocFiles() { this.tracks = []; this.P = new DwPoints(); this.untimed = 0; this.apps = {}; }
// A track: { name, type, app, file, act (always an activity), pts: [[lat, lng]], ts: [ms], hr }.
LocFiles.prototype.track = function (tr) {
  var pts = [], ts = [], ord = tr.ts.map(function (_, k) { return k; }).filter(function (k) {
    var p = tr.pts[k];
    return tr.ts[k] > 0 && p && p[0] >= -90 && p[0] <= 90 && p[1] >= -180 && p[1] <= 180 && (p[0] || p[1]);
  });
  if (!ord.length) { if (tr.pts.length > 1) this.untimed++; return; }
  ord.sort(function (a, b) { return tr.ts[a] - tr.ts[b]; });
  ord.forEach(function (k) { if (!ts.length || tr.ts[k] > ts[ts.length - 1]) { pts.push(tr.pts[k]); ts.push(tr.ts[k]); } });
  if (pts.length < 2) { if (pts.length) this.P.add(ts[0], pts[0][0], pts[0][1], 0); return; }
  tr.pts = pts; tr.ts = ts; tr.hr = tr.hr || { t: [], v: [] };
  this.tracks.push(tr);
};
// Whether a track is one recorded activity rather than a log of a day or more (see above).
function isActivityTrack(tr) {
  if (tr.act) return true;
  var ts = tr.ts, pts = tr.pts, n = ts.length, i, j;
  if (ts[n - 1] - ts[0] > LOG_HOURS * 36e5) return false;
  for (i = 1; i < n; i++) if (ts[i] - ts[i - 1] > LOG_GAP_MS) return false;
  for (i = 0; i < n; i = Math.max(i + 1, j - 1)) {
    for (j = i + 1; j < n && km(pts[i], pts[j]) <= DW_STAY_KM; j++);
    if (ts[j - 1] - ts[i] > LOG_STAY_MS) return false;
  }
  return true;
}
// The results for what was gathered: the activities (laid over Timeline like Strava's) and the trips
// and stays from the log, each as its own result.
LocFiles.prototype.finish = function (name) {
  var c = new Collector(), P = this.P, apps = {}, out = [];
  this.tracks.forEach(function (tr) {
    if (isActivityTrack(tr)) {
      var meta = { file: tr.file || name, app: tr.app || '' };
      if (tr.name) meta.name = tr.name;
      if (addStrava(c, tr.type, tr, meta)) apps[tr.app || ''] = 1;
    } else for (var k = 0; k < tr.ts.length; k++) P.add(tr.ts[k], tr.pts[k][0], tr.pts[k][1], 0);
  });
  if (c.start.length) {
    var list = Object.keys(apps), named = list.filter(Boolean);
    out.push(finishStrava(c, named.length === 1 && list.length === 1 ? named[0] : 'Activity files'));
  }
  if (P.t.length) {
    try { out.push(dwBuild(P, SRC.gps)); } catch (e) { if (!out.length) throw e; }
  }
  if (!out.length) throw new Error(this.untimed ? NO_TIMES : NO_POINTS);
  return out.length === 1 ? out[0] : out;
};

// A text handler for streamText that reads every track of a GPX file (with its name, type and heart
// rate), without holding the whole file. Waypoints and routes have no times and are skipped.
function gpxTracks(L, file, app) {
  var buf = '', cur = null, head = '', seen = false;
  var re = /<trk\b[^>]*>|<\/trk>|<trkpt\b([^>]*?)\/>|<trkpt\b([^>]*)>([\s\S]*?)<\/trkpt>|<name>([\s\S]*?)<\/name>|<type>([\s\S]*?)<\/type>/g;
  function done() { if (cur) L.track(cur); cur = null; }
  return function (text, end) {
    if (!seen) { head += text.slice(0, 4000 - head.length); if (head.length >= 4000 || end) { seen = true; app = app || gpxApp(head); } }
    buf += text;
    var m, last = 0;
    re.lastIndex = 0;
    while ((m = re.exec(buf))) {
      last = re.lastIndex;
      var s = m[0];
      if (s.charAt(1) === '/') done();
      else if (m[1] != null || m[2] != null) {
        if (!cur) cur = { name: '', type: '', app: app, file: file, pts: [], ts: [], hr: { t: [], v: [] } };
        var a = m[1] != null ? m[1] : m[2], inner = m[3] || '', t = parseTime(tag(inner, 'time'));
        cur.pts.push([attr(a, 'lat'), attr(a, 'lon')]); cur.ts.push(t ? t.ms : NaN);
        var b = t && /<(?:\w+:)?hr>/.test(inner) ? parseFloat(tag(inner, 'hr')) : NaN;
        if (b > 0 && b < 255) { cur.hr.t.push(t.ms); cur.hr.v.push(b); }
      } else if (/^<trk\b/.test(s)) { done(); cur = { name: '', type: '', app: app, file: file, pts: [], ts: [], hr: { t: [], v: [] } }; }
      else if (cur && !cur.pts.length) {
        if (m[4] != null && !cur.name) cur.name = xmlText(m[4]);
        else if (m[5] != null && !cur.type) cur.type = xmlText(m[5]);
      }
    }
    buf = buf.slice(last);
    var k = buf.search(/<(?:\/?trk\b|trkpt\b|name>|type>)/);
    buf = k >= 0 ? buf.slice(k) : buf.slice(-16);
    if (end) done();
  };
}
// The text of a KML file: Google Earth tracks (<gx:Track>, a <when> per <gx:coord>), and placemarks
// with a time: a line with a time span becomes a track (times spread along it by distance), a point
// with a time stamp or span becomes log points. Placemark names that say how you travelled
// (Driving, Cycling…) or an activity (Morning run) give the track its type.
function readKml(txt, L, file) {
  var app = '';
  var re = /<Placemark\b[\s\S]*?<\/Placemark>/g, m;
  function coords(s) {
    return s.trim().split(/\s+/).map(function (c) { var x = c.split(','); return [parseFloat(x[1]), parseFloat(x[0])]; })
      .filter(function (p) { return isFinite(p[0]) && isFinite(p[1]); });
  }
  while ((m = re.exec(txt))) {
    var pm = m[0], name = xmlText(tag(pm, 'name')), span = /<TimeSpan\b[\s\S]*?<\/TimeSpan>/.exec(pm);
    var b = span && parseTime(tag(span[0], 'begin')), e = span && parseTime(tag(span[0], 'end'));
    var stamp = parseTime(tag((/<TimeStamp\b[\s\S]*?<\/TimeStamp>/.exec(pm) || [''])[0], 'when'));
    var tre = /<(?:gx:)?Track\b[^>]*>([\s\S]*?)<\/(?:gx:)?Track>/g, tm, any = false;
    while ((tm = tre.exec(pm))) {
      var w = [], cs = [], x, wr = /<when>([^<]*)<\/when>/g, cr = /<gx:coord>([^<]*)<\/gx:coord>/g;
      while ((x = wr.exec(tm[1]))) { var t = parseTime(x[1].trim()); w.push(t ? t.ms : NaN); }
      while ((x = cr.exec(tm[1]))) { var c = x[1].trim().split(/\s+/); cs.push([parseFloat(c[1]), parseFloat(c[0])]); }
      if (cs.length === w.length) { L.track({ name: name, type: name, app: app, file: file, pts: cs, ts: w }); any = true; }
    }
    if (any) continue;
    var line = /<LineString\b[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>/.exec(pm);
    var pt = /<Point\b[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>/.exec(pm);
    if (line) {
      var pts = coords(line[1]);
      if (b && e && e.ms > b.ms && pts.length >= 2) {
        var rel = pts.map(function () { return NaN; });
        fillTimes(pts, rel, (e.ms - b.ms) / 1000);
        L.track({ name: name, type: name, app: app, file: file, pts: pts, ts: rel.map(function (s) { return b.ms + s * 1000; }) });
      } else if (pts.length >= 2) L.untimed++;
    } else if (pt) {
      var p = coords(pt[1])[0];
      if (!p) continue;
      if (b && e && e.ms > b.ms) { L.P.add(b.ms, p[0], p[1], 0); L.P.add((b.ms + e.ms) / 2, p[0], p[1], 0); L.P.add(e.ms, p[0], p[1], 0); }
      else if (stamp || b) L.P.add((stamp || b).ms, p[0], p[1], 0);
    }
  }
}
// A GeoJSON feature: a point with a time joins the log (as in Dawarich's export); a line with a time
// per point is a track. Times come from properties.coordTimes or coordinateProperties.times (as
// written by togeojson and most converters), properties.times, or a fourth number in each position
// (Unix time); a line with only a start and end time gets its times spread along it by distance.
function geoFeature(o, L, file) {
  if (!o || typeof o !== 'object') return;
  if (o.type === 'FeatureCollection' && Array.isArray(o.features)) { o.features.forEach(function (f) { geoFeature(f, L, file); }); return; }
  var g = o.geometry, p = o.properties || {};
  if (!g) { dwPoint(o, L.P); return; }
  if (g.type === 'Point') { dwPoint(o, L.P); return; }
  if (g.type === 'GeometryCollection') { (g.geometries || []).forEach(function (x) { geoFeature({ type: 'Feature', geometry: x, properties: p }, L, file); }); return; }
  var lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : g.type === 'MultiPoint' ? [g.coordinates] : null;
  if (!lines) return;
  var cp = p.coordinateProperties || {}, times = p.coordTimes || cp.times || p.times || p.timestamps;
  var type = p.type || p.activity_type || p.activityType || p.activity || p.sport || p.mode || '';
  var name = p.name || p.title || '', st = dwTime(p.start_time || p.startTime || p.start || p.begin), et = dwTime(p.end_time || p.endTime || p.end);
  lines.forEach(function (line, li) {
    if (!Array.isArray(line)) return;
    var tl = times && Array.isArray(times[0]) ? times[li] : li === 0 ? times : null;
    var pts = [], ts = [];
    line.forEach(function (c, k) {
      if (!Array.isArray(c)) return;
      pts.push([Number(c[1]), Number(c[0])]);
      ts.push(tl ? dwTime(tl[k]) : c.length >= 4 ? dwTime(c[3]) : NaN);
    });
    if (!ts.some(function (t) { return t > 0; }) && st > 0 && et > st && pts.length >= 2 && lines.length === 1) {
      var rel = pts.map(function () { return NaN; });
      fillTimes(pts, rel, (et - st) / 1000);
      ts = rel.map(function (s) { return st + s * 1000; });
    }
    if (g.type === 'MultiPoint') { pts.forEach(function (q, k) { L.P.add(ts[k], q[0], q[1], 0); }); return; }
    L.track({ name: String(name), type: String(type), app: '', file: file, pts: pts, ts: ts });
  });
}
// An activity file (TCX or FIT, which are always one activity; GPX here only from a ZIP's activity list).
function actTrack(name, buf, L, app) {
  var a = readActivity(name, buf);
  a.act = true; a.app = app || a.app || ''; a.file = name.replace(/^.*\//, '');
  L.track(a);
}
var LOC_RE = /\.(gpx|kml|kmz|geojson|tcx|fit)(\.gz)?$/i;
function isLocationName(name) { return /\.(json|geojson|jsonl|zip|gpx|kml|kmz|tcx|fit)(\.gz)?$/i.test(name); }
// One file's bytes (already gunzipped) into L. A KMZ is a ZIP holding the KML.
function readLocBytes(name, buf, L, app) {
  var n = name.replace(/\.gz$/i, '');
  if (/\.(tcx|fit)$/i.test(n)) { actTrack(n, buf, L, app); return Promise.resolve(); }
  if (/\.kmz$/i.test(n)) return zipEntries(new Blob([buf])).then(function (all) { return readZipLoc(new Blob([buf]), all, L, app, function () {}, 1); });
  var txt = new TextDecoder().decode(buf), file = n.replace(/^.*\//, '');
  if (/\.kml$/i.test(n)) readKml(txt, L, file);
  else if (/\.gpx$/i.test(n)) gpxTracks(L, file, app)(txt, true);
  else geoFeature(JSON.parse(txt), L, file);
  return Promise.resolve();
}
// Every location file in a ZIP (Garmin's account export keeps its activity files in ZIPs inside it).
function readZipLoc(file, all, L, app, onProgress, depth) {
  var jobs = all.filter(function (e) { return LOC_RE.test(e.name) || depth < 2 && /\.zip$/i.test(e.name); });
  if (!app && all.some(function (e) { return /(^|\/)DI_CONNECT\//.test(e.name); })) app = 'Garmin';
  if (!app && all.some(function (e) { return /(^|\/)Fitbit\//i.test(e.name); })) app = 'Fitbit';
  return jobs.reduce(function (pr, en, i) {
    return pr.then(function () {
      return zipRead(file, en).then(function (b) {
        if (/\.zip$/i.test(en.name)) { var blob = new Blob([b]); return zipEntries(blob).then(function (inner) { return readZipLoc(blob, inner, L, app, function () {}, depth + 1); }); }
        return maybeGunzip(en.name, b).then(function (b) { return readLocBytes(en.name, b, L, app); });
      }).catch(function () { /* a damaged or unreadable entry is skipped */ }).then(function () { if (i % 10 === 0) onProgress((i + 1) / jobs.length); });
    });
  }, Promise.resolve());
}
// A ZIP that could be Dawarich's: its account export (points/….jsonl) is, and a ZIP of GPX or GeoJSON
// files is when its first one was written by Dawarich (others, such as a ZIP of Komoot tours, are read
// as location files).
function dawarichZipCheck(file, all) {
  if (all.some(function (e) { return /(^|\/)points\/.*\.jsonl$/i.test(e.name); })) return Promise.resolve(true);
  var en = all.filter(function (e) { return /\.(geojson|json|gpx)$/i.test(e.name) && !/(^|\/)manifest\.json$/i.test(e.name); })[0];
  if (!en) return Promise.resolve(false);
  return zipStream(file, en).then(function (st) {
    var reader = st.getReader();
    return reader.read().then(function (r) {
      reader.cancel().catch(function () {});
      var head = r.value ? new TextDecoder().decode(r.value.slice(0, 4096)) : '', kind = dwSniff(en.name, head);
      return kind === 'gpx' || kind === 'geojson' && isDawarichHead(head);
    });
  }).catch(function () { return true; });
}
// Whether a JSON file is GeoJSON from somewhere other than Dawarich (which keeps its own label).
function isGeoJson(head) { return /^\s*\{[\s\S]*"type"\s*:\s*"(FeatureCollection|Feature)"/.test(head); }
function isDawarichHead(head) { return /"(battery_status|tracker_id|raw_data|import_id|ping)"\s*:/.test(head); }

function parseFile(file, onProgress) {
  if (/\.(zip|kmz)$/i.test(file.name)) return zipEntries(file).then(function (all) {
    if (/\.zip$/i.test(file.name) && isDawarichZip(all)) return dawarichZipCheck(file, all).then(function (dw) {
      if (dw) return parseDawarichZip(file, all, onProgress);
      var L = new LocFiles();
      return readZipLoc(file, all, L, '', onProgress, 0).then(function () { return L.finish(file.name); });
    });
    if (/\.zip$/i.test(file.name) && all.some(function (e) { return /(^|\/)activities\.csv$/i.test(e.name) || /(^|\/)activities\/[^/]+\.(gpx|tcx|fit)(\.gz)?$/i.test(e.name); })) return parseStravaZip(file, all, onProgress);
    var L = new LocFiles();
    return readZipLoc(file, all, L, '', onProgress, 0).then(function () { return L.finish(file.name); });
  });
  return file.slice(0, 4096).text().then(function (head) {
    var gz = /\.gz$/i.test(file.name), dw = gz ? null : dwSniff(file.name, head);
    if (dw === 'geojson' && !isDawarichHead(head)) dw = null;
    if (dw) return parseDawarichFile(file, dw, onProgress);
    var L = new LocFiles();
    // A GPX can be a log of years: read it as a stream.
    if (!gz && /\.gpx$/i.test(file.name)) return streamText(file.stream(), file.size, gpxTracks(L, file.name), onProgress).then(function () { return L.finish(file.name); });
    if (LOC_RE.test(file.name) || isGeoJson(head)) {
      return file.arrayBuffer().then(function (buf) { return maybeGunzip(file.name, buf); }).then(function (buf) {
        return readLocBytes(/\.json$/i.test(file.name) ? file.name.replace(/\.json$/i, '.geojson') : file.name, buf, L, '');
      }).then(function () { onProgress(1); return L.finish(file.name); });
    }
    var kind = sniff(head);
    if (!kind) throw new Error(NOT_TIMELINE);
    if (kind === 'records') return parseRecordsStream(file, onProgress);
    return file.text().then(function (txt) { onProgress(1); return parseTimeline(JSON.parse(txt)); });
  });
}

// ---------- trips Timeline merged ----------
// Timeline sometimes keeps a train ride, the wait at the station and the tram or walk after it as one
// trip ("In a vehicle"). splitPlan finds where such a trip should be cut, from its own GPS points:
// - a stop: points that stay within SPLIT_STOP_KM of each other for SPLIT_GAP_MS or more, or a gap of
//   SPLIT_GAP_MS or more between two points that only moved at walking pace while the trip around it
//   went much faster (the train arrived, then nothing until the tram);
// - a change of speed: a stretch at train or road speed (SPLIT_FAST_KMH and up, SPLIT_FAST_KM long)
//   next to one at walking or tram speed (under SPLIT_SLOW_KMH for SPLIT_SLOW_MS).
// near (optional) is { station(lat, lng, maxKm, bits), rail(lat, lng, bits) } from the station packs:
// a stop is placed at, and named after, the station it was at, and a cut at a station is sure.
// Returns [{ a, b, kind, sure, st, why }]: the leg before ends at point a and the next starts at point b
// (a === b for a change of speed). A cut is sure when it is at a station, or when the speed changes a
// lot at a stop (SPLIT_RATIO); the others are only offered.
var SPLIT_GAP_MS = 5 * 60000, SPLIT_STOP_KM = 0.35, SPLIT_FAST_KMH = 30, SPLIT_FAST_KM = 2, SPLIT_SLOW_KMH = 15, SPLIT_SLOW_MS = 5 * 60000;
var SPLIT_RATIO = 2.5, SPLIT_SAME = 1.6, SPLIT_LONG_MS = 15 * 60000, SPLIT_LEG_KM = 0.25, SPLIT_LEG_MS = 2 * 60000, SPLIT_MIN_MS = 12 * 60000;
var ST_TRAIN = 1, ST_TRAM = 2, ST_SUBWAY = 4, ST_LIGHT = 8, ST_ANY = 15;
function splitPlan(run, near) {
  var n = run.length, i, j, k;
  if (n < 4 || run[n - 1][0] - run[0][0] < SPLIT_MIN_MS) return [];
  var ll = run.map(function (r) { return r[1]; }), t = run.map(function (r) { return r[0]; });
  var cum = [0];
  for (i = 1; i < n; i++) cum.push(cum[i - 1] + km(ll[i - 1], ll[i]));
  if (cum[n - 1] < 2 * SPLIT_LEG_KM) return [];
  function kmh(a, b) { var h = (t[b] - t[a]) / 36e5; return h > 0 ? (cum[b] - cum[a]) / h : 0; }
  // The speed while moving over up to 10 minutes before point a (dir -1) or after it (dir 1).
  function around(a, dir) {
    var b = a;
    while (b + dir >= 0 && b + dir < n && Math.abs(t[b + dir] - t[a]) <= 10 * 60000) b += dir;
    return b === a ? 0 : dir < 0 ? kmh(b, a) : kmh(a, b);
  }
  // 1. Stops.
  var stops = [];
  for (i = 0; i < n - 1;) {
    j = i;
    while (j + 1 < n && km(ll[i], ll[j + 1]) <= SPLIT_STOP_KM) j++;
    if (j > i && t[j] - t[i] >= SPLIT_GAP_MS) { stops.push({ a: i, b: j, kind: 'stop' }); i = j; continue; }
    var dt = t[i + 1] - t[i], v = kmh(i, i + 1);
    if (dt >= SPLIT_GAP_MS && v < SPLIT_SLOW_KMH && v < 0.35 * Math.max(around(i, -1), around(i + 1, 1))) stops.push({ a: i, b: i + 1, kind: 'gap' });
    i++;
  }
  // 2. Changes of speed, between the stops: runs of fast (F), slow (S) and in-between (M) segments,
  // runs under 3 minutes taken into the longer run next to them.
  var cuts = [];
  function speedCuts(p0, p1) {
    var runs = [];
    for (k = p0; k < p1; k++) {
      var v = kmh(k, k + 1), c = v >= SPLIT_FAST_KMH ? 'F' : v < SPLIT_SLOW_KMH ? 'S' : 'M', L = runs[runs.length - 1];
      if (L && L.c === c) L.b = k + 1; else runs.push({ c: c, a: k, b: k + 1 });
    }
    for (;;) {
      var w = -1, wt = 3 * 60000;
      runs.forEach(function (r, x) { var d = t[r.b] - t[r.a]; if (runs.length > 1 && d < wt) { w = x; wt = d; } });
      if (w < 0) break;
      var r = runs[w], P = runs[w - 1], N = runs[w + 1], into = !P ? N : !N ? P : t[P.b] - t[P.a] >= t[N.b] - t[N.a] ? P : N;
      if (into === P) P.b = r.b; else N.a = r.a;
      runs.splice(w, 1);
      // Neighbours of one kind become one run.
      for (var q = runs.length - 1; q > 0; q--) if (runs[q].c === runs[q - 1].c) { runs[q - 1].b = runs[q].b; runs.splice(q, 1); }
    }
    for (var x = 1; x < runs.length; x++) {
      var A = runs[x - 1], B = runs[x], F = A.c === 'F' ? A : B, S = A.c === 'S' ? A : B;
      if (F === S || F.c !== 'F' || S.c !== 'S') continue;
      if (cum[F.b] - cum[F.a] < SPLIT_FAST_KM || t[S.b] - t[S.a] < SPLIT_SLOW_MS || cum[S.b] - cum[S.a] < SPLIT_LEG_KM) continue;
      if (kmh(S.a, S.b) >= kmh(F.a, F.b) / SPLIT_RATIO) continue;
      cuts.push({ a: B.a, b: B.a, kind: 'speed', fast: F, slow: S });
    }
  }
  var p = 0;
  stops.forEach(function (s) { if (s.a > p) speedCuts(p, s.a); p = s.b; });
  if (p < n - 1) speedCuts(p, n - 1);
  cuts = cuts.concat(stops).sort(function (x, y) { return x.a - y.a; });
  // 3. Legs too short to be a trip of their own lose their cut.
  var out = [], last = 0;
  cuts.forEach(function (c, x) {
    var next = x + 1 < cuts.length ? cuts[x + 1].a : n - 1;
    if (cum[c.a] - cum[last] < SPLIT_LEG_KM || t[c.a] - t[last] < SPLIT_LEG_MS) return;
    if (cum[next] - cum[c.b] < SPLIT_LEG_KM || t[next] - t[c.b] < SPLIT_LEG_MS) return;
    out.push(c); last = c.b;
  });
  // 4. Where each cut is, and how sure it is.
  return out.map(function (c, x) {
    var a0 = x ? out[x - 1].b : 0, b1 = x + 1 < out.length ? out[x + 1].a : n - 1;
    var vin = kmh(a0, c.a), vout = kmh(c.b, b1), ratio = Math.max(vin, vout) / Math.max(1, Math.min(vin, vout));
    var res = { a: c.a, b: c.b, kind: c.kind, sure: false, st: null, vin: vin, vout: vout };
    if (c.kind === 'speed' && near && near.station) {
      // The point nearest a station among those around the change of speed (a train slows into it).
      // A railway station first (the fast side was a train), else any stop.
      var best = null;
      [[ST_TRAIN, 0.8], [ST_ANY, 0.6]].forEach(function (w) {
        if (best) return;
        for (k = Math.max(a0 + 1, c.a - 2); k <= Math.min(b1 - 1, c.a + 2); k++) {
          var s = near.station(ll[k][0], ll[k][1], w[1], w[0]);
          if (s && (!best || s.d < best.s.d)) best = { k: k, s: s };
        }
      });
      if (best) { res.a = res.b = best.k; res.st = best.s; }
      // Sure when the fast side ran along railway lines (else it may be a drive into a city).
      var fast = c.fast, on = 0, all = 0;
      for (k = fast.a; k <= fast.b; k++) { all++; if (near.rail && near.rail(ll[k][0], ll[k][1], ST_TRAIN | ST_LIGHT | ST_SUBWAY)) on++; }
      res.sure = !!(best && all && on / all >= 0.6);
    } else if (c.kind !== 'speed') {
      var st = null;
      if (near && near.station) {
        // A stop: the station nearest the stop's points (a gap: near both ends of it, the arrival first).
        // Next to a train (one side at 30 km/h or more) a railway station first, else any stop.
        (Math.max(vin, vout) >= SPLIT_FAST_KMH ? [ST_TRAIN, ST_ANY] : [ST_ANY]).forEach(function (bits) {
          if (st) return;
          if (c.kind === 'stop') {
            for (k = c.a; k <= c.b; k++) { var s2 = near.station(ll[k][0], ll[k][1], 0.5, bits); if (s2 && (!st || s2.d < st.d)) st = s2; }
            return;
          }
          var sa = near.station(ll[c.a][0], ll[c.a][1], 2, bits), sb = near.station(ll[c.b][0], ll[c.b][1], 2, bits);
          [sa, sb].forEach(function (s3) {
            if (!s3) return;
            var da = km(ll[c.a], [s3.lat, s3.lng]), db = km(ll[c.b], [s3.lat, s3.lng]);
            if (Math.min(da, db) <= 1 && Math.max(da, db) <= 2 && (!st || da + db < st.sum)) st = Object.assign({}, s3, { sum: da + db });
          });
        });
      }
      res.st = st;
      // At a station with the same speed on both sides (one train, then another) it is only offered.
      res.sure = ratio >= SPLIT_RATIO || !!st && ratio >= SPLIT_SAME;
      // The same speed on both sides of a short stop away from any station: a train waiting at a
      // signal, a walk with a pause. Not worth a cut.
      if (!st && ratio < SPLIT_SAME && t[c.b] - t[c.a] < SPLIT_LONG_MS) res = null;
    }
    if (res) res.ratio = ratio;
    return res;
  }).filter(Boolean);
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = function (e) {
    var files = e.data.files;
    if (e.data.airports) MOVED_AIRPORTS = e.data.airports;
    (function next(i) {
      if (i >= files.length) { self.postMessage({ type: 'done' }); return; }
      var f = files[i], label = files.length > 1 ? ' (' + (i + 1) + ' of ' + files.length + ')' : '';
      self.postMessage({ type: 'progress', text: 'Reading ' + f.name + label + '…' });
      parseFile(f, function (p) {
        self.postMessage({ type: 'progress', text: 'Reading ' + f.name + label + ' · ' + Math.round(p * 100) + '%' });
      }).then(function (r) {
        // A file of GPS tracks can hold activities and a log of where you were: one result for each.
        [].concat(r).forEach(function (x) { x.name = f.name; self.postMessage({ type: 'file', result: x }); });
        next(i + 1);
      }).catch(function (err) {
        self.postMessage({ type: 'error', name: f.name, text: err && err.message || String(err), skipped: err && err.message === NOT_TIMELINE });
        next(i + 1);
      });
    })(0);
  };
}
if (typeof module !== 'undefined') module.exports = { TripIndex: TripIndex, VOTE_GROUP: VOTE_GROUP, GUESSED: GUESSED, CHECK_CONF: CHECK_CONF, profileMode: profileMode, PATH_TRIP: PATH_TRIP, JUMPS: JUMPS, cleanJumps: cleanJumps, netFixes: netFixes, jumpKeep: jumpKeep, parseTimeline: parseTimeline, withTrack: withTrack, mergeTracks: mergeTracks, RECORDS_GPS: RECORDS_GPS, MODES: MODES, normMode: normMode, km: km, SRC: SRC, NO_OFF: NO_OFF, parseFile: parseFile, dwBuild: dwBuild, LocFiles: LocFiles, gpxTracks: gpxTracks, readKml: readKml, geoFeature: geoFeature, readFit: readFit, isActivityTrack: isActivityTrack, appOf: appOf, DwPoints: DwPoints, dwPoint: dwPoint, STRAVA: STRAVA, SPORTS: SPORTS, stravaSport: stravaSport, splitPlan: splitPlan, retypeGuessed: retypeGuessed, pathKm: pathKm, setMovedAirports: function (L) { MOVED_AIRPORTS = L; } };
