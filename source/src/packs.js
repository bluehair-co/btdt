// ---------- station packs ----------
// A country's railway stations, tram and metro stops and its railway, tram and metro lines,
// simplified, built from OpenStreetMap by .github/workflows/station-packs.yml every three months
// and published on the repository's packs branch (source/packs/ has the format). A pack is only
// downloaded when you choose its country, which tells GitHub that country and nothing about your
// trips, and is kept in this browser (IndexedDB "btdt-packs") so it works offline. Packs place and
// name the stops where Timeline merged two trips (splitTrips), type their legs from the lines they
// follow, and draw a routine's line along the railway without asking OpenStreetMap (packLines).
var PACK_BASE = 'https://raw.githubusercontent.com/bluehair-co/btdt/packs/';
var PACKS = {};        // installed packs, by country code
var PK = null;         // the installed packs, ready to look things up in (packIndex)
var PACK_LIST = null;  // index.json from the packs branch, once fetched this visit
var PACK_KINDS = { 1: 'railway', 2: 'tram', 4: 'metro', 8: 'light rail' };

function packStore(mode, fn) { return withStore('btdt-packs', mode, fn); }
function packsLoad() {
  return packStore('readonly', function (s) { return s.getAll(); }).then(function (all) {
    PACKS = {};
    (all || []).forEach(function (p) { if (p && p.v === 1 && p.cc) PACKS[p.cc] = p; });
    PK = null;
  }).catch(function () { /* no packs */ });
}
function packCodes() { return Object.keys(PACKS).sort(); }
function packList() {
  if (PACK_LIST) return Promise.resolve(PACK_LIST);
  return fetch(PACK_BASE + 'index.json', { cache: 'no-cache' }).then(function (r) {
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }).then(function (j) { PACK_LIST = j && j.packs ? j : { packs: {} }; return PACK_LIST; });
}
// A file of the packs branch as an ArrayBuffer, telling onBytes(loaded, total) as it comes in
// (total from the server, else the size index.json gave, else 0).
function packFetch(path, size, onBytes) {
  return fetch(PACK_BASE + path, { cache: 'no-cache' }).then(function (r) {
    if (!r.ok) throw new Error('HTTP ' + r.status);
    var total = +r.headers.get('content-length') || size || 0;
    if (!r.body || !r.body.getReader || !onBytes) return r.arrayBuffer();
    var rd = r.body.getReader(), parts = [], got = 0;
    onBytes(0, total);
    function pump() {
      return rd.read().then(function (x) {
        if (x.done) {
          var buf = new Uint8Array(got), o = 0;
          parts.forEach(function (p) { buf.set(p, o); o += p.length; });
          return buf.buffer;
        }
        parts.push(x.value); got += x.value.length;
        onBytes(got, Math.max(total, got));
        return pump();
      });
    }
    return pump();
  });
}
function dlText(what, loaded, total) {
  return 'Downloading ' + what + '… ' + (total ? packSize(loaded) + ' of ' + packSize(total) + ' (' + Math.round(100 * loaded / total) + '%)' : packSize(loaded));
}
function packGet(cc, onBytes) {
  var x = PACK_LIST && PACK_LIST.packs[cc];
  return packFetch(cc + '.json.gz', x && x.bytes, onBytes).then(function (buf) {
    return gunzip(buf).then(function (raw) {
      var p = JSON.parse(new TextDecoder().decode(raw));
      if (!p || p.v !== 1 || p.cc !== cc) throw new Error('Not a station pack');
      p.bytes = buf.byteLength; p.got = Date.now();
      return packStore('readwrite', function (s) { return s.put(p, cc); }).then(function () { PACKS[cc] = p; PK = null; return p; });
    });
  });
}
function packRemove(cc) {
  return packStore('readwrite', function (s) { return s.delete(cc); }).then(function () { delete PACKS[cc]; PK = null; });
}
// Remove all downloaded packs: station and road packs, and the train and car lines kept from them. The
// snapping switches go off (there is nothing to snap to); trips, Your edits and the other settings stay.
function packsClearShow() {
  var b = $('packsClear');
  // Only while a list of packs shows: with snapping off there is nothing on the page it could be about.
  if (b) b.hidden = !(PREFS.trackSnap && packCodes().length) && !(roadOn() && Object.keys(ROAD_KEPT).length);
}
function packsRemoveAll() {
  var no = function () {};
  var done = [packStore('readwrite', function (s) { return s.clear(); }).catch(no), roadStore('readwrite', function (s) { return s.clear(); }).catch(no),
    withStore('btdt', 'readwrite', function (s) { return s.delete('routes'); }).catch(no)];
  PACKS = {}; PK = null; ROADS = {}; ROAD_KEPT = {}; RG = null; ROAD_CACHE = new Map(); TRACK_CACHE = new Map(); ROUTES_KEPT = null;
  PREFS.trackSnap = false; PREFS.roadSnap = false; PREFS.packAsked = []; PREFS.roadAsked = []; savePrefs();
  return Promise.all(done).then(function () { packsChanged(); roadSettings(); });
}
$('packsClear').addEventListener('click', packsRemoveAsk);
function packsRemoveAsk() {
  mrAsk({
    title: 'Remove all downloaded packs?',
    text: 'The station and road packs and the train and car lines kept from them are deleted from this device. Trips snapped to the railway and roads go back to their own lines. Your trips and edits are not affected.',
    buttons: [['Remove packs', 'danger', function () { return packsRemoveAll(); }], ['Cancel', 'quiet', null]]
  });
}
// Downloads the packs in ccs one after the other, then splits the trips again with them.
// note(text, frac): progress over all of them, by their sizes in index.json.
function packDownload(ccs, note, quiet) {
  var got = [], failed = [], sizes = ccs.map(function (cc) { var x = PACK_LIST && PACK_LIST.packs[cc]; return x && x.bytes || 0; });
  var all = sizes.reduce(function (a, b) { return a + b; }, 0), before = 0;
  return ccs.reduce(function (p, cc, k) {
    return p.then(function () {
      if (note) note('Downloading ' + packName(cc) + '…', all ? before / all : 0);
      return packGet(cc, note ? function (l, t) {
        var tot = all || t, done = before + l;
        note(dlText(packName(cc) + (ccs.length > 1 ? ' (' + (k + 1) + ' of ' + ccs.length + ')' : ''), all ? done : l, all ? Math.max(all, done) : t), tot ? (all ? done / Math.max(all, done) : l / t) : null);
      } : null).then(function () { got.push(cc); }, function () { failed.push(cc); }).then(function () { before += sizes[k]; });
    });
  }, Promise.resolve()).then(function () {
    if (note) note('', null);
    if (got.length && !quiet) packsChanged();
    return { got: got, failed: failed };
  });
}
function packName(cc) { var x = PACK_LIST && PACK_LIST.packs[cc]; return PACKS[cc] ? PACKS[cc].name : x ? x.name : country(cc) || cc; }
function packSize(b) { return b >= 1e6 ? fmt(b / 1e6, 1) + ' MB' : fmt(Math.max(1, Math.round(b / 1e3))) + ' kB'; }

// The installed packs decoded: stations in a grid of 0.01° cells, the cells (about 150 m, as in
// retypeGuessed) each kind of line runs through, and each pack's nodes and lines for routing.
function packIndex() {
  if (PK) return PK;
  var st = { lat: [], lng: [], k: [], name: [], cc: [] }, grid = new Map(), rail = new Map(), graphs = [];
  packCodes().forEach(function (cc) {
    var p = PACKS[cc], s = p.stations || [], la = 0, lo = 0, j;
    for (j = 0; j + 3 < s.length; j += 4) {
      la += s[j]; lo += s[j + 1];
      var x = st.lat.length, key = Math.floor(la / 1000) * 100000 + Math.floor(lo / 1000);
      st.lat.push(la / 1e5); st.lng.push(lo / 1e5); st.k.push(s[j + 2]); st.name.push(s[j + 3]); st.cc.push(cc);
      (grid.get(key) || grid.set(key, []).get(key)).push(x);
    }
    var nd = p.nodes || [], N = new Float64Array(nd.length);
    la = 0; lo = 0;
    for (j = 0; j + 1 < nd.length; j += 2) { la += nd[j]; lo += nd[j + 1]; N[j] = la / 1e5; N[j + 1] = lo / 1e5; }
    var lines = (p.lines || []).map(function (L) {
      var idx = [], v = 0;
      for (var q = 1; q < L.length; q++) { v += L[q]; idx.push(v); }
      var pts = idx.map(function (k) { return [N[2 * k], N[2 * k + 1]]; }), bit = L[0];
      densify(pts, 0.1, function (a, b, cs) { var c = cellKey(cellY(a), cellX(b, cs)); rail.set(c, (rail.get(c) || 0) | bit); });
      return { kind: bit, idx: idx };
    });
    graphs.push({ cc: cc, N: N, lines: lines });
  });
  // One routing graph for all the installed packs, so a line runs on across a border (Amsterdam –
  // Antwerpen with the Dutch and Belgian packs): their nodes one after the other, and a track that
  // ends at the border joined to the other pack's track there like any dead end (packLines).
  var tot = 0;
  graphs.forEach(function (g) { tot += g.N.length; });
  var NN = new Float64Array(tot), LL = [], spans = [], o = 0;
  graphs.forEach(function (g) {
    NN.set(g.N, o);
    var off = o / 2;
    spans.push([off, g.cc]);
    g.lines.forEach(function (L) { LL.push({ kind: L.kind, idx: L.idx.map(function (k) { return k + off; }) }); });
    o += g.N.length;
  });
  PK = { st: st, grid: grid, rail: rail, graphs: graphs.length ? [{ cc: packCodes().join('+'), N: NN, lines: LL, adj: {}, spans: spans }] : [] };
  return PK;
}
// The nearest station or stop of the kinds in bits within maxKm, or null.
function packStation(lat, lng, maxKm, bits) {
  var P = packIndex(), S = P.st, best = null;
  if (!S.lat.length) return null;
  var y0 = Math.floor(lat * 100), x0 = Math.floor(lng * 100), ry = Math.ceil(maxKm / 1.1), rx = Math.ceil(maxKm / (1.1 * Math.max(0.2, Math.cos(lat * Math.PI / 180))));
  for (var dy = -ry; dy <= ry; dy++) for (var dx = -rx; dx <= rx; dx++) {
    var c = P.grid.get((y0 + dy) * 100000 + x0 + dx);
    if (!c) continue;
    for (var q = 0; q < c.length; q++) {
      var x = c[q];
      if (!(S.k[x] & bits)) continue;
      var d = km([lat, lng], [S.lat[x], S.lng[x]]);
      if (d <= maxKm && (!best || d < best.d)) best = { lat: S.lat[x], lng: S.lng[x], name: S.name[x], k: S.k[x], cc: S.cc[x], d: d };
    }
  }
  return best;
}
// The kinds of line (bits) within about 150 to 300 m of a point.
function packRailBits(lat, lng) {
  var P = packIndex(), y = cellY(lat), x = cellX(lng, Math.max(0.2, Math.cos(lat * Math.PI / 180))), c = 0;
  for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) c |= P.rail.get(cellKey(y + dy, x + dx)) || 0;
  return c;
}
function packNear() {
  if (!packCodes().length) return null;
  packIndex();
  return { station: packStation, rail: function (lat, lng, bits) { return !!(packRailBits(lat, lng) & bits); } };
}
// The packs' word for where a stop was: "Amsterdam Centraal".
function packStopName(s) { return s && s.name ? s.name : s ? 'a ' + (PACK_KINDS[s.k & 1 ? 1 : s.k & 4 ? 4 : s.k & 8 ? 8 : 2] === 'railway' ? 'railway station' : PACK_KINDS[s.k & 4 ? 4 : s.k & 8 ? 8 : 2] + ' stop') : ''; }

// ---------- a routine's line along the railway ----------
// The kinds of line each type of routine can follow.
var PACK_MODE_BITS = { TRAIN: 1 | 8, TRAM: 2 | 8, SUBWAY: 4 | 8 };
// The ways along a pack's lines of the routine's type between the points nearest its two ends (each
// within 2 km), like Use the line from OpenStreetMap but without going online: the shortest, then
// up to three other ways (PACK_ALT) when the network has them, as for Amsterdam – Den Haag through
// Schiphol or through Haarlem. Each other way is found by making the ~150 m cells of the ways found
// so far 4 times as long to cross (so both tracks of a double line) and searching again; it is kept
// when at most 60% of it runs through cells of one found before and it is at most 1.6 times as long
// as the shortest. Each is named after a junction station only it
// passes ("via Haarlem and Leiden Centraal"): up to two, junctions first. All installed packs
// are one network, so a way can cross a border. [] when no installed pack covers both ends.
// The countries (packs) a way's nodes are in, in the order it passes them.
function packCcsOf(g, nodes) {
  var out = [];
  nodes.forEach(function (u) {
    var cc = g.spans[0][1];
    for (var k = 1; k < g.spans.length && g.spans[k][0] <= u; k++) cc = g.spans[k][1];
    if (out.indexOf(cc) < 0) out.push(cc);
  });
  return out;
}
function packNames(ccs) { var n = ccs.map(packName); return n.length > 1 ? n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1] : n[0] || ''; }
var PACK_GAP_KM = 0.05, PACK_ALT = { n: 4, tries: 8, penalty: 4, shared: 0.6, longer: 1.6 };
function packLines(mode, a, b) {
  var bits = PACK_MODE_BITS[mode];
  if (!bits || !packCodes().length) return [];
  var out = [];
  packIndex().graphs.forEach(function (g) {
    var adj = g.adj[bits];
    if (!adj) {
      adj = g.adj[bits] = new Map();
      g.lines.forEach(function (L) {
        if (!(L.kind & bits)) return;
        for (var q = 1; q < L.idx.length; q++) {
          var u = L.idx[q - 1], v = L.idx[q], w = km([g.N[2 * u], g.N[2 * u + 1]], [g.N[2 * v], g.N[2 * v + 1]]);
          (adj.get(u) || adj.set(u, []).get(u)).push(v, w);
          (adj.get(v) || adj.set(v, []).get(v)).push(u, w);
        }
      });
      // OpenStreetMap often joins a line to the next only through a crossover or siding, which
      // packs leave out: each dead end is joined to the nearest other track within 50 m, at the
      // nearest point of it (simplified tracks can have their points far apart), as edges to both
      // ends of that stretch.
      var cells = new Map(), segs = [];
      function cellOf(la, lo) { return Math.floor(la * 500) * 1e6 + Math.floor(lo * 300); }
      adj.forEach(function (e, u) {
        for (var q = 0; q < e.length; q += 2) {
          var v = e[q];
          if (v < u) continue;
          var s = segs.length, n = Math.max(1, Math.ceil(e[q + 1] / 0.1)), seen = {};
          segs.push(u, v, e[q + 1]);
          for (var j = 0; j <= n; j++) {
            var c = cellOf(g.N[2 * u] + (g.N[2 * v] - g.N[2 * u]) * j / n, g.N[2 * u + 1] + (g.N[2 * v + 1] - g.N[2 * u + 1]) * j / n);
            if (!seen[c]) { seen[c] = 1; (cells.get(c) || cells.set(c, []).get(c)).push(s); }
          }
        }
      });
      var links = [];
      adj.forEach(function (e, u) {
        // A dead end: one track out of it (a line drawn twice counts once).
        for (var q = 2; q < e.length; q += 2) if (e[q] !== e[0]) return;
        var la = g.N[2 * u], lo = g.N[2 * u + 1], c0 = cellOf(la, lo), best = null, bd = PACK_GAP_KM, cs = Math.cos(la * Math.PI / 180), done = {};
        for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) (cells.get(c0 + dy * 1e6 + dx) || []).forEach(function (s) {
          if (done[s]) return;
          done[s] = 1;
          var p = segs[s], r = segs[s + 1];
          if (p === u || r === u || p === e[0] || r === e[0]) return;
          // The nearest point of the stretch p–r, in km on a flat map.
          var ax = (g.N[2 * p + 1] - lo) * 111.32 * cs, ay = (g.N[2 * p] - la) * 110.57, bx = (g.N[2 * r + 1] - lo) * 111.32 * cs, by = (g.N[2 * r] - la) * 110.57;
          var ex = bx - ax, ey = by - ay, L = ex * ex + ey * ey, f = L ? Math.max(0, Math.min(1, -(ax * ex + ay * ey) / L)) : 0;
          var d = Math.hypot(ax + f * ex, ay + f * ey);
          if (d < bd) { bd = d; best = [p, r, f * segs[s + 2], (1 - f) * segs[s + 2]]; }
        });
        if (best) links.push([u, bd, best]);
      });
      links.forEach(function (l) {
        var u = l[0], d = l[1], b = l[2];
        adj.get(u).push(b[0], d + b[2], b[1], d + b[3]);
        adj.get(b[0]).push(u, d + b[2]); adj.get(b[1]).push(u, d + b[3]);
      });
    }
    // The track points near an end: all within 400 m, or 150 m further than the nearest (up to 1 km),
    // each with how far off it is (up to 2 km). A station where lines from two sides end on their own platforms
    // (a terminus like Den Haag Centraal) is reached from either side.
    // Track points in cells of 0.02° (about 2 km), to find those near an end without going through them all.
    var ng = g.ng && g.ng[bits];
    if (!ng) {
      ng = (g.ng || (g.ng = {}))[bits] = new Map();
      adj.forEach(function (_, u) { var c = Math.floor(g.N[2 * u] * 50) * 1e5 + Math.floor(g.N[2 * u + 1] * 50); (ng.get(c) || ng.set(c, []).get(c)).push(u); });
    }
    function ends(p) {
      var all = [], bd = 2, y = Math.floor(p[0] * 50), x = Math.floor(p[1] * 50), rx = Math.ceil(1 / Math.max(0.2, Math.cos(p[0] * Math.PI / 180)));
      for (var dy = -1; dy <= 1; dy++) for (var dx = -rx; dx <= rx; dx++) (ng.get((y + dy) * 1e5 + x + dx) || []).forEach(function (u) {
        var d = km(p, [g.N[2 * u], g.N[2 * u + 1]]);
        if (d <= 2) { all.push([u, d]); if (d < bd) bd = d; }
      });
      var r = Math.min(2, Math.max(0.4, bd + 0.15)), m = new Map();
      all.forEach(function (x) { if (x[1] <= r) m.set(x[0], x[1]); });
      return m.size ? { m: m, d: bd } : null;
    }
    var A = ends(a), B = ends(b);
    if (!A || !B) return;
    // The ~150 m cells a stretch or a way runs through: the other track of a double line is in the
    // same cells, so it counts as the same way.
    function midCell(u, v) { var la = (g.N[2 * u] + g.N[2 * v]) / 2; return cellKey(cellY(la), cellX((g.N[2 * u + 1] + g.N[2 * v + 1]) / 2, Math.max(0.2, Math.cos(la * Math.PI / 180)))); }
    function wayCells(w) {
      var s = [], set = new Set();
      densify(w.nodes.map(function (u) { return [g.N[2 * u], g.N[2 * u + 1]]; }), 0.05, function (la, lo, cs) { var c = cellKey(cellY(la), cellX(lo, cs)); s.push(c); set.add(c); });
      w.samples = s; w.cells = set;
    }
    // Dijkstra with a binary heap of [distance, node] from all the start's points (off the track
    // counting double), each edge's length times its penalty, to the nearest of the end's points.
    function shortest(pen) {
      var dist = new Map(), prev = new Map(), heap = [], goal = -1, gd = Infinity;
      function push(x) { heap.push(x); var k = heap.length - 1; while (k > 0) { var p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; var t = heap[p]; heap[p] = heap[k]; heap[k] = t; k = p; } }
      function pop() { var top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; var k = 0; for (;;) { var l = 2 * k + 1, r = l + 1, m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; var t = heap[m]; heap[m] = heap[k]; heap[k] = t; k = m; } } return top; }
      A.m.forEach(function (d0, u) { dist.set(u, 2 * d0); push([2 * d0, u]); });
      while (heap.length) {
        var h = pop(), d = h[0], u = h[1];
        if (d > dist.get(u)) continue;
        if (d >= gd) break;
        if (B.m.has(u) && d + 2 * B.m.get(u) < gd) { gd = d + 2 * B.m.get(u); goal = u; }
        var e = adj.get(u) || [];
        for (var q = 0; q < e.length; q += 2) {
          var v = e[q], nd = d + e[q + 1] * (pen.size ? pen.get(midCell(u, v)) || 1 : 1);
          if (!dist.has(v) || nd < dist.get(v)) { dist.set(v, nd); prev.set(v, u); push([nd, v]); }
        }
      }
      if (goal < 0) return null;
      var nodes = [], u2 = goal;
      while (u2 !== undefined) { nodes.push(u2); u2 = prev.get(u2); }
      nodes.reverse();
      if (nodes.length < 2) return null;
      var len = 0;
      for (var k = 1; k < nodes.length; k++) len += km([g.N[2 * nodes[k - 1]], g.N[2 * nodes[k - 1] + 1]], [g.N[2 * nodes[k]], g.N[2 * nodes[k] + 1]]);
      var w = { nodes: nodes, km: len };
      wayCells(w);
      return w;
    }
    var pen = new Map(), ways = [], first = shortest(pen);
    if (!first) return;
    ways.push(first);
    for (var tr = 0; tr < PACK_ALT.tries && ways.length < PACK_ALT.n; tr++) {
      ways[ways.length - 1].cells.forEach(function (c) { pen.set(c, (pen.get(c) || 1) * PACK_ALT.penalty); });
      var w2 = shortest(pen);
      if (!w2 || w2.km > first.km * PACK_ALT.longer) break;
      var fresh = ways.every(function (w) {
        var sh = 0;
        w2.samples.forEach(function (c) { if (w.cells.has(c)) sh++; });
        return sh <= PACK_ALT.shared * w2.samples.length;
      });
      if (fresh) ways.push(w2);
    }
    // The stations each way passes, in order, and which of them are junctions (3 or more ways out
    // of a node within 500 m), to name the ways after.
    var kind = mode === 'TRAIN' ? 1 : mode === 'TRAM' ? 2 | 8 : 4 | 8;
    ways.forEach(function (w) {
      var seen = {}, list = [], pts = w.nodes.map(function (u) { return [g.N[2 * u], g.N[2 * u + 1]]; }), k = 0;
      densify(pts, 0.05, function (la, lo) {
        k++;
        var s = packStation(la, lo, kind === 1 ? 0.3 : 0.15, kind);
        // Not the stations at the two ends.
        if (!s || !s.name || seen[s.name] || km([s.lat, s.lng], a) < 1 || km([s.lat, s.lng], b) < 1) return;
        seen[s.name] = 1;
        var jn = w.nodes.some(function (x) {
          var e = adj.get(x) || [], nb = {};
          for (var q = 0; q < e.length; q += 2) nb[e[q]] = 1;
          return Object.keys(nb).length >= 3 && km([s.lat, s.lng], [g.N[2 * x], g.N[2 * x + 1]]) <= 0.5;
        });
        list.push({ name: s.name, jn: jn, k: k });
      });
      w.stations = list; w.names = seen; w.nk = k;
    });
    var label = 'Along the ' + (mode === 'TRAIN' ? 'railway' : mode === 'TRAM' ? 'tram lines' : 'metro lines');
    ways.forEach(function (w, n) {
      var via = '';
      if (ways.length > 1) {
        // Stations on this way only, junctions first, nearest the middle of the way next.
        var own = w.stations.filter(function (s) { return ways.every(function (o) { return o === w || !o.names[s.name]; }); });
        own.sort(function (x, y) { return (y.jn - x.jn) || Math.abs(x.k - w.nk / 2) - Math.abs(y.k - w.nk / 2); });
        var two = own.slice(0, 2).sort(function (x, y) { return x.k - y.k; });
        via = two.length ? 'via ' + two.map(function (s) { return s.name; }).join(' and ') : n ? 'other way ' + n : 'shortest';
      }
      var pts = w.nodes.map(function (u) { return [g.N[2 * u], g.N[2 * u + 1]]; });
      var ccs = packCcsOf(g, w.nodes);
      out.push({ id: 'pack:' + ccs.join('+') + (n ? ':' + n : ''), name: via ? label + ' ' + via : label + ' (' + packNames(ccs) + ' station pack' + (ccs.length > 1 ? 's' : '') + ')', pts: pts, km: w.km, off: A.d + B.d, polyline: mrEncodePolyline(pts), pack: ccs[0], packs: ccs, n: n });
    });
  });
  return out;
}

// ---------- after a change of packs ----------
// The trips are split again with the packs there are now, keeping the filters and period.
function packsChanged() {
  PK = null;
  working('Updating trips with the station packs…', function () {
    refreshData();
    renderPacks();
  });
}
// setData again from what was loaded, keeping the filters (new types, sports and gear switched on).
function refreshData() {
  if (!RAW) return;
  var oldF = F, oldM = M, oldCC = D && D.ccList;
  // Trips are numbered again: an open trip's details would point at another trip.
  if (openId === 'tripSheet') closeSheets(true);
  // The map stays where it is: you're likely fixing more trips in the same spot.
  mapKeep = !!oldF;
  setData(RAW);
  if (!oldF || !oldM) { mapKeep = false; return; }
  ['dm', 'one', 'unit', 'from', 'to', 'h0', 'h1', 'guess', 'src', 'years', 'months', 'dows'].forEach(function (k) { F[k] = oldF[k]; });
  F.modes = new Set(M.modes.filter(function (m) { return oldF.modes.has(m) || oldM.modes.indexOf(m) < 0; }));
  F.sports = new Set(M.sports.filter(function (s) { return oldF.sports.has(s) || oldM.sports.indexOf(s) < 0; }));
  if (oldCC && oldF.countries.size !== oldM.countries.length) {
    var codes = {};
    oldF.countries.forEach(function (k) { codes[oldCC[k]] = 1; });
    F.countries = new Set(M.countries.filter(function (k) { return codes[D.ccList[k]]; }));
    if (!F.countries.size) F.countries = new Set(M.countries);
  }
  if (F.guess === 'check' && !M.nCheck) F.guess = 'all';
  syncFilterUI();
  apply();
  // The period is the one the map showed, so it isn't fitted again when the map is next drawn.
  if (mapKeep) fitKey = mapFitKey();
  mapKeep = false;
}

// ---------- Settings: Country packs ----------
// Stations and roads work the same way. Each has its snapping switch at the top; the packs and Add a
// country show only while it is on (switching off keeps the packs, just out of sight). Adding a country
// (or switching on with no pack yet) opens a dialog to choose one; the download and the snapping then
// show in the pill (packsGet).
var CP = { kind: null, going: false };
function cpStatus(html) { $('cpStatus').hidden = !html; $('cpStatus').innerHTML = html || ''; }
function cpOpen(kind) {
  var d = $('cpDlg'), sel = $('cpSel'), rail = kind === 'rail', have = {};
  CP.kind = kind; CP.going = false;
  $('cpIcon').innerHTML = icon(rail ? 'TRAIN' : 'CAR');
  $('cpTitle').textContent = rail ? 'Add a station pack' : 'Add a road pack';
  $('cpText').textContent = rail ? 'Pick a country. Its stations and railways are downloaded once and kept on this device.' : 'Pick a country, state or province. Its main roads are downloaded once and kept on this device.';
  sel.hidden = true; sel.setAttribute('aria-label', rail ? 'Country' : 'Country, state or province');
  $('cpGo').disabled = true;
  cpStatus(spinLine('Getting the list of countries…'));
  packCodes().forEach(function (cc) { have[cc] = 1; });
  (rail ? packOptions(sel, have) : roadOptions(sel)).then(function (n) {
    cpStatus(n ? '' : 'You have every pack there is.');
    sel.hidden = !n;
    if (n) sel.focus();
  }, function () { cpStatus('The list of packs couldn’t load. Check your internet connection and try again.'); });
  if (!d.open) d.showModal();
}
$('cpSel').addEventListener('change', function () { $('cpGo').disabled = !this.value; });
$('cpGo').addEventListener('click', function () {
  var key = $('cpSel').value, rail = CP.kind === 'rail';
  if (!key) return;
  CP.going = true;
  $('cpDlg').close();
  packsGet(rail ? [key] : [], rail ? [] : [key]);
});
$('cpClose').addEventListener('click', function () { $('cpDlg').close(); });
$('cpDlg').addEventListener('close', function () {
  var kind = CP.kind;
  CP.kind = null;
  if (CP.going) return;
  // Switched on but no pack chosen: the switch goes off again.
  if (kind === 'rail' && !packCodes().length && PREFS.trackSnap) { PREFS.trackSnap = false; savePrefs(); }
  renderPacks(); roadSettings();
});
// Downloads station packs (ccs) and road packs (rks) with one pill, then snaps the trips with them, and says
// in a message what came of it. You can go on using the app during the download.
// done (optional) runs once they are in, before the message.
function packsGet(ccs, rks, done) {
  var bad = { rail: [], road: [] }, got = { rail: [], road: [] };
  var note = function (t, f) { if (t) spinPill('packPill', t, f); };
  spinPill('packPill', 'Waiting to download…');
  (ccs.length ? packDownload(ccs, note, true) : Promise.resolve({ got: [], failed: [] })).then(function (r) {
    got.rail = r.got; bad.rail = r.failed;
    return rks.length ? roadDownload(rks, note, true) : { got: [], failed: [] };
  }).then(function (r) {
    got.road = r.got; bad.road = r.failed;
    spinPill('packPill', null);
    if (got.rail.length) { if (!PREFS.trackSnap) { PREFS.trackSnap = true; savePrefs(); } packsChanged(); }
    if (got.road.length) roadPacksChanged();
    var t0 = Date.now();
    (function wait() {
      if ((WORKING.n || TRACK_RUN || ROAD_RUN || ROAD_WAIT) && Date.now() - t0 < 6e5) { setTimeout(wait, 400); return; }
      if (!got.rail.length && ccs.length && !packCodes().length) { PREFS.trackSnap = false; savePrefs(); }
      trackSettings(); roadSettings(); renderPacks();
      var names = function (o) { return o.rail.map(packName).concat(o.road.map(roadLabel)); }, no = names(bad), n = got.rail.length + got.road.length;
      if (no.length) {
        toast((no.length > 2 ? fmt(no.length) + ' packs' : no.join(' and ')) + ' couldn’t be downloaded. Check your internet connection.', ['Try again', function () { packsGet(bad.rail, bad.road, done); }]);
        return;
      }
      if (done) done();
      var notes = [got.rail.length ? $('trackNote').textContent : '', got.road.length ? $('roadNote').textContent : ''].filter(Boolean).join(' ');
      toast((n === 1 ? names(got)[0] + ' is ready.' : 'Your ' + fmt(n) + ' packs are ready.') + (notes ? ' ' + notes : ''), openId === 'cleanupSheet' ? null : ['Trip clean-up', function () { openMenuPage('cleanupSheet'); }]);
    })();
  });
}
// Snapping switched off: the packs stay on the device, out of sight, so this is the moment to offer removing them.
function packsOffToast() {
  if (PREFS.trackSnap && packCodes().length || roadOn() && Object.keys(ROAD_KEPT).length) return;
  if (packCodes().length || Object.keys(ROAD_KEPT).length) toast('Your packs stay on this device', ['Remove packs', packsRemoveAsk]);
}
function renderPacks() {
  var box = $('packList');
  if (!box) return;
  var ccs = packCodes();
  box.innerHTML = ccs.map(function (cc) {
    var p = PACKS[cc], x = PACK_LIST && PACK_LIST.packs[cc], newer = x && x.built && p.built && x.built > p.built;
    return '<li><span class="file-txt"><b>' + flag(cc) + ' ' + esc(p.name || cc) + '</b></span>' +
      '<span class="pack-acts">' + (newer ? '<button type="button" class="link-btn" data-pack-act="update" data-cc="' + cc + '">Update</button>' : '') + '<button type="button" class="link-btn" data-pack-act="remove" data-cc="' + cc + '">Remove</button></span></li>';
  }).join('');
  box.hidden = !ccs.length;
  $('packOn').hidden = !PREFS.trackSnap;
  packsClearShow();
  trackSettings();
}
function packOptions(sel, have) {
  return packList().then(function (L) {
    var rows = Object.keys(L.packs).filter(function (cc) { return !have[cc]; }).sort(function (a, b) { return String(L.packs[a].name).localeCompare(L.packs[b].name); });
    sel.innerHTML = '<option value="">Choose a country…</option>' + rows.map(function (cc) { return '<option value="' + cc + '">' + esc(L.packs[cc].name) + ' (' + packSize(L.packs[cc].bytes) + ')</option>'; }).join('');
    return rows.length;
  });
}
$('packAdd').addEventListener('click', function () { cpOpen('rail'); });
$('packList').addEventListener('click', function (ev) {
  var b = ev.target.closest('[data-pack-act]');
  if (!b) return;
  var cc = b.dataset.cc;
  if (b.dataset.packAct === 'remove') packRemove(cc).then(function () { packsChanged(); });
  else packsGet([cc], []);
});

// ---------- offered on a trip they'd help ----------
// Does the place at (la, lo), in country cc, lie in road pack key? A country's by its code, a state's or
// province's by its box (which also covers parts of neighbouring countries, so the country counts too).
function roadPackAt(key, la, lo, cc) {
  var x = roadAvail()[key], b = x.bbox;
  if (!x.cc) return cc === key;
  return !!b && cc === x.cc && la >= b[0] && la <= b[2] && lo >= b[1] && lo <= b[3];
}
var HINT_RAIL = { TRAIN: 1, TRAM: 1, SUBWAY: 1 };
// On a train or car trip, the pack for where it is when you don't have it. Not now is remembered per pack.
function packHint(i) {
  var m = MODES[D.mode[i]], rail = !!HINT_RAIL[m];
  // One question at a time: not beside Is this the right transport?
  if (DEMO || !navigator.onLine || mrCheck(i) || !rail && !ROAD_MODES[m]) return;
  var ends = [[D.from[2 * i], D.from[2 * i + 1], D.ccList[D.cs[i]]], [D.to[2 * i], D.to[2 * i + 1], D.ccList[D.ce[i]]]];
  var data = D;
  packList().then(function (L) {
    var box = $('packHint');
    if (!box || D !== data || !PAGE || PAGE.key !== 't' + i) return;
    var keys = (rail ? Object.keys(L.packs).filter(function (cc) { return !PACKS[cc] && (PREFS.packAsked || []).indexOf(cc) < 0 && ends.some(function (e) { return e[2] === cc; }); })
      : Object.keys(roadAvail()).filter(function (k) { return !ROAD_KEPT[k] && (PREFS.roadAsked || []).indexOf(k) < 0 && ends.some(function (e) { return roadPackAt(k, e[0], e[1], e[2]); }); })).slice(0, 4);
    if (!keys.length) return;
    var bytes = 0;
    keys.forEach(function (k) { bytes += (rail ? L.packs[k] : roadAvail()[k]).bytes || 0; });
    var names = keys.map(rail ? function (k) { return L.packs[k].name; } : roadName), where = esc(names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0]);
    var pack = (rail ? 'station pack' : 'road pack') + (keys.length > 1 ? 's' : '');
    box.innerHTML = notice(rail ? 'Draw this trip along the railway?' : 'Draw this trip along the roads?',
      infoMore('Download the ' + pack + ' (' + where + ', ' + packSize(bytes) + ')' + (rail ? ' to see your train trips on the tracks, split where you changed trains.' : ' to see your car trips on the roads you drove.'),
        $('packOfferInfo').textContent), [
        btn('Download', { kind: 'primary', attrs: { 'data-hint': 'get' } }),
        btn('Not now', { kind: 'quiet', attrs: { 'data-hint': 'no' } }),
        btn('More packs…', { kind: 'quiet', attrs: { 'data-hint': 'all' } })]);
    box.onclick = function (ev) {
      var b = ev.target.closest('[data-hint]');
      if (!b) return;
      box.innerHTML = '';
      if (b.dataset.hint === 'all') { packOffer(); return; }
      var k = rail ? 'packAsked' : 'roadAsked';
      if (b.dataset.hint === 'no') { PREFS[k] = (PREFS[k] || []).concat(keys); savePrefs(); return; }
      packsGet(rail ? keys : [], rail ? [] : keys, tripAgain(i));
    };
  }).catch(function () { /* offline: offered next time */ });
}
// Trips are numbered again once a pack is in, and an open trip closes with it: this finds trip i by when it
// started and opens it again, unless you went somewhere else meanwhile.
function tripAgain(i) {
  var t0 = D.start[i], on = tab;
  return function () {
    var k = D.start.indexOf(t0);
    if (k >= 0 && !openId && tab === on) openTrip(k);
  };
}
// The station and road packs for where all your trips are that you don't have yet, most trips first,
// ticked when they hold a twentieth of your trips (car trips, for roads) or more.
function packOffer() {
  if (!D || DEMO || !navigator.onLine) return;
  var count = {}, tot = 0, cars = [];
  for (var i = 0; i < D.day.length; i++) {
    if (isDup(i) || MODES[D.mode[i]] === 'FLYING') continue;
    var a = D.ccList[D.cs[i]], b = D.ccList[D.ce[i]];
    if (a) count[a] = (count[a] || 0) + 1;
    if (b && b !== a) count[b] = (count[b] || 0) + 1;
    tot++;
    if (ROAD_MODES[MODES[D.mode[i]]]) cars.push(i);
  }
  packList().then(function (L) {
    var ccs = Object.keys(count).filter(function (cc) { return L.packs[cc] && !PACKS[cc] && count[cc] >= 3; })
      .sort(function (a, b) { return count[b] - count[a]; }).slice(0, 12);
    // Road packs: a country's by its car trips, a state's or province's by car trips starting or ending in its box.
    var av = roadAvail(), rc = {};
    Object.keys(av).forEach(function (key) {
      if (ROAD_KEPT[key]) return;
      var n = 0;
      cars.forEach(function (i) {
        if (roadPackAt(key, D.from[2 * i], D.from[2 * i + 1], D.ccList[D.cs[i]]) || roadPackAt(key, D.to[2 * i], D.to[2 * i + 1], D.ccList[D.ce[i]])) n++;
      });
      if (n >= 3) rc[key] = n;
    });
    var rks = Object.keys(rc).sort(function (a, b) { return rc[b] - rc[a]; }).slice(0, 12);
    if (!ccs.length && !rks.length) return;
    function row(v, label, n, bytes, on) { return switchRow(label, { after: ' <span class="fine">' + tripsText(n) + ' · ' + packSize(bytes) + '</span>', attrs: { value: v }, checked: on }); }
    function part(icon, title, rows) { return '<div class="cp-part"><div class="info-head pack-head"><span data-icon="' + icon + '"></span><h3>' + title + '</h3></div>' + rows + '</div>'; }
    var both = ccs.length && rks.length;
    $('packOfferList').innerHTML =
      (ccs.length ? part('TRAIN', 'Station packs', ccs.map(function (cc) { return row('s:' + cc, flag(cc) + ' ' + esc(L.packs[cc].name), count[cc], L.packs[cc].bytes, count[cc] >= tot / 20); }).join('')) : '') +
      (rks.length ? part('CAR', 'Road packs', rks.map(function (k) { return row('r:' + k, roadFlag(k) + ' ' + esc(roadLabel(k)), rc[k], av[k].bytes, rc[k] >= cars.length / 20); }).join('')) : '');
    fillIcons($('packOfferList'));
    $('packDlgTitle').textContent = both ? 'Download packs for your trips?' : ccs.length ? 'Download station packs?' : 'Download road packs?';
    $('packOfferMsg').textContent = '';
    var dlg = $('packDlg');
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  }).catch(function () { toast('The list of packs couldn’t load. Check your internet connection and try again.'); });
}
function packOfferClose() {
  var dlg = $('packDlg');
  if (dlg.close) dlg.close(); else dlg.removeAttribute('open');
}
$('packOfferNo').addEventListener('click', packOfferClose);
$('packDlg').addEventListener('cancel', function (e) { e.preventDefault(); packOfferClose(); });
$('packOfferYes').addEventListener('click', function () {
  var on = Array.prototype.map.call($('packOfferList').querySelectorAll('input:checked'), function (x) { return x.value; });
  var ccs = on.filter(function (v) { return v[0] === 's'; }).map(function (v) { return v.slice(2); }), rks = on.filter(function (v) { return v[0] === 'r'; }).map(function (v) { return v.slice(2); });
  if (!on.length) { packOfferClose(); return; }
  packOfferClose();
  packsGet(ccs, rks);
});
// ---------- naming the stops and airports in Regular places ----------
// A spot you pass through can be named from what is there, as if you had given it a name and kind:
// - An airport (from the airports built into the app, so no pack is needed) when the middle of its
//   stays is within 2 km of a big airport's point, 1.5 km of a medium one or 1 km of a small one,
//   and stays there last 6 hours or less on average: an Airport, "Amsterdam Airport (AMS)".
// - Else, with a station pack, a station when stays last 30 minutes or less on average and it is
//   within 200 m of a railway station (their point can sit far from the platforms) or 80 m of a
//   tram, metro or light rail stop: a Transport stop with the station's name.
// It takes that name when Takeout gave none, its icon (plane, train, tram or metro) in teal on pins,
// lists and its page, and counts as that kind in Time by kind of place. An edits rule, Home and Near
// home always win. Worked out once per spot for the data shown, from all its stays.
var STOP_TRAIN_KM = 0.2, STOP_TRAM_KM = 0.08, STOP_MAX_MS = 30 * 6e4, AIRPORT_MAX_MS = 6 * 36e5;
var AIRPORT_KM = { 0.6: 1, 0.8: 1.5, 1: 2 };
function airportAt(lat, lng) {
  if (!AP) buildAirports();
  var best = null, bd = Infinity, la = Math.floor(lat), lo = Math.floor(lng);
  for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
    var cell = AP.grid[(la + dy) + ',' + (((lo + dx + 180) % 360 + 360) % 360 - 180)];
    if (!cell) continue;
    for (var k = 0; k < cell.length; k++) {
      var a = cell[k], d = km([lat, lng], [a.lat, a.lng]);
      if (d <= AIRPORT_KM[a.w] && d < bd) { bd = d; best = a; }
    }
  }
  return best && { name: best.city.replace(/\s*\(.*$/, '').replace(/,.*$/, '') + ' Airport (' + best.code + ')', role: 'airport', ic: 'FLYING', kind: 'Airport', d: bd, airport: true };
}
function spotStopKey(key) {
  if (!D || !D.vs || !D.vs.length) return null;
  spotKey(0);
  if (!D.stopBy || D.stopFor !== D.skey) {
    // Stays, time and centre per spot, over all the data shown.
    var by = {};
    for (var v = 0; v < D.vs.length; v++) if (D.pv[v] >= 0) {
      var k = D.skey[v], o = by[k] || (by[k] = { n: 0, ms: 0, la: 0, lo: 0, out: D.pv[v] === D.home });
      o.n++; o.ms += D.ve[v] - D.vs[v]; o.la += D.vll[2 * v]; o.lo += D.vll[2 * v + 1];
    }
    D.stopBy = by; D.stopFor = D.skey; D.stopOf = {};
  }
  if (key in D.stopOf) return D.stopOf[key];
  var t = D.stopBy[key], st = null;
  // Not home, nor near it, nor a place you named.
  if (t && !t.out && key !== homeSpot() && key.slice(0, 3) !== 'mr:') {
    var la = t.la / t.n, lo = t.lo / t.n, avg = t.ms / t.n;
    if (avg <= AIRPORT_MAX_MS) st = airportAt(la, lo);
    if (!st && avg <= STOP_MAX_MS && packCodes().length) {
      st = packStation(la, lo, STOP_TRAIN_KM, 1) || packStation(la, lo, STOP_TRAM_KM, 2 | 4 | 8);
      if (st && st.name) {
        st.role = 'transit';
        st.ic = st.k & 1 ? 'TRAIN' : st.k & 4 ? 'SUBWAY' : 'TRAM';
        st.kind = st.k & 1 ? 'Railway station' : st.k & 4 ? 'Metro station' : st.k & 8 ? 'Light rail stop' : 'Tram stop';
      } else st = null;
    }
  }
  return (D.stopOf[key] = st);
}
// The stop or airport a spot is, when no Your edits rule names it.
function spotStop(s) { return !s || s.home || s.nearHome || mrRuleOf(s) ? null : spotStopKey(s.key); }
// How many spots are stops or airports, for Time by kind of place.
function stopSpots() {
  if (!D || !D.vs || !D.vs.length) return 0;
  spotStopKey('');
  var n = 0;
  for (var k in D.stopBy) if (spotStopKey(k)) n++;
  return n;
}

// ---------- saved routes ----------
// The lines trips were drawn along (train trips on the tracks, car trips on the roads) are kept on
// this device between visits (IndexedDB 'btdt', key 'routes'), so opening the app needn't work them
// out again: only new trips, or trips you changed, are. Each set is kept with the packs it came from
// (railSig, roadSig): with another pack, or one updated, they are worked out afresh. A trip is found
// by tripSig: its start, end, ends and GPS points, so any change to the trip (Ignore GPS points, a
// place that moved, a split) works it out again too. Only the lines are kept, never your trips.
var ROUTES_V = 1, ROUTES_T = 0, ROUTES_KEPT = null;
function railSig() { return ROUTES_V + '|' + packCodes().map(function (cc) { var p = PACKS[cc]; return cc + ':' + (p.built || '') + ':' + (p.bytes || ''); }).join(','); }
function roadSig() { return ROUTES_V + '|' + Object.keys(ROADS).sort().map(function (cc) { var p = ROADS[cc]; return cc + ':' + (p.built || '') + ':' + (p.bytes || ''); }).join(','); }
function tripSig(i) {
  var a = D.pathOff[i], b = D.pathOff[i + 1], P = D.pathPts, h = 0;
  for (var q = 2 * a; q < 2 * b; q++) h = (Math.imul(h, 31) + Math.round(P[q] * 1e5)) | 0;
  var r = function (x) { return Math.round(x * 1e4); };
  return D.start[i] + ',' + D.end[i] + ',' + (b - a) + ',' + h + ',' + r(D.from[2 * i]) + ',' + r(D.from[2 * i + 1]) + ',' + r(D.to[2 * i]) + ',' + r(D.to[2 * i + 1]);
}
// After the packs are read: the routes saved for them.
function routesLoad() {
  return withStore('btdt', 'readonly', function (s) { return s.get('routes'); }).then(function (x) {
    if (!x || x.v !== ROUTES_V) return;
    ROUTES_KEPT = x;
    if (x.rail && x.rail.m && x.rail.sig === railSig()) { TRACK_CACHE = x.rail.m; TRACK_CACHE.sig = x.rail.sig; }
    if (x.road && x.road.m && x.road.sig === roadSig() && !ROAD_CACHE.size) ROAD_CACHE = x.road.m;
  }).catch(function () { /* worked out again */ });
}
// After a run of working routes out: saved a moment later, with only the trips still drawn
// (TRACK_SEEN, ROAD_SEEN: the last time the rules were applied). A set that's switched off keeps
// what was saved for it.
function routesSave() {
  clearTimeout(ROUTES_T);
  ROUTES_T = setTimeout(function () {
    if (DEMO) return;
    function keep(m, seen) { if (!seen) return m; var o = new Map(); m.forEach(function (v, k) { if (seen.has(k)) o.set(k, v); }); return o; }
    var old = ROUTES_KEPT || {};
    var x = { v: ROUTES_V,
      rail: trackOn() ? { sig: railSig(), m: keep(TRACK_CACHE, TRACK_SEEN) } : old.rail || null,
      road: roadOn() && RG ? { sig: roadSig(), m: keep(ROAD_CACHE, ROAD_SEEN) } : old.road || null };
    ROUTES_KEPT = x;
    withStore('btdt', 'readwrite', function (s) { return s.put(x, 'routes'); }).catch(function () { /* kept for this visit */ });
  }, 1500);
}
