// ---------- state ----------
var D = null;   // all trips and stays (typed arrays), with Strava laid over Google Timeline
var RAW = null; // the same as loaded and saved, before Strava is laid over
var M = null;   // facts about D: years, modes, countries, days
var F = null;   // the filters, shared by every tab
var sel = new Int32Array(0), selV = new Int32Array(0);   // trips and stays that pass, oldest first
var applyCount = 0;   // goes up each time filters or the period are applied
var tab = 'map';
var dirty = { map: true, insights: true, timeline: true };
var mq = window.matchMedia('(min-width: 960px)');
function wide() { return mq.matches; }
var coarse = window.matchMedia('(pointer: coarse)').matches;

function localHour(ms, off) {
  if (off != null && off !== NO_OFF) return new Date(ms + off * 60000).getUTCHours();
  return new Date(ms).getHours();
}

// Fills in what older saved imports lack: times along the GPS track and the stays.
function upgrade(R) {
  var n = R.day.length;
  if (!R.pathOff) { R.pathOff = new Uint32Array(n + 1); R.pathPts = new Float32Array(0); }
  if (!R.pathT || R.pathT.length !== R.pathPts.length / 2) {
    var t = new Float32Array(R.pathPts.length / 2);
    for (var i = 0; i < n; i++) {
      var o0 = R.pathOff[i], o1 = R.pathOff[i + 1], dur = Math.max(0, (R.end[i] - R.start[i]) / 1000);
      for (var q = o0; q < o1; q++) t[q] = o1 - o0 > 1 ? dur * (q - o0) / (o1 - o0 - 1) : 0;
    }
    R.pathT = t;
  }
  if (!R.vs) {
    R.vs = new Float64Array(0); R.ve = new Float64Array(0); R.vday = new Int32Array(0); R.voff = new Int16Array(0);
    R.vll = new Float32Array(0); R.vtype = new Uint8Array(0); R.vname = []; R.vsrcs = new Uint8Array(0);
  }
  // Google's place ID for each stay; data saved before it was kept has none until the file is loaded again.
  if (!R.vpid) R.vpid = [];
  // Google's home and work tags aren't used (see Collector.visit); clear them from data saved before.
  if (R.vtype) R.vtype.fill(0);
  if (!R.files) R.files = [];
  // Bad GPS jumps come out of trips saved before BT•DT looked for them too (it changes nothing the second time).
  cleanJumps(R);
  fillOffsets(R);
  if (R.strava) fillOffsets(R.strava);
  return R;
}
// Takeout's Semantic Location History, Records.json and Strava write times in UTC with no
// offset, which would show them in this browser's time zone. Give those trips and stays the
// offset of the time zone where they started, and the date they started on there.
function fillOffsets(R) {
  var zc = {};
  function offAt(lat, lng, ms) {
    if (!isFinite(lat) || !isFinite(lng)) return NO_OFF;
    var key = lat.toFixed(2) + ',' + lng.toFixed(2), z = zc[key];
    if (z === undefined) z = zc[key] = zoneAt(lat, lng);
    var o = z ? zoneOffset(z, ms) : null;
    return o == null ? NO_OFF : o;
  }
  // Google's on-device Timeline.json writes the home time zone's winter time on some older
  // trips, wherever they were (UTC+1 for Spain in September, and also UTC+1 for a trip in
  // Canada). Two cases are that mistake, and get the place's offset instead:
  // - the file's offset is the place's offset in the other half of the year but not on the day;
  // - the file's offset is two hours or more from the place's, which no zone border explains.
  // A smaller difference is left as the file says, as the place's zone can be off by an hour
  // near the zone borders inside a country. An offset that matches where the trip ended
  // (a flight, a trip across a border) is left too.
  function wrongSeason(off, lat, lng, ms, lat2, lng2) {
    var o = offAt(lat, lng, ms);
    if (o === NO_OFF || o === off) return NO_OFF;
    if (lat2 != null && offAt(lat2, lng2, ms) === off) return NO_OFF;
    if (Math.abs(off - o) >= 120) return o;
    var y = new Date(ms).getUTCFullYear();
    return off === offAt(lat, lng, Date.UTC(y, 0, 15)) || off === offAt(lat, lng, Date.UTC(y, 6, 15)) ? o : NO_OFF;
  }
  var i, o;
  for (i = 0; R.off && i < R.off.length; i++) {
    if (R.off[i] !== NO_OFF) {
      o = wrongSeason(R.off[i], R.from[2 * i], R.from[2 * i + 1], R.start[i], R.to[2 * i], R.to[2 * i + 1]);
      if (o !== NO_OFF) { R.off[i] = o; R.day[i] = Math.floor((R.start[i] + o * 60000) / 864e5); }
      continue;
    }
    o = offAt(R.from[2 * i], R.from[2 * i + 1], R.start[i]);
    if (o === NO_OFF) o = offAt(R.to[2 * i], R.to[2 * i + 1], R.start[i]);
    if (o !== NO_OFF) { R.off[i] = o; R.day[i] = Math.floor((R.start[i] + o * 60000) / 864e5); }
  }
  for (i = 0; R.voff && i < R.voff.length; i++) {
    if (R.voff[i] !== NO_OFF) {
      o = wrongSeason(R.voff[i], R.vll[2 * i], R.vll[2 * i + 1], R.vs[i]);
      if (o !== NO_OFF) { R.voff[i] = o; R.vday[i] = Math.floor((R.vs[i] + o * 60000) / 864e5); }
      continue;
    }
    o = offAt(R.vll[2 * i], R.vll[2 * i + 1], R.vs[i]);
    if (o !== NO_OFF) { R.voff[i] = o; R.vday[i] = Math.floor((R.vs[i] + o * 60000) / 864e5); }
  }
}

function tagCountries() {
  var n = D.day.length, nv = D.vs.length, idx = {}, cache = {};
  D.ccList = []; D.ccCount = []; D.cs = new Uint16Array(n); D.ce = new Uint16Array(n); D.vcc = new Uint16Array(nv);
  function code(lat, lng) {
    var key = isFinite(lat) ? lat.toFixed(2) + ',' + lng.toFixed(2) : '?';
    var cc = cache[key];
    if (cc === undefined) cc = cache[key] = isFinite(lat) ? countryAt(lat, lng) : '';
    if (idx[cc] === undefined) { idx[cc] = D.ccList.length; D.ccList.push(cc); D.ccCount.push(0); }
    return idx[cc];
  }
  for (var i = 0; i < n; i++) {
    var a = code(D.from[2 * i], D.from[2 * i + 1]), b = code(D.to[2 * i], D.to[2 * i + 1]);
    D.cs[i] = a; D.ce[i] = b;
    D.ccCount[a]++; if (b !== a) D.ccCount[b]++;
  }
  for (var v = 0; v < nv; v++) { var c = code(D.vll[2 * v], D.vll[2 * v + 1]); D.vcc[v] = c; D.ccCount[c]++; }
}

// Strava types an earlier version didn't know are matched again, so a newly added sport
// shows up without loading the export again.
function rematchSports(S) {
  if (!S || !S.stype) return;
  for (var i = 0; i < S.stype.length; i++) {
    if (S.sport[i] || !S.stype[i]) continue;
    var st = stravaSport(S.stype[i]);
    // The activity file's own type, when activities.csv gave one BT•DT doesn't know (see pickType).
    if (!st.sport && S.smeta && S.smeta[i] && S.smeta[i].fileType) { st = stravaSport(S.smeta[i].fileType); if (st.sport) S.smeta[i].typeUsed = S.smeta[i].fileType; }
    if (!st.sport) continue;
    S.sport[i] = st.sport; S.mode[i] = MODE_IDX[st.mode]; S.est[i] &= ~GUESSED; S.stype[i] = '';
  }
}
// The types and Strava sports there are trips of (after Your edits corrections), for M and the filters.
function modeStats() {
  var present = {}, sp = {}, plain = {};
  for (var i = 0; i < D.day.length; i++) {
    present[MODES[D.mode[i]]] = 1;
    if (D.sport[i]) sp[D.sport[i]] = (sp[D.sport[i]] || 0) + 1;
    else plain[MODES[D.mode[i]]] = 1;
  }
  return { modes: MODES.filter(function (m) { return present[m]; }), sports: Object.keys(sp).map(Number).sort(function (a, b) { return a - b; }), sportN: sp, plain: plain };
}
// Timeline often writes one stay as two or more in a row: the first ends the very moment the next
// starts, at the same place (the second may have a place ID or a name the first lacks). They are
// joined into one stay across the whole time, on D only (RAW keeps what was read). Stays join when
// the gap is at most JOIN_GAP_MS, they are within JOIN_KM of each other, and their place IDs agree
// (one may have none). The joined stay takes the first one's start, the latest end, and the place ID,
// name (any of theirs) and position of the one that has an ID (else a name, else the longer stay).
var JOIN_GAP_MS = 60000, JOIN_KM = 0.1;
function joinStays(R) {
  var nv = R.vs ? R.vs.length : 0, i, ord = [];
  if (nv < 2) return R;
  var lost = [];
  for (i = 0; i < nv; i++) if (isFinite(R.vll[2 * i])) ord.push(i); else lost.push(i);
  ord.sort(function (a, b) { return R.vs[a] - R.vs[b] || R.ve[a] - R.ve[b]; });
  var groups = [], cur = null;
  function pid(v) { return R.vpid && R.vpid[v] ? R.vpid[v] : ''; }
  function joins(g, v) {
    var last = g.v[g.v.length - 1];
    if (R.vs[v] - g.end > JOIN_GAP_MS || R.vs[v] < R.vs[last]) return false;
    if (R.vsrcs && R.vsrcs[v] !== R.vsrcs[last]) return false;
    if (km([R.vll[2 * v], R.vll[2 * v + 1]], [R.vll[2 * last], R.vll[2 * last + 1]]) > JOIN_KM) return false;
    var a = pid(v);
    return !(a && g.pid && a !== g.pid);
  }
  ord.forEach(function (v) {
    if (cur && joins(cur, v)) { cur.v.push(v); cur.end = Math.max(cur.end, R.ve[v]); if (!cur.pid) cur.pid = pid(v); }
    else { cur = { v: [v], end: R.ve[v], pid: pid(v) }; groups.push(cur); }
  });
  if (groups.length === ord.length) return R;
  // Stays without a position stay as they are.
  lost.forEach(function (v) { groups.push({ v: [v], end: R.ve[v], pid: pid(v) }); });
  var m = groups.length, O = Object.assign({}, R), at = {};
  function pick(key, w, ctor) {
    var a = R[key];
    if (a == null) return a;
    if (Array.isArray(a)) return groups.map(function (g) { return a[g.lead]; });
    var b = new (ctor || a.constructor)(m * w);
    groups.forEach(function (g, j) { for (var q = 0; q < w; q++) b[w * j + q] = a[w * g.lead + q]; });
    return b;
  }
  groups.forEach(function (g) {
    var best = g.v[0], bestScore = -1;
    g.v.forEach(function (v) {
      var score = (pid(v) ? 2e15 : 0) + (R.vname && R.vname[v] ? 1e15 : 0) + (R.ve[v] - R.vs[v]);
      if (score > bestScore) { bestScore = score; best = v; }
    });
    g.lead = best;
  });
  O.vs = Float64Array.from(groups.map(function (g) { return R.vs[g.v[0]]; }));
  O.ve = Float64Array.from(groups.map(function (g) { return g.end; }));
  O.vday = pick('vday', 1); O.voff = pick('voff', 1); O.vll = pick('vll', 2);
  groups.forEach(function (g, j) { O.vday[j] = R.vday[g.v[0]]; O.voff[j] = R.voff[g.v[0]]; });
  O.vtype = pick('vtype', 1); O.vname = pick('vname', 1) || []; O.vpid = pick('vpid', 1) || []; O.vgoog = pick('vgoog', 2); O.vsrcs = pick('vsrcs', 1);
  return O;
}
function setData(R) { runAll(setDataSteps(R)); }
// setData a slice at a time (runSoon), for when the loader shows: while it runs, BUILDING is set,
// and a reapply of the rules asked for meanwhile (a road pack ready) waits until it's done.
var BUILDING = null;
function setDataSoon(R) {
  var b = BUILDING = {};
  function done() { if (BUILDING === b) BUILDING = null; }
  // The rules are applied again in slices too, the loader still showing, until nothing more asks.
  function more(ran) {
    if (!b.again || !D) { done(); if (ran && D) mrReapplied(); return; }
    b.again = false;
    return runSoon(mrCorrectSteps()).then(function () { return more(true); });
  }
  return runSoon(setDataSteps(R)).then(function () { return more(false); }).catch(function (e) { done(); throw e; });
}
function* setDataSteps(R) {
  loadStep('Reading your trips');
  RAW = upgrade(R);
  rematchSports(RAW.strava);
  D = withStrava(RAW);
  yield;
  // Your edits corrections change types on D, never on what is saved: D gets its own copy of RAW's fields.
  if (D === RAW) D = Object.assign({}, RAW);
  // Trips Timeline merged are split into their legs (split.js), on D only.
  D = splitTrips(D);
  // Walks you made stays (Your edits corrections with then.stay): their stays join the stays here.
  D = mrStayInject(D);
  // Stays Timeline wrote in pieces (and walks made stays) that run into each other become one.
  D = joinStays(D);
  yield;
  $('app').classList.remove('no-data');
  var n = D.day.length, nv = D.vs.length, i, yc = {};
  if (!D.sport) D.sport = new Uint8Array(n);
  D.base = { mode: D.mode, est: D.est, sport: D.sport, stype: D.stype, km: D.km, pathPts: D.pathPts, pathT: D.pathT, pathOff: D.pathOff, from: D.from, to: D.to, vll: D.vll,
    start: D.start, end: D.end, vs: D.vs, ve: D.ve };
  D.order = Int32Array.from(Array.from({ length: n }, function (_, k) { return k; }).sort(function (a, b) { return D.start[a] - D.start[b]; }));
  D.year = new Int16Array(n); D.month = new Int8Array(n); D.dow = new Int8Array(n); D.hour = new Int8Array(n);
  for (i = 0; i < n; i++) {
    var x = dayToDate(D.day[i]);
    D.year[i] = x.getUTCFullYear(); D.month[i] = x.getUTCMonth(); D.dow[i] = x.getUTCDay();
    D.hour[i] = localHour(D.start[i], D.off[i]);
    yc[D.year[i]] = 1;
  }
  yield;
  loadStep(MR && MR.on ? 'Applying your ' + mrCount(MR.doc) : 'Cleaning up GPS points');
  yield* mrCorrectSteps();
  loadStep('Working out places and countries');
  var ms = modeStats();
  D.vyear = new Int16Array(nv); D.vmonth = new Int8Array(nv); D.vdow = new Int8Array(nv);
  for (i = 0; i < nv; i++) {
    var y = dayToDate(D.vday[i]);
    D.vyear[i] = y.getUTCFullYear(); D.vmonth[i] = y.getUTCMonth(); D.vdow[i] = y.getUTCDay();
    yc[D.vyear[i]] = 1;
  }
  D.vorder = Int32Array.from(Array.from({ length: nv }, function (_, k) { return k; }).sort(function (a, b) { return D.vs[a] - D.vs[b]; }));
  yield;
  tagCountries();
  D.places = null; D.home = undefined; D.spotN = null; D.homeSpot = undefined; D.skey = null;
  var minD = Infinity, maxD = -Infinity;
  for (i = 0; i < n; i++) { if (D.day[i] < minD) minD = D.day[i]; if (D.day[i] > maxD) maxD = D.day[i]; }
  for (i = 0; i < nv; i++) { if (D.vday[i] < minD) minD = D.vday[i]; if (D.vday[i] > maxD) maxD = D.vday[i]; }
  if (!isFinite(minD)) minD = maxD = Math.floor(Date.now() / 864e5);
  buildGear();
  yield;
  mrApplyPlaces();
  var anyGuess = mrAnyGuess();
  M = {
    years: Object.keys(yc).map(Number).sort(function (a, b) { return a - b; }),
    modes: ms.modes,
    countries: D.ccList.map(function (_, k) { return k; }).filter(function (k) { return D.ccCount[k] > 0; })
      .sort(function (a, b) { return D.ccCount[b] - D.ccCount[a]; }),
    minD: minD, maxD: maxD, anyGuess: anyGuess, nCheck: mrCheckCount(), navDays: [],
    // Strava sports present, by mode, in the order SPORTS lists them.
    sports: ms.sports, sportN: ms.sportN,
    // Modes with trips that have no sport (from Timeline, or a Strava type BT•DT doesn't know).
    plain: ms.plain,
    // Gear from Strava (see buildGear): index 0 is trips with no gear.
    gear: GEAR, gearMode: GEAR_MODE
  };
  F = defaultFilters();
  buildFilterUI();
  loadStep('Drawing your map');
  yield;
  mapReset();
  apply();
  yield;
  renderSettings();
}

// ---------- Strava names and gear ----------
// What activities.csv (or the activity file) says about a Strava trip: its name, description
// and gear. Data loaded before these were kept still has activities.csv's first columns.
function stravaInfo(i) {
  var m = D.smeta && D.smeta[i];
  if (!m) return null;
  var c = m.csv || {};
  return { name: m.name || c['Activity Name'] || '', desc: m.desc || c['Activity Description'] || '', gear: m.gear || c['Activity Gear'] || '', info: m.gearInfo || null };
}
// Where a recorded activity came from: the app or device that wrote its file (Strava, Garmin,
// Komoot…), '' when its file doesn't say. Activities saved before other apps were read are Strava's.
function actApp(i) { var m = D.smeta && D.smeta[i]; return m && m.app != null ? m.app : 'Strava'; }
function actFrom(i) { var a = actApp(i); return a ? 'on ' + a : 'in an activity file'; }
// What the recorded activities are called in the filters and messages: the app's name when they all
// come from one, else Activities.
function actsLabel(st) { var k = st && st.apps ? Object.keys(st.apps) : ['Strava']; return k.length === 1 && k[0] ? k[0] : 'Activities'; }
function recName(i) { var s = D.est[i] & STRAVA && stravaInfo(i); return s && s.name || ''; }
// A trip's title: the one an edits correction gives it, else its activity's name.
function tripName(i) { return D.mrName && D.mrName[i] ? D.mrName[i].name : recName(i); }
// Gear kinds by name, brand or model: front-loading cargo bikes and the Halfbike.
var CARGO_RE = /cargo|bakfiets|urban ?arrow|babboe|bullitt|long ?john|christiania|riese|\bgsd\b|douze|carqon|packster|triobike|workcycles|load ?60|load ?75|\bbakfi/i;
var HALFBIKE_RE = /half ?bike|kolelinia/i;
var STRIDA_RE = /strida/i;
var GEAR = [{ name: 'No gear', n: 0 }];
// Kinds that are bikes (their gear counts as cycling), and the kind gear gets from its type when
// nothing names one.
var BIKE_KIND = { bike: 1, strida: 1, halfbike: 1, cargo: 1 };
var GEAR_MODE_KIND = { CAR: 'car', MOTORCYCLE: 'motorbike', BOAT: 'boat', SKIING: 'skis' };
// D.gear numbers each trip's gear (0 = none). A gear's kind comes from bikes.csv and shoes.csv when
// the export had them, else from what it was used for; its mode is the one it was used for most.
function buildGear() {
  var n = D.day.length, by = {}, i;
  GEAR = [{ name: 'No gear', n: 0 }];
  D.gear = new Uint16Array(n);
  for (i = 0; i < n; i++) {
    var s = D.est[i] & STRAVA && !isDup(i) ? stravaInfo(i) : null, name = s && s.gear;
    if (!name) { if (!isDup(i)) GEAR[0].n++; continue; }
    var g = by[name];
    if (!g) { g = by[name] = GEAR.length; GEAR.push({ name: name, n: 0, modes: {}, info: s.info }); }
    var x = GEAR[g], m = MODES[D.mode[i]];
    if (s.info && !x.info) x.info = s.info;
    D.gear[i] = g; x.n++; x.modes[m] = (x.modes[m] || 0) + 1;
  }
  // Gear from Your edits (see mrApplyGear): a period's gear joins Strava's when it names it, else it is
  // a gear of its own, with the kind the rule gives.
  var before = new Uint16Array(D.gear);
  mrApplyGear(by, function (name, kind, mode) {
    var g = by[name];
    if (!g) { g = by[name] = GEAR.length; GEAR.push({ name: name, n: 0, modes: {}, info: null, rule: true }); }
    if (kind && !GEAR[g].ruleKind) GEAR[g].ruleKind = kind === 'ebike' ? 'bike' : kind;
    if (mode && !GEAR[g].ruleMode) GEAR[g].ruleMode = mode;
    return g;
  });
  for (i = 0; i < n; i++) {
    if (D.gear[i] === before[i]) continue;
    if (before[i]) GEAR[before[i]].n--; else GEAR[0].n--;
    var y = GEAR[D.gear[i]], mm = MODES[D.mode[i]];
    y.n++; y.modes[mm] = (y.modes[mm] || 0) + 1;
  }
  for (var k = 1; k < GEAR.length; k++) {
    var x_ = GEAR[k], best = null;
    for (var mm in x_.modes) if (!best || x_.modes[mm] > x_.modes[best]) best = mm;
    if (!best) best = x_.ruleMode || 'CYCLING';
    x_.mode = best;
    var words = x_.name + ' ' + (x_.info ? x_.info.brand + ' ' + x_.info.model : ''), kind = x_.ruleKind || x_.info && x_.info.kind;
    // Bike names only on bikes: a car called "Cargo" stays a car.
    var bikeish = kind === 'bike' || !kind && best === 'CYCLING';
    if (bikeish && HALFBIKE_RE.test(words)) kind = 'halfbike';
    else if (bikeish && STRIDA_RE.test(words)) kind = 'strida';
    else if (bikeish && CARGO_RE.test(words)) kind = 'cargo';
    else if (!kind) kind = groupOf(best).key === 'bike' ? 'bike' : groupOf(best).key === 'foot' ? 'shoe' : GEAR_MODE_KIND[best] || 'other';
    x_.kind = kind;
    if (BIKE_KIND[kind]) x_.mode = 'CYCLING';
  }
  // Each type's gear, most used first: their chips sit under the type in Filters.
  GEAR_MODE = {};
  gearOrder().forEach(function (g) { var mi = MODE_IDX[GEAR[g].mode]; (GEAR_MODE[mi] || (GEAR_MODE[mi] = [])).push(g); });
  // What each gear chip's trips are filed under (Strava sports, or types for trips without one), so
  // ticking a gear can turn those on; FREE is what trips outside every gear chip use.
  GEAR_USE = {}; GEAR_FREE = { sports: {}, modes: {} };
  for (i = 0; i < n; i++) {
    if (isDup(i)) continue;
    var gk = D.gear[i] || (GEAR_MODE[D.mode[i]] ? NO_GEAR + D.mode[i] : 0);
    var u = gk ? GEAR_USE[gk] || (GEAR_USE[gk] = { sports: {}, modes: {} }) : GEAR_FREE;
    if (D.sport && D.sport[i]) u.sports[D.sport[i]] = 1; else u.modes[MODES[D.mode[i]]] = 1;
  }
}
// Gear filter values: each gear's number, and NO_GEAR + a type's index for that type's trips
// without gear (only for types that have gear).
var NO_GEAR = 1000, GEAR_MODE = {}, GEAR_USE = {}, GEAR_FREE = { sports: {}, modes: {} };
// Ticking a gear on turns on the sports and types its trips are under, so they show; ticking it
// off turns off the ones no other ticked gear (and no trip outside the gear chips) needs.
function toggleGear(g) {
  var u = GEAR_USE[g] || { sports: {}, modes: {} }, k;
  if (!F.gear.has(g)) {
    F.gear.add(g);
    for (k in u.sports) F.sports.add(+k);
    for (k in u.modes) F.modes.add(k);
    return;
  }
  F.gear.delete(g);
  function needed(kind, key) {
    if (GEAR_FREE[kind][key]) return true;
    for (var h in GEAR_USE) if (F.gear.has(+h) && GEAR_USE[h][kind][key]) return true;
    return false;
  }
  for (k in u.sports) if (!needed('sports', k)) F.sports.delete(+k);
  for (k in u.modes) if (!needed('modes', k)) F.modes.delete(k);
}
// Ticking a Strava sport on when none of the gear its trips use is ticked ticks all of that gear,
// so the sport's trips show.
function sportOn(sp) {
  var keys = Object.keys(GEAR_USE).filter(function (h) { return GEAR_USE[h].sports[sp]; });
  if (keys.length && !keys.some(function (h) { return F.gear.has(+h); })) keys.forEach(function (h) { F.gear.add(+h); });
}
function gearIds() {
  var out = GEAR.map(function (_, k) { return k; }).slice(1);
  Object.keys(GEAR_MODE).forEach(function (mi) { out.push(NO_GEAR + +mi); });
  return out;
}
function gearlessN(m) {
  var mi = MODE_IDX[m], c = 0;
  for (var i = 0; i < D.day.length; i++) if (!D.gear[i] && D.mode[i] === mi && !isDup(i)) c++;
  return c;
}
function gearName(g) { return g >= NO_GEAR ? 'No gear (' + (LABEL[MODES[g - NO_GEAR]] || MODES[g - NO_GEAR]) + ')' : GEAR[g].name; }
// Gear most used first.
function gearOrder() { return GEAR.map(function (_, k) { return k; }).slice(1).sort(function (a, b) { return GEAR[b].n - GEAR[a].n; }); }
function gearIcon(g) {
  var x = GEAR[g];
  return x.kind === 'halfbike' ? 'halfbike' : x.kind === 'strida' ? 'strida' : x.kind === 'cargo' ? 'cargobike' : x.kind === 'bike' ? 'CYCLING' : x.kind === 'shoe' ? (x.mode === 'WALKING' ? 'WALKING' : 'RUNNING') : x.mode || 'OTHER';
}
var GEAR_KIND = { halfbike: 'Halfbike', strida: 'Strida', cargo: 'Cargo bike', bike: 'Bike', shoe: 'Shoes', car: 'Car', petrol: 'Petrol car', diesel: 'Diesel car', hybrid: 'Hybrid car', ev: 'Electric car', motorbike: 'Motorbike',
  scooter: 'Scooter', boat: 'Boat', sailboat: 'Sailing boat', kayak: 'Kayak or canoe', sup: 'Paddleboard', skis: 'Skis', snowboard: 'Snowboard' };
function gearKind(g) { var x = GEAR[g]; return GEAR_KIND[x.kind] || LABEL[x.mode] || 'Gear'; }

// ---------- filters ----------
var modeTreeOpen = {};
// The app opens on the last 7 days. If nothing was recorded in them (an older export),
// it shows the last 7 days in the data instead.
function lastWeek() {
  var today = todayDay(), end = today;
  if (M.maxD < today - 6) end = M.maxD;
  return [end - 6, end];
}
// The app opens on the period navigator at this week. If nothing was recorded in the last
// 7 days (an older export), it opens on the week of the latest day with data instead.
// Navigator in Filters goes back to this.
function navHome() {
  var today = todayDay();
  return M.maxD < today - 6 ? M.maxD : today;
}
function defaultFilters() {
  var wk = lastWeek();
  return {
    dm: DEMO ? 'all' : 'one', one: navHome(), unit: 'week', from: wk[0], to: wk[1],
    years: new Set(M.years), months: new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]), dows: new Set([0, 1, 2, 3, 4, 5, 6]),
    h0: 0, h1: 24, modes: new Set(M.modes), sports: new Set(M.sports), countries: new Set(M.countries), guess: 'all', src: 'all',
    gear: new Set(gearIds()), q: ''
  };
}
// How many filters are in use. The period isn't one: the navigator shows it, and you browse with it.
function activeFilters() {
  var k = 0;
  if (F.years.size !== M.years.length) k++;
  if (F.months.size !== 12) k++;
  if (F.dows.size !== 7) k++;
  if (F.h0 !== 0 || F.h1 !== 24) k++;
  if (F.modes.size !== M.modes.length || F.sports.size !== M.sports.length || F.gear.size !== gearIds().length) k++;
  if (F.countries.size !== M.countries.length) k++;
  if (F.guess !== 'all') k++;
  if (F.src !== 'all') k++;
  if (F.q) k++;
  return k;
}
// Years and months only apply to All, and days of the week to All and Date range: a date
// range, the last 7 days or a single day, week, month or year already say which days, so
// those filters are hidden and turned back to everything there (or they would quietly leave
// out days you can't see).
function ymFilters() { return F.dm === 'all'; }
function calFilters() { return F.dm === 'all' || F.dm === 'range'; }
function allCalendar() {
  if (!ymFilters()) { F.years = new Set(M.years); F.months = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]); }
  if (!calFilters()) F.dows = new Set([0, 1, 2, 3, 4, 5, 6]);
}
function hourOk(h) {
  if (F.h0 === 0 && F.h1 === 24) return true;
  return F.h0 < F.h1 ? h >= F.h0 && h < F.h1 : h >= F.h0 || h < F.h1;
}
// A transport, sport or gear filter picks trips, not where you were: stays and the days between
// records have no type or gear, so countries then count only the trips that pass.
function tripsOnly() { return F.modes.size !== M.modes.length || F.sports.size !== M.sports.length || F.gear.size !== gearIds().length; }
function dayOk(d) {
  if (F.dm === 'one') return F.unit === 'day' ? d === F.one : d >= periodStart(F.one, F.unit) && d <= periodEnd(F.one, F.unit);
  if (F.dm === 'range' || F.dm === 'week') return d >= F.from && d <= F.to;
  return true;
}
function apply() {
  var ord = D.order, out = [], nav = {}, k, i;
  var modeOk = MODES.map(function (m) { return F.modes.has(m); });
  var allCC = F.countries.size === M.countries.length, anyHour = F.h0 === 0 && F.h1 === 24, allGear = F.gear.size === gearIds().length;
  // The search (in Filters and above the Timeline): trips whose title, places or type hold every word,
  // and stays at a place whose name does (tlMatch). Names are worked out again, as rules may have changed them.
  TL.q = F.q; TL.words = tlNorm(F.q).split(/\s+/).filter(Boolean);
  var search = TL.words.length > 0;
  // Place names (and Home) first, as the Timeline has them, so the same words always find the same trips.
  if (search) { needPlaces(); findHome(); TL.hay = TL.vhay = null; TL.spots = null; }
  for (k = 0; k < ord.length; k++) {
    i = ord[k];
    if (!(D.sport[i] ? F.sports.has(D.sport[i]) : modeOk[D.mode[i]]) || !F.years.has(D.year[i]) || !F.months.has(D.month[i]) || !F.dows.has(D.dow[i])) continue;
    // Guessed types and gear Your edits filled in go together.
    if (F.guess === 'check') { if (!mrCheck(i)) continue; }
    else if (F.guess !== 'all' && (F.guess === 'no') === !!(D.est[i] & 4 || mrInferred(i))) continue;
    // Trips an edits correction hides, and walks that became part of a stay (GPS drifts here, drift.js).
    if (D.mrHide[i] || D.drift && D.drift[i] === 1) continue;
    if (search && !tlMatch(i)) continue;
    if (F.src !== 'all' && !(D.est[i] & STRAVA) === (F.src === 'strava')) continue;
    // A Timeline trip a Strava activity replaced shows only when Timeline is the only source.
    if (F.src !== 'timeline' && isDup(i)) continue;
    if (!anyHour && !hourOk(D.hour[i])) continue;
    if (!allCC && !F.countries.has(D.cs[i]) && !F.countries.has(D.ce[i])) continue;
    // A trip with gear shows when its gear is on; one without, when its type's No gear is on.
    if (!allGear) { var gi = D.gear[i]; if (gi ? !F.gear.has(gi) : M.gearMode[D.mode[i]] && !F.gear.has(NO_GEAR + D.mode[i])) continue; }
    nav[D.day[i]] = 1;
    if (dayOk(D.day[i])) out.push(i);
  }
  sel = Int32Array.from(out);
  syncEmpty();
  applyCount++;
  M.navDays = Object.keys(nav).map(Number).sort(function (a, b) { return a - b; });
  // Stays follow the same filters, except transport and time of day.
  // Stays come from Timeline, so Strava-only leaves them out.
  var outV = [];
  for (k = 0; F.src !== 'strava' && k < D.vorder.length; k++) {
    i = D.vorder[k];
    if (!F.years.has(D.vyear[i]) || !F.months.has(D.vmonth[i]) || !F.dows.has(D.vdow[i]) || !dayOk(D.vday[i])) continue;
    if (!allCC && !F.countries.has(D.vcc[i])) continue;
    // Stays at a place Your edits hides.
    if (D.vhide && D.vhide[i]) continue;
    if (search && !tlMatch(i, true)) continue;
    outV.push(i);
  }
  selV = Int32Array.from(outV);
  dirty.map = dirty.insights = dirty.timeline = true;
  syncFilterUI();
  syncPeriodNavs();
  renderTab();
  refreshPlace();
  mrHereLine();
}
var applyTimer = 0;
function changed() { clearTimeout(applyTimer); applyTimer = setTimeout(apply, 30); }

// noSearch: the search is named on its own (the Timeline's end line), so it isn't counted as one of the filters.
function filterText(noSearch) {
  var t = F.dm === 'one' ? periodLabel(F.one, F.unit) : F.dm !== 'all' ? (F.from === F.to ? niceDate(F.from) : niceDate(F.from) + ' – ' + niceDate(F.to)) : 'All time';
  var k = activeFilters() - (noSearch && F.q ? 1 : 0);
  return t + (k ? ' · ' + k + ' filter' + (k > 1 ? 's' : '') : '');
}
function tripsText(n) { return fmt(n) + ' trip' + (n === 1 ? '' : 's'); }

// ---------- the empty state: when the filters let no trip through ----------
// One printed slip for the Map, Insights and Timeline. It says what is filtered and offers the way out:
// Clear filters (everything but the dates), Show all history (when only the dates are narrowing) and
// Change dates (opens Filters).
function emptyCard() {
  var other = activeFilters(), h, b, btns;
  var when = F.dm === 'one' ? periodLabel(F.one, F.unit) : F.dm !== 'all' ? (F.from === F.to ? niceDate(F.from) : niceDate(F.from) + ' – ' + niceDate(F.to)) : '';
  if (other) { h = 'Been there, done that. Just not like this.'; b = 'No trips match ' + (F.q && other === 1 ? '\u201c' + esc(F.q) + '\u201d' : 'your filters') + (when ? ' in ' + esc(when) : '') + '.'; btns = [['clear', 'Clear filters', ' primary'], ['dates', 'Change dates', '']]; }
  else if (F.dm !== 'all') { h = 'A quiet stretch.'; b = 'No trips in ' + esc(when) + '.'; btns = [['all', 'Show all time', ' primary'], ['dates', 'Change dates', '']]; }
  else { h = 'No trips here.'; b = 'Your files have no trips to show.'; btns = []; }
  return '<div class="empty-card"><svg width="150" height="52" viewBox="0 0 150 52" aria-hidden="true"><path class="ec-route" d="M16 34 C 40 6, 66 50, 92 24 S 118 18, 126 22"/><circle class="ec-start" cx="16" cy="34" r="11"/><circle class="ec-dot" cx="16" cy="34" r="3.200"/><circle class="ec-end" cx="132" cy="22" r="11"/></svg>' +
    '<h2>' + h + '</h2><p>' + b + '</p>' +
    (btns.length ? '<div class="empty-btns">' + btns.map(function (x) { return btn(x[1], { cls: x[2].trim(), attrs: { 'data-empty': x[0] } }); }).join('') + '</div>' : '') + '</div>';
}
// The map's slip: shown over the dimmed map while no trip passes the filters.
function syncEmpty() {
  var m = $('mapEmpty');
  if (!m) return;
  var on = !!D && !sel.length;
  m.hidden = !on;
  m.innerHTML = on ? emptyCard() : '';
}
document.addEventListener('click', function (ev) {
  var b = ev.target.closest && ev.target.closest('[data-empty]');
  if (!b || !F) return;
  var k = b.dataset.empty;
  if (k === 'dates') { openSheet('filtersSheet'); return; }
  if (k === 'all') { var a = document.querySelector('#filtersSheet [data-dm=all]'); if (a) a.click(); return; }
  var d = F;
  F = defaultFilters();
  F.dm = d.dm; F.one = d.one; F.unit = d.unit; F.from = d.from; F.to = d.to;
  syncFilterUI(); changed();
});

function chipHtml(f, v, label, n, o) {
  o = o || {};
  return chipBtn(label, { attrs: 'data-f="' + f + '" data-v="' + v + '"', pressed: false, n: n, lead: o.lead, sub: o.sub });
}
// The hour filter's choices, in the chosen clock format (kept selected when the format changes).
function fillHourOpts() {
  var h0 = '', h1 = '', i;
  for (i = 0; i < 24; i++) h0 += '<option value="' + i + '">' + fmtHour(i) + '</option>';
  for (i = 1; i <= 24; i++) h1 += '<option value="' + i + '">' + fmtHour(i) + (i === 24 ? ' (midnight)' : '') + '</option>';
  $('h0').innerHTML = h0; $('h1').innerHTML = h1;
  if (F) { $('h0').value = F.h0; $('h1').value = F.h1; }
}
function buildFilterUI() {
  var mc = {}, i;
  for (i = 0; i < D.day.length; i++) { if (isDup(i)) continue; var m = MODES[D.mode[i]]; mc[m] = (mc[m] || 0) + 1; }
  $('years').innerHTML = M.years.map(function (y) { return chipHtml('years', y, y); }).join('');
  $('months').innerHTML = MONTHS.map(function (m, k) { return chipHtml('months', k, m); }).join('');
  $('dows').innerHTML = DOW_ORDER.map(function (d) { return chipHtml('dows', d, DOW[d]); }).join('');
  // Transport as a tree: each kind (Road, Flights…) with its types under it, and a type's
  // Strava sports under the type. Ticking a kind ticks everything under it. A kind with one
  // type is that type, so it shows only the type's sports, if any, under it.
  var groups = GROUPS.filter(function (g) { return g.modes.some(function (m) { return mc[m]; }); });
  // Under a type: its Strava sports, then its gear (each bike or pair of shoes, most used first,
  // and No gear for the type's other trips).
  function sportChips(m) {
    var h = M.sports.filter(function (k) { return SPORTS[k][2] === m; }).map(function (k) { return chipHtml('sports', k, esc(SPORTS[k][1]), M.sportN[k], { sub: true }); }).join('');
    var gs = M.gearMode[MODE_IDX[m]];
    if (gs) h += '<div class="gear-chips" aria-label="' + esc(LABEL[m] || m) + ' gear"><span class="gear-lbl">Gear</span>' + gs.map(function (g) {
      return chipHtml('gear', g, '<span class="u-flex">' + icon(gearIcon(g)) + '</span>' + esc(M.gear[g].name), M.gear[g].n, { sub: true });
    }).join('') + chipHtml('gear', NO_GEAR + MODE_IDX[m], 'No gear', gearlessN(m), { sub: true }) + '</div>';
    return h;
  }
  $('modeTree').innerHTML = groups.map(function (g) {
    var ms = g.modes.filter(function (m) { return mc[m]; }), one = ms.length === 1, n = 0;
    ms.forEach(function (m) { n += mc[m]; });
    var kids = one ? sportChips(ms[0]) : ms.map(function (m) {
      var subs = sportChips(m);
      return '<div class="mt-mode">' + chipHtml('modes', m, '<span style="color:' + g.color + ';display:flex">' + icon(m) + '</span>' + (LABEL[m] || m), mc[m]) +
        (subs ? '<div class="subchips" aria-label="' + (LABEL[m] || m) + ' on Strava">' + subs + '</div>' : '') + '</div>';
    }).join('');
    var head = one ? chipHtml('modes', ms[0], g.label, n, { lead: chipDot(g.color) })
      : chipHtml('group', g.key, g.label, n, { lead: chipDot(g.color) });
    var open = !!modeTreeOpen[g.key];
    return '<div class="mt-group" data-g="' + g.key + '">' +
      '<div class="mt-row">' + (kids ? '<button type="button" class="mt-caret" data-mt="' + g.key + '" aria-expanded="' + open + '" aria-controls="mt-' + g.key + '" aria-label="Show what ' + esc(g.label) + ' includes">' + icon('right') + '</button>' : '<span class="mt-caret-pad"></span>') +
      head + '</div>' +
      (kids ? '<div class="mt-kids" id="mt-' + g.key + '"' + (open ? '' : ' hidden') + '>' + kids + '</div>' : '') + '</div>';
  }).join('');
  $('countries').innerHTML = M.countries.map(function (k) {
    var cc = D.ccList[k];
    return chipHtml('countries', k, esc(ccName(cc)), null, { lead: flag(cc, true) });
  }).join('');
  // The countries with the most trips first; the rest are one tap away.
  ccMore = false;
  $('ccSearch').value = '';
  $('guessWrap').hidden = !M.anyGuess && !M.nCheck;
  mrCheckUI();
  $('srcWrap').hidden = !D.stravaStats;
  $('srcActs').textContent = actsLabel(D.stravaStats);
  fillHourOpts();
  var lo = isoDay(M.minD), hi = isoDay(M.maxD);
  ['oneDay', 'from', 'to'].forEach(function (id) { $(id).min = lo; $(id).max = hi; });
}
// A trip with a Strava sport is shown when its sport is on; other trips when their mode is on.
// So a mode with sports is fully on when it and all its sports are, partly on when some are.
function modeParts(m) {
  var out = [];
  M.sports.forEach(function (k) { if (SPORTS[k][2] === m) out.push(F.sports.has(k)); });
  if (!out.length || M.plain[m]) out.push(F.modes.has(m));
  modeGear(m).forEach(function (g) { out.push(F.gear.has(g)); });
  return out;
}
// The gear chips under a type, No gear included.
function modeGear(m) { var gs = M.gearMode[MODE_IDX[m]]; return gs ? gs.concat([NO_GEAR + MODE_IDX[m]]) : []; }
function modeState(m) {
  var p = modeParts(m), on = p.filter(Boolean).length;
  return on === p.length ? 'true' : on ? 'mixed' : 'false';
}
function setMode(m, on) {
  if (on) F.modes.add(m); else F.modes.delete(m);
  M.sports.forEach(function (k) { if (SPORTS[k][2] === m) { if (on) F.sports.add(k); else F.sports.delete(k); } });
  modeGear(m).forEach(function (g) { if (on) F.gear.add(g); else F.gear.delete(g); });
}
function groupModes(key) {
  var g = GROUPS.filter(function (x) { return x.key === key; })[0];
  return g.modes.filter(function (m) { return M.modes.indexOf(m) >= 0; });
}
function groupState(key) {
  var st = groupModes(key).map(modeState);
  return st.length && st.every(function (x) { return x === 'true'; }) ? 'true' : st.some(function (x) { return x !== 'false'; }) ? 'mixed' : 'false';
}
function setPressed(sel_, fn) {
  document.querySelectorAll(sel_).forEach(function (b) { b.setAttribute('aria-pressed', fn(b) ? 'true' : 'false'); });
}
// A filter that lets everything through shows no chip as chosen and says All: you pick what you want to see
// instead of switching off what you don't. Picking every choice, or taking the last one off, is All again.
// (In F such a filter holds every choice, which is what apply() reads.)
function filterAll(q) {
  return q === 'modes' ? !tripsOnly() : q === 'hours' ? F.h0 === 0 && F.h1 === 24 :
    F[q].size === { years: M.years, months: MONTHS, dows: DOW, countries: M.countries }[q].length;
}
// Which filter a chip belongs to: transport's kinds, types, sports and gear are one.
function chipFilter(f) { return /^(group|modes|sports|gear)$/.test(f) ? 'modes' : f; }
function pickChip(f, v) {
  var q = chipFilter(f);
  if (filterAll(q)) { F[q] = new Set(); if (q === 'modes') { F.sports = new Set(); F.gear = new Set(); } }
  // A group or type that is fully on turns off; one that is off or partly on turns fully on.
  if (f === 'group') {
    var on = groupState(v) === 'true';
    groupModes(v).forEach(function (m) { setMode(m, !on); });
  } else if (f === 'modes') setMode(v, modeState(v) !== 'true');
  else if (f === 'gear') toggleGear(+v);
  else {
    var val = +v, s = F[f];
    if (s.has(val)) s.delete(val); else { s.add(val); if (f === 'sports') sportOn(val); }
  }
  if (!F[q].size && (q !== 'modes' || !F.sports.size && !F.gear.size)) clearFilter(q, true);
}
// The countries: the ones with the most trips and the chosen ones, until you ask for all or search.
var CC_SHOWN = 8, ccMore = false;
function syncCountries() {
  var n = M.countries.length, more = n > CC_SHOWN + 2, all = !more || ccMore, q = $('ccSearch').value.trim().toLowerCase(), any = filterAll('countries');
  $('ccSearch').hidden = !more || !ccMore;
  $('countries').querySelectorAll('.chip').forEach(function (c, k) {
    c.hidden = q ? c.textContent.toLowerCase().indexOf(q) < 0 : !all && k >= CC_SHOWN && (any || !F.countries.has(+c.dataset.v));
  });
  var b = $('ccMore');
  b.hidden = !more;
  b.textContent = ccMore ? 'Show fewer' : 'Show all ' + fmt(n) + ' countries';
  b.setAttribute('aria-expanded', ccMore ? 'true' : 'false');
}
function syncFilterUI() {
  document.querySelectorAll('#filtersSheet .chip[data-f]').forEach(function (b) {
    var f = b.dataset.f, v = b.dataset.v;
    b.setAttribute('aria-pressed', filterAll(chipFilter(f)) ? 'false' : f === 'group' ? groupState(v) : f === 'modes' ? modeState(v) : F[f].has(+v) ? 'true' : 'false');
  });
  document.querySelectorAll('#filtersSheet [data-all]').forEach(function (b) {
    var all = filterAll(b.dataset.all);
    b.disabled = all;
    b.textContent = !all ? 'Clear' : b.dataset.all === 'hours' ? 'Any time' : 'All';
  });
  syncCountries();
  setPressed('#guessSeg button', function (b) { return b.dataset.g === F.guess; });
  mrCheckUI();
  setPressed('#srcSeg button', function (b) { return b.dataset.src === F.src; });
  $('oneField').hidden = F.dm !== 'one';
  setPressed('#dayMode button', function (b) { return b.dataset.dm === 'nav' ? F.dm === 'one' : b.dataset.dm === F.dm; });
  $('oneLabel').textContent = F.unit === 'day' ? 'Day' : 'Any day in the ' + F.unit;
  setPressed('[data-pn="step"] button', function (b) { return b.dataset.step === F.unit; });
  $('rangeFields').hidden = F.dm !== 'range';
  $('yearsSec').hidden = !ymFilters() || M.years.length < 2;
  $('monthsSec').hidden = !ymFilters();
  $('ccSec').hidden = M.countries.length < 2;
  $('dowsSec').hidden = !calFilters();
  setField('oneDay', isoDay(F.one)); setField('from', isoDay(F.from)); setField('to', isoDay(F.to));
  $('h0').value = F.h0; $('h1').value = F.h1;
  var k = activeFilters();
  $('filterBadge').hidden = !k; $('filterBadge').textContent = k;
  $('showTrips').textContent = sel && sel.length ? 'Show ' + tripsText(sel.length) : 'No trips match';
  renderActiveChips();
  syncSearch();
  syncExport();
}

// The filters in use, as chips at the top of Filters, each with a cross to put that filter back to everything.
// The period isn't one: the navigator and When show it.
function listText(xs, max, many) { return xs.length <= max ? xs.join(', ') : many(xs.length); }
function activeChips() {
  var out = [], i;
  if (F.q) out.push(['q', '“' + F.q + '”']);
  if (ymFilters() && F.years.size !== M.years.length) out.push(['years', F.years.size ? listText(M.years.filter(function (y) { return F.years.has(y); }), 3, function (n) { return n + ' years'; }) : 'No years']);
  if (ymFilters() && F.months.size !== 12) out.push(['months', F.months.size ? listText(MONTHS.filter(function (m, k) { return F.months.has(k); }), 3, function (n) { return n + ' months'; }) : 'No months']);
  if (calFilters() && F.dows.size !== 7) {
    var wd = F.dows.size === 5 && [1, 2, 3, 4, 5].every(function (d) { return F.dows.has(d); }), we = F.dows.size === 2 && F.dows.has(0) && F.dows.has(6);
    out.push(['dows', wd ? 'Weekdays' : we ? 'Weekend' : F.dows.size ? listText(DOW_ORDER.filter(function (d) { return F.dows.has(d); }).map(function (d) { return DOW[d]; }), 3, function (n) { return n + ' days a week'; }) : 'No days']);
  }
  if (F.h0 !== 0 || F.h1 !== 24) out.push(['hours', fmtHour(F.h0) + '–' + fmtHour(F.h1)]);
  if (F.modes.size !== M.modes.length || F.sports.size !== M.sports.length || F.gear.size !== gearIds().length) {
    var on = M.modes.filter(function (m) { return modeState(m) !== 'false'; });
    out.push(['modes', on.length ? listText(on.map(function (m) { return LABEL[m] || m; }), 2, function (n) { return n + ' types'; }) + (on.some(function (m) { return modeState(m) === 'mixed'; }) ? ' (part)' : '') : 'No transport']);
  }
  if (F.countries.size !== M.countries.length) out.push(['countries', F.countries.size ? listText(M.countries.filter(function (k) { return F.countries.has(k); }).map(function (k) { return ccName(D.ccList[k]); }), 2, function (n) { return n + ' countries'; }) : 'No countries']);
  if (F.guess !== 'all') out.push(['guess', F.guess === 'check' ? 'Trips to check' : F.guess === 'only' ? 'Only guessed transport' : 'No guessed transport']);
  if (F.src !== 'all') out.push(['src', F.src === 'timeline' ? 'Google Timeline only' : actsLabel(D.stravaStats) + ' only']);
  return out;
}
function renderActiveChips() {
  var box = $('activeChips'), list = activeChips();
  box.hidden = !list.length;
  box.innerHTML = list.map(function (c) { return chipBtn(esc(c[1]) + icon('close', 'chip-x'), { attrs: 'data-clear="' + c[0] + '" aria-label="Clear ' + esc(c[1]) + '"', cls: 'on-chip' }); }).join('');
  // More about when: closed unless one of its filters is in use (and then it opens once).
  var when = list.filter(function (c) { return /^(years|months|dows|hours)$/.test(c[0]); });
  $('whenMoreSub').textContent = when.length ? when.map(function (c) { return c[1]; }).join(' · ') : ymFilters() ? 'Years, months, days of the week, time of day' : calFilters() ? 'Days of the week, time of day' : 'Time of day';
  if (when.length && !renderActiveChips.opened) { $('whenMore').open = true; renderActiveChips.opened = true; }
  if (!when.length) renderActiveChips.opened = false;
}
// quiet: only the filter itself, for a caller that shows it.
function clearFilter(k, quiet) {
  if (k === 'years') F.years = new Set(M.years);
  else if (k === 'months') F.months = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  else if (k === 'dows') F.dows = new Set([0, 1, 2, 3, 4, 5, 6]);
  else if (k === 'hours') { F.h0 = 0; F.h1 = 24; }
  else if (k === 'modes') { F.modes = new Set(M.modes); F.sports = new Set(M.sports); F.gear = new Set(gearIds()); }
  else if (k === 'countries') F.countries = new Set(M.countries);
  else if (k === 'guess') F.guess = 'all';
  else if (k === 'src') F.src = 'all';
  else if (k === 'q') F.q = '';
  if (quiet) return;
  syncFilterUI();
  changed();
}
$('filtersSheet').addEventListener('click', function (ev) {
  var b = ev.target.closest('button');
  if (!b) return;
  if (b.dataset.f) pickChip(b.dataset.f, b.dataset.v);
  else if (b.dataset.all) clearFilter(b.dataset.all, true);
  else if (b.id === 'showTrips') { closeSheets(); return; }
  else if (b.id === 'ccMore') {
    ccMore = !ccMore;
    $('ccSearch').value = '';
    syncCountries();
    return;
  } else if (b.dataset.dm === 'nav') {
    F = Object.assign(F, { dm: 'one', unit: 'week', one: navHome() });
    allCalendar();
  } else if (b.dataset.dm) {
    F.dm = b.dataset.dm;
    allCalendar();
    if (F.dm === 'one') F.unit = 'day';
    if (F.dm === 'one' && M.navDays.length && M.navDays.indexOf(F.one) < 0) F.one = M.navDays[M.navDays.length - 1];
    if (F.dm === 'week') { var wk = lastWeek(); F.from = wk[0]; F.to = wk[1]; }
  } else if (b.dataset.g) F.guess = b.dataset.g;
  else if (b.dataset.src) F.src = b.dataset.src;
  else if (b.id === 'dowWeekdays') F.dows = new Set([1, 2, 3, 4, 5]);
  else if (b.id === 'dowWeekend') F.dows = new Set([0, 6]);
  else if (b.id === 'resetFilters') F = defaultFilters();
  else if (b.dataset.mt) {
    var g = b.dataset.mt, op = !modeTreeOpen[g];
    modeTreeOpen[g] = op;
    b.setAttribute('aria-expanded', op ? 'true' : 'false');
    $('mt-' + g).hidden = !op;
    return;
  }
  else return;
  syncFilterUI();
  changed();
});
function onDate(id, key) {
  $(id).addEventListener('change', function () {
    var d = parseIsoDay(this.value);
    if (d == null) return;
    F[key] = d;
    if (key === 'from' && F.to < d) F.to = d;
    if (key === 'to' && F.from > d) F.from = d;
    changed();
  });
}
onDate('oneDay', 'one'); onDate('from', 'from'); onDate('to', 'to');
$('oneToday').addEventListener('click', function () { showDay(todayDay(), F.unit); });
$('h0').addEventListener('change', function () { F.h0 = +this.value; changed(); });
$('h1').addEventListener('change', function () { F.h1 = +this.value; changed(); });
$('ccSearch').addEventListener('input', syncCountries);
// Today as a local day number.
function todayDay() { return Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 864e5); }
// Show one day (or the week, month or year holding it), from anywhere in the app.
function showDay(d, unit) {
  F.dm = 'one'; F.one = d; F.unit = unit || 'day';
  allCalendar();
  syncFilterUI();
  apply();
}

// ---------- tabs ----------
function setTab(t) {
  var was = tab;
  tab = t;
  $('mapPage').hidden = t !== 'map';
  $('insightsPage').hidden = t !== 'insights';
  $('timelinePage').hidden = t !== 'timeline';
  fitSoon();
  document.querySelectorAll('.dock button').forEach(function (b) { if (b.dataset.tab === t) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  hideTip();
  if (openId && openId !== 'filtersSheet' && !menuSheet(openId)) closeSheets();
  var fresh = t === 'insights' && dirty.insights;
  renderTab();
  // Opening Insights plays the score showing (a fresh render plays it already).
  if (t === 'insights' && was !== t && !fresh && D && sel.length) farPlay();
}
function renderTab() {
  if (!D) return;
  if (tab === 'map') renderMapTab();
  else if (tab === 'insights' && dirty.insights) { dirty.insights = false; renderInsights(); }
  else if (tab === 'timeline') { if (dirty.timeline) { dirty.timeline = false; buildTimeline(); } else tlLayout(); }
}
document.querySelector('.dock').addEventListener('click', function (ev) { var b = ev.target.closest('button[data-tab]'); if (b) setTab(b.dataset.tab); });

// ---------- sheets ----------
var openId = null;
// The Menu (the gear) and the pages it opens, each with a back arrow to it.
var MENU_SHEETS = ['settingsSheet', 'importsSheet', 'mrSheet', 'mrHereSheet', 'prefsSheet', 'cleanupSheet', 'about'];
function menuSheet(id) { return MENU_SHEETS.indexOf(id) >= 0; }
function openMenuPage(id) {
  renderSettings();
  if (id === 'mrSheet') mrRenderRules();
  openSheet(id);
}
function openSheet(id) {
  if (openId && openId !== id) closeSheets(true);
  openId = id;
  navSoon();
  $(id).classList.add('open');
  fitSoon();
  // On a wide screen the side panels sit next to the map, so it stays usable.
  $('scrim').hidden = wide();
  $('filtersBtn').setAttribute('aria-expanded', id === 'filtersSheet' ? 'true' : 'false');
  document.querySelectorAll('[data-open-settings]').forEach(function (b) { b.setAttribute('aria-expanded', menuSheet(id) ? 'true' : 'false'); });
  $('layersBtn').setAttribute('aria-expanded', id === 'layersSheet' ? 'true' : 'false');
  // Trip clean-up looks for places where walks may be stays when it opens (drift.js).
  if (id === 'cleanupSheet' && typeof driftSettings === 'function') driftSettings(true);
}
function closeSheets(quiet) {
  if (!openId) return;
  var was = openId;
  $(was).classList.remove('open');
  openId = null;
  navSoon();
  $('scrim').hidden = true;
  $('filtersBtn').setAttribute('aria-expanded', 'false');
  $('layersBtn').setAttribute('aria-expanded', 'false');
  document.querySelectorAll('[data-open-settings]').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
  if (was === 'tripSheet') { highlight(null); setPinOn([]); placeLast = null; chartPanelClose(); }
}
function toggleSheet(id) { if (openId === id) closeSheets(); else openSheet(id); }
$('filtersBtn').addEventListener('click', function () { toggleSheet('filtersSheet'); });
$('layersBtn').addEventListener('click', function () { toggleSheet('layersSheet'); });
document.addEventListener('click', function (ev) {
  var info = ev.target.closest('.info-btn');
  if (info) {
    // Opens the box its aria-controls names (the Menu pages, the map panel, dialogs), else its card's explanation.
    var box = info.getAttribute('aria-controls') && $(info.getAttribute('aria-controls')), op;
    ev.preventDefault();
    if (box) { op = box.hidden; box.hidden = !op; }
    else { var head = info.closest('.card-head'); if (!head) return; op = !head.classList.contains('info-open'); head.classList.toggle('info-open', op); }
    info.setAttribute('aria-expanded', op ? 'true' : 'false');
  } else if (ev.target.closest('[data-open-filters]')) openSheet('filtersSheet');
  else if (ev.target.closest('[data-open-settings]')) { if (menuSheet(openId)) closeSheets(); else openMenuPage('settingsSheet'); }
  else if (ev.target.closest('[data-menu]')) openMenuPage(ev.target.closest('[data-menu]').dataset.menu);
  else if (ev.target.closest('[data-back]')) openMenuPage('settingsSheet');
  else if (ev.target.closest('[data-clear]')) clearFilter(ev.target.closest('[data-clear]').dataset.clear);
  else if (ev.target.closest('[data-close]')) closeSheets();
});
$('scrim').addEventListener('click', function () { closeSheets(); });

// ---------- tooltips (mouse only; taps open sheets instead) ----------
var tipEl = $('tip');
function showTip(e, html) {
  tipEl.innerHTML = html; tipEl.hidden = false;
  var w = tipEl.offsetWidth, h = tipEl.offsetHeight, x = e.clientX + 14, y = e.clientY + 14;
  if (x + w > innerWidth - 8) x = e.clientX - w - 14;
  if (y + h > innerHeight - 8) y = e.clientY - h - 14;
  tipEl.style.left = Math.max(8, x) + 'px'; tipEl.style.top = Math.max(8, y) + 'px';
}
function hideTip() { tipEl.hidden = true; }

// ---------- places ----------
// Each trip end and stay is snapped to a place: the nearest airport for flights, otherwise
// the first place seen within 300 m, so GPS jitter around home or work doesn't split it.
function tagPlaces() {
  var n = D.day.length, nv = D.vs.length, grid = {}, byAp = {};
  D.places = []; D.routeStay = null; D.pa = new Int32Array(n); D.pb = new Int32Array(n); D.pv = new Int32Array(nv);
  // A place you named in your edits is a place of its own, made of exactly what is within its radius:
  // it takes nothing from the 300 m grouping around it, and gives nothing to it.
  var byRule = {}, pf = mrPlaceFinder(), rules = pf.n > 0;
  function ruled(r, name) {
    if (byRule[r.id] == null) { byRule[r.id] = D.places.length; D.places.push({ lat: r.at[0], lng: r.at[1], ap: null, name: name || '', mr: r.id }); }
    return byRule[r.id];
  }
  function place(lat, lng, flight, name, r) {
    if (!isFinite(lat)) return -1;
    if (rules && !flight) { if (r === undefined) r = pf.at(lat, lng); if (r) return ruled(r, name); }
    if (flight) {
      var ap = nearestAirport(lat, lng);
      if (ap) {
        if (byAp[ap.code] == null) { byAp[ap.code] = D.places.length; D.places.push({ lat: ap.lat, lng: ap.lng, ap: ap }); }
        return byAp[ap.code];
      }
    }
    var gx = Math.floor(lng * 200), gy = Math.floor(lat * 200);
    for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
      var cell = grid[(gx + dx) + ',' + (gy + dy)];
      if (cell) for (var k = 0; k < cell.length; k++) {
        var q = D.places[cell[k]];
        if (km([lat, lng], [q.lat, q.lng]) <= 0.3) { if (name && !q.name) q.name = name; return cell[k]; }
      }
    }
    var id = D.places.length;
    D.places.push({ lat: lat, lng: lng, ap: null, name: name || '' });
    (grid[gx + ',' + gy] || (grid[gx + ',' + gy] = [])).push(id);
    return id;
  }
  // Stays first, so their names label the places trips start and end at.
  for (var v = 0; v < nv; v++) D.pv[v] = place(D.vll[2 * v], D.vll[2 * v + 1], false, D.vname[v], rules ? pf.stay(v) : null);
  for (var i = 0; i < n; i++) {
    var fl = MODES[D.mode[i]] === 'FLYING';
    D.pa[i] = place(D.from[2 * i], D.from[2 * i + 1], fl);
    D.pb[i] = place(D.to[2 * i], D.to[2 * i + 1], fl);
  }
}
function needPlaces() { if (!D.places) tagPlaces(); }
// A short name for a place: the airport, the name Timeline gave it, or the nearest town.
function placeLabel(id) {
  if (id < 0) return 'Unknown place';
  var q = D.places[id];
  if (q.label) return q.label;
  var mrName = mrPlaceName(q);
  if (mrName) return (q.label = mrName);
  if (q.ap) q.label = q.ap.city + ' (' + q.ap.code + ')';
  else if (q.name) q.label = q.name;
  else {
    var c = nearestCity(q.lat, q.lng);
    q.label = c ? (c.d > 8 ? 'Near ' : '') + c.name : ccName(countryAt(q.lat, q.lng));
  }
  if (D.home != null && id === D.home && !q.ap) q.label = 'Home';
  return q.label;
}
function tripRoute(i) {
  needPlaces();
  var a = placeLabel(D.pa[i]), b = placeLabel(D.pb[i]);
  return D.pa[i] === D.pb[i] || a === b ? 'Around ' + a : a + ' → ' + b;
}
// Home comes only from you: a place you made Home in Your edits. BT•DT never labels a place Home by
// itself; it suggests one (guessHome, asked once by homeAsk) and you say yes or no. The demo has no
// edits file, so there the guess is used as it is. (Google's home tag isn't used either.)
function findHome() {
  if (D.home !== undefined) return D.home;
  needPlaces();
  var mh = mrHomePlace();
  if (mh != null && mh >= 0) { D.home = mh; D.homeHow = 'your edits'; return mh; }
  var g = DEMO ? guessHome() : null;
  D.home = g ? g.p : -1;
  D.homeHow = g ? g.how : '';
  if (D.home >= 0) D.places[D.home].label = null;
  return D.home;
}
// The likeliest home: where most nights are spent, else the most common trip end. { p, how } or null.
function guessHome() {
  needPlaces();
  var score = {}, best = -1, bs = 0, v, i, how = '';
  for (v = 0; v < D.vs.length; v++) {
    // A stay that covers 3 am local time counts as a night there.
    var off = D.voff[v] !== NO_OFF ? D.voff[v] * 60000 : -new Date(D.vs[v]).getTimezoneOffset() * 60000;
    var s = D.vs[v] + off, e = D.ve[v] + off, night = Math.ceil((s - 3 * 36e5) / 864e5) * 864e5 + 3 * 36e5;
    // Not a place Your edits says is something else, or a home you have left.
    var rq = D.pv[v] >= 0 && D.places[D.pv[v]].mr && mrRuleOf(D.places[D.pv[v]]);
    if (rq && rq.role && (rq.role !== 'home' || mrIsPast(rq))) continue;
    if (night <= e && D.pv[v] >= 0) score[D.pv[v]] = (score[D.pv[v]] || 0) + Math.min(30, Math.floor((e - night) / 864e5) + 1);
  }
  if (Object.keys(score).length) how = 'where most nights were spent';
  else {
    for (i = 0; i < D.day.length; i++) if (D.pb[i] >= 0 && !isDup(i) && MODES[D.mode[i]] !== 'FLYING') score[D.pb[i]] = (score[D.pb[i]] || 0) + 1;
    how = 'where most trips end';
  }
  for (var k in score) if (score[k] > bs) { bs = score[k]; best = +k; }
  return best >= 0 ? { p: best, how: how } : null;
}
// Is anything over the app that a question should wait for?
function somethingOpen() {
  return !!(document.querySelector('dialog[open], .prompt-mode:not([hidden])') || BUSY || !$('toast').hidden ||
    (openId && !wide()) || /\b(play|sel|snap|drift)-mode\b/.test(document.body.className));
}
// Asked once after loading, when you have no Home in Your edits: "Looks like home … Set as Home?".
// Yes saves a home place there (like naming one yourself); no is remembered for that spot.
function homeKey(q) { return q.lat.toFixed(3) + ',' + q.lng.toFixed(3); }
var HOME_AFTER = 20000;
function homeAsk() {
  if (!D || DEMO || findHome() >= 0) return;
  // One thing at a time: it waits for an open sheet or dialog, a message or a map tool.
  clearTimeout(homeAsk.t);
  if (somethingOpen()) { homeAsk.t = setTimeout(homeAsk, 1000); return; }
  var g = guessHome();
  if (!g) return;
  var q = D.places[g.p], key = homeKey(q);
  if ((PREFS.homeNo || []).indexOf(key) >= 0) return;
  promptBar('homeAsk', {
    icon: 'home', title: 'Is your home ' + esc(homeWhere(g.p)) + '?', text: 'Judging by ' + g.how + '. Set it as Home, and it’s shown as Home everywhere.',
    acts: [['Set as Home', 'primary', 'yes'], ['It isn’t', 'quiet', 'no']], close: 'Ask me later',
    on: function (a) {
      if (a !== 'yes' && a !== 'no' && a !== 'close') return;
      $('homeAsk').hidden = true;
      if (a === 'close') return;
      if (a === 'no') { PREFS.homeNo = (PREFS.homeNo || []).concat(key); savePrefs(); return; }
      homeSet(g.p);
    }
  });
}
// Make place p Home in Your edits (from the question, or Your data's Set as Home).
function homeSet(p) {
  var q = D.places[p];
  saving(function () {
    mrEnsure();
    (MR.doc.places || (MR.doc.places = [])).push({ id: mrNewId('home'), at: [+q.lat.toFixed(6), +q.lng.toFixed(6)], role: 'home', radius_m: 100 });
    mrChange('Place named: Home (100 m, current)');
  });
}

// ---------- import ----------
function setStatus(text, isErr) {
  ['welcomeStatus', 'importStatus'].forEach(function (id) { $(id).textContent = text || ''; $(id).className = 'status' + (isErr ? ' err' : ''); });
  if (text && D) toast(text);
}
// Exports that are raw GPS points, whose trips are rebuilt from them: Records.json and Dawarich.
function POINTS_SRC(s) { return isPointsSrc(s); }
// What those are called in messages, from the files loaded.
function pointsName(files) {
  var k = {};
  (files || []).forEach(function (f) { k[f.kind] = true; });
  var L = [[SRC.records, 'Records.json'], [SRC.dawarich, 'Dawarich'], [SRC.gps, 'your GPS tracks']].filter(function (x) { return k[KIND_LABEL[x[0]]]; }).map(function (x) { return x[1]; });
  return L.length ? L.slice(0, -1).join(', ') + (L.length > 1 ? ' and ' : '') + L[L.length - 1] : 'Records.json';
}
// Combine exports. When several cover the same day, the newest kind of export wins for that day,
// except for Records.json and Dawarich trips in the gaps it left (see inGap).
// Simulated trips and stays always win: they are kept whatever the day, an exported trip that
// overlaps them for at least half of its time (or half of theirs) is left out, and exported stays
// are cut back to the time around them. A few minutes' overlap at the ends is not a conflict, so
// the walk to the station stays.
// Strava activities are kept apart (R.strava) and laid over the Timeline trips by withStrava.
function merge(base, parts) {
  var sv = parts.filter(function (p) { return p.strava; });
  parts = parts.filter(function (p) { return !p.strava; });
  var all = (base ? [upgrade(base)] : []).concat(parts.map(upgrade)), total = 0;
  function src(p, i) { return p.srcs ? p.srcs[i] : p.src; }
  function vsrc(p, i) { return p.vsrcs && p.vsrcs.length ? p.vsrcs[i] : p.src; }
  var best = {}, sim = [];
  all.forEach(function (p) {
    var i, s, d;
    for (i = 0; i < p.day.length; i++) {
      s = src(p, i); d = p.day[i];
      if (s === SRC.sim) sim.push([p.start[i], p.end[i]]);
      else if (best[d] === undefined || s < best[d]) best[d] = s;
    }
    for (i = 0; i < p.vs.length; i++) {
      s = vsrc(p, i); d = p.vday[i];
      if (s === SRC.sim) sim.push([p.vs[i], p.ve[i]]);
      else if (best[d] === undefined || s < best[d]) best[d] = s;
    }
    total += p.day.length;
  });
  sim.sort(function (a, b) { return a[0] - b[0]; });
  // The simulated stretches that overlap [s, e), in time order.
  function simIn(s, e) {
    var lo = 0, hi = sim.length, out = [];
    while (lo < hi) { var mid = (lo + hi) >> 1; if (sim[mid][0] < e) lo = mid + 1; else hi = mid; }
    for (var k = 0; k < lo; k++) if (sim[k][1] > s) out.push(sim[k]);
    return out;
  }
  function simClash(s, e) {
    var tot = 0, xs = simIn(s, Math.max(e, s + 1));
    for (var k = 0; k < xs.length; k++) {
      var ov = Math.min(e, xs[k][1]) - Math.max(s, xs[k][0]);
      if (ov >= (xs[k][1] - xs[k][0]) / 2) return true;
      tot += Math.max(0, ov);
    }
    return xs.length > 0 && tot >= (e - s) / 2;
  }
  // What the winning exports cover, in time order. A Records.json (or Dawarich) trip on a day another export
  // won is still kept when it falls in a gap they left (Timeline exports often record a stay and
  // nothing else on a day of driving): at most a fifth of it overlaps their trips, and at most
  // half of it their stays (whose ends are often loose). Flights are left to the winning export.
  function overlaps(list) {
    list.sort(function (a, b) { return a[0] - b[0]; });
    var mx = 0;
    list.forEach(function (x) { mx = Math.max(mx, x[1] - x[0]); });
    return function (s, e) {
      var lo = 0, hi = list.length, ov = 0, last = s;
      while (lo < hi) { var mid = (lo + hi) >> 1; if (list[mid][0] < s - mx) lo = mid + 1; else hi = mid; }
      for (var k = lo; k < list.length && list[k][0] < e; k++) {
        var a = Math.max(last, list[k][0]), b = Math.min(e, list[k][1]);
        if (b > a) { ov += b - a; last = b; }
      }
      return ov;
    };
  }
  var coverT = [], coverV = [], fly = MODES.indexOf('FLYING');
  all.forEach(function (p) {
    var i, s;
    for (i = 0; i < p.day.length; i++) { s = src(p, i); if (s !== SRC.sim && !POINTS_SRC(s) && s === best[p.day[i]]) coverT.push([p.start[i], p.end[i]]); }
    for (i = 0; i < p.vs.length; i++) { s = vsrc(p, i); if (s !== SRC.sim && !POINTS_SRC(s) && s === best[p.vday[i]]) coverV.push([p.vs[i], p.ve[i]]); }
  });
  var ovT = overlaps(coverT), ovV = overlaps(coverV);
  function inGap(p, i) {
    var s = p.start[i], e = p.end[i];
    return e > s && p.mode[i] !== fly && ovT(s, e) <= (e - s) / 5 && ovV(s, e) <= (e - s) / 2;
  }
  var idx = [], vidx = [], simOut = 0, gapKept = 0;
  all.forEach(function (p, pi) {
    var i, s;
    for (i = 0; i < p.day.length; i++) {
      s = src(p, i);
      if (s === SRC.sim) idx.push([pi, i]);
      else if (s === best[p.day[i]]) { if (simClash(p.start[i], p.end[i])) simOut++; else idx.push([pi, i]); }
      else if (POINTS_SRC(s) && inGap(p, i) && !simClash(p.start[i], p.end[i])) { idx.push([pi, i]); gapKept++; }
    }
    for (i = 0; i < p.vs.length; i++) {
      s = vsrc(p, i);
      if (s === SRC.sim) { vidx.push([pi, i, p.vs[i], p.ve[i]]); continue; }
      if (s !== best[p.vday[i]]) continue;
      // Keep the parts of the stay outside the simulated stretches.
      var a = p.vs[i];
      simIn(a, p.ve[i]).forEach(function (x) { if (x[0] > a) vidx.push([pi, i, a, x[0]]); a = Math.max(a, x[1]); });
      if (a < p.ve[i]) vidx.push([pi, i, a, p.ve[i]]);
    }
  });
  // At the same start, the most recently loaded file comes first, so its copy is the one kept below
  // (a regenerated file replaces what was loaded before).
  idx.sort(function (a, b) { return all[a[0]].start[a[1]] - all[b[0]].start[b[1]] || b[0] - a[0]; });
  vidx.sort(function (a, b) { return a[2] - b[2] || b[0] - a[0]; });
  var out = idx.filter(function (x, j) {
    if (!j) return true;
    var y = idx[j - 1], p = all[x[0]], q = all[y[0]];
    return !(p.start[x[1]] === q.start[y[1]] && p.mode[x[1]] === q.mode[y[1]]);
  });
  var vout = vidx.filter(function (x, j) { return !j || x[2] !== vidx[j - 1][2]; });
  var nv = vout.length;
  var R = gather(all, out, src);
  R.vs = new Float64Array(nv); R.ve = new Float64Array(nv); R.vday = new Int32Array(nv); R.voff = new Int16Array(nv); R.vll = new Float32Array(2 * nv); R.vtype = new Uint8Array(nv); R.vname = []; R.vpid = []; R.vsrcs = new Uint8Array(nv);
  // Google's location for stays moved to where your GPS was (see movedPlaces), NaN for the rest.
  var anyG = all.some(function (p) { return p.vgoog; });
  R.vgoog = anyG ? new Float32Array(2 * nv).fill(NaN) : null;
  R.files = (base ? base.files || [] : []).concat(parts.concat(sv).map(function (p) { return { name: p.name, kind: p.kind, n: p.start.length }; }));
  vout.forEach(function (x, j) {
    var p = all[x[0]], i = x[1];
    R.vs[j] = x[2]; R.ve[j] = x[3]; R.voff[j] = p.voff[i];
    R.vday[j] = x[2] === p.vs[i] ? p.vday[i] : dayOf({ ms: x[2], off: p.voff[i] === NO_OFF ? null : p.voff[i] });
    R.vll[2 * j] = p.vll[2 * i]; R.vll[2 * j + 1] = p.vll[2 * i + 1]; R.vtype[j] = p.vtype[i]; R.vname.push(p.vname[i] || ''); R.vpid.push(p.vpid && p.vpid[i] || ''); R.vsrcs[j] = vsrc(p, i);
    if (anyG && p.vgoog) { R.vgoog[2 * j] = p.vgoog[2 * i]; R.vgoog[2 * j + 1] = p.vgoog[2 * i + 1]; }
  });
  // Records.json and Dawarich points give the Timeline trips their full GPS track (see withTrack).
  var track = mergeTracks(all.map(function (p) { return p.track; }));
  if (track) {
    var before = 0, after = 0, i_;
    for (i_ = 0; i_ < R.est.length; i_++) if (R.est[i_] & RECORDS_GPS) before++;
    R = withTrack(R, track);
    for (i_ = 0; i_ < R.est.length; i_++) if (R.est[i_] & RECORDS_GPS) after++;
    R.track = track; R.redrawn = after - before;
  }
  R.simReplaced = simOut; R.gapKept = gapKept;
  R.dropped = total - out.length - simOut;
  // Strava: the same activity loaded twice (an export, then a newer one) is kept once.
  var sall = (base && base.strava ? [base.strava] : []).concat(sv), sidx = [];
  sall.forEach(function (p, pi) { for (var i = 0; i < p.start.length; i++) sidx.push([pi, i]); });
  sidx.sort(function (a, b) { return sall[a[0]].start[a[1]] - sall[b[0]].start[b[1]]; });
  // The newer file's copy wins, so loading an export again picks up what this version reads from it (such as the sport).
  var skeep = [];
  sidx.forEach(function (x) {
    var L = skeep[skeep.length - 1];
    if (L && sall[x[0]].start[x[1]] - sall[L[0]].start[L[1]] <= 60000) { if (x[0] > L[0]) skeep[skeep.length - 1] = x; }
    else skeep.push(x);
  });
  sidx = skeep;
  if (sidx.length) R.strava = gather(sall, sidx, function () { return SRC.strava; });
  // Strava activities with no GPS (workouts): the same one loaded twice is kept once.
  var wk = [], seen = {};
  (base && base.workouts ? [base.workouts] : []).concat(sv.map(function (p) { return p.workouts || []; })).forEach(function (L) {
    L.forEach(function (w) { var k = w.t + '|' + w.dur; if (seen[k] === undefined) { seen[k] = wk.length; wk.push(w); } else wk[seen[k]] = w; });   // the newer file's copy wins
  });
  if (wk.length) R.workouts = wk.sort(function (a, b) { return a.t - b.t; });
  return R;
}
// The trips at [[part, index], …] as one set of arrays.
function gather(all, out, src) {
  var n = out.length, npts = 0;
  var R = { start: new Float64Array(n), end: new Float64Array(n), day: new Int32Array(n), mode: new Uint8Array(n),
    km: new Float32Array(n), est: new Uint8Array(n), off: new Int16Array(n), orig: new Float32Array(n), from: new Float32Array(2 * n), to: new Float32Array(2 * n), srcs: new Uint8Array(n), sport: new Uint8Array(n), stype: [], smeta: [],
    gby: new Uint8Array(n), gconf: new Uint8Array(n) };
  out.forEach(function (x) { var p = all[x[0]]; npts += p.pathOff[x[1] + 1] - p.pathOff[x[1]]; });
  R.pathPts = new Float32Array(2 * npts); R.pathT = new Float32Array(npts); R.pathOff = new Uint32Array(n + 1);
  var w = 0;
  out.forEach(function (x, j) {
    var p = all[x[0]], i = x[1];
    R.start[j] = p.start[i]; R.end[j] = p.end[i]; R.day[j] = p.day[i]; R.mode[j] = p.mode[i]; R.km[j] = p.km[i]; R.est[j] = p.est[i];
    R.off[j] = p.off ? p.off[i] : NO_OFF; R.orig[j] = p.orig ? p.orig[i] : 0;
    // How a guessed type was found and how sure it is (see retypeGuessed); worked out again on every load.
    if (p.gconf) { R.gby[j] = p.gby[i]; R.gconf[j] = p.gconf[i]; }
    R.from[2 * j] = p.from[2 * i]; R.from[2 * j + 1] = p.from[2 * i + 1]; R.to[2 * j] = p.to[2 * i]; R.to[2 * j + 1] = p.to[2 * i + 1];
    R.srcs[j] = src(p, i); R.sport[j] = p.sport ? p.sport[i] : 0; R.stype.push(p.stype && p.stype[i] || ''); R.smeta.push(p.smeta && p.smeta[i] || null);
    for (var q = p.pathOff[i]; q < p.pathOff[i + 1]; q++, w++) { R.pathPts[2 * w] = p.pathPts[2 * q]; R.pathPts[2 * w + 1] = p.pathPts[2 * q + 1]; R.pathT[w] = p.pathT[q]; }
    R.pathOff[j + 1] = w;
  });
  return R;
}

// Strava activities replace the Timeline trips they cover: a trip at least half inside an
// activity's time is the same journey recorded less precisely, whatever transport Timeline
// thought it was. Activities Timeline missed are added. Flights are never replaced.
// The replaced Timeline trips stay in the result, marked in dup, so choosing Timeline as the
// only source shows them again (apply leaves them out otherwise).
// R itself is left as loaded (it is what gets saved); the result also has repl, the number
// of Timeline trips each Strava trip replaced, dup, and stravaStats.
// Trips shown with every source: a Timeline trip a Strava activity replaced isn't counted.
// dup is 1 for a trip inside an activity's time, 2 for a bit right next to one (see stravaEdges).
function isDup(i) { return D.dup ? D.dup[i] > 0 : false; }
function tripTotal() {
  if (!D.dup) return D.day.length;
  for (var i = 0, c = 0; i < D.dup.length; i++) if (!D.dup[i]) c++;
  return c;
}
// Kinds of travel that count as the same activity when a Timeline trip sits next to one.
function stravaFamily(m) { return VOTE_GROUP[MODES[m]] || ''; }
var EDGE_GAP = 5 * 60000, STAY_NEAR = 10 * 60000, STAY_KM = 0.25, EDGE_DUR = 20 * 60000, EDGE_KM = 0.6, COPY_SHIFT = 15 * 60000, COPY_KM = 0.4;
// Timeline trips right next to an activity, of the same kind, that are the activity recorded less
// precisely: Timeline keeps moving through the start or end of a ride that was cropped in Strava
// (GPS fixes before and after it, within EDGE_GAP of it, never more than EDGE_KM from its start or
// end, each under EDGE_DUR), or it has the same journey a few minutes off (both ends within COPY_KM
// of the activity's, start and end each within COPY_SHIFT). A walk to the bike is another kind, and a
// ride after a stop of a minute or more (a stay between them) is a trip of its own, so both stay, and so
// are bits that leave from or reach a stay more than STAY_KM from the activity's start or end.
// Marks them in drop with 2 and returns how many each activity took.
function stravaEdges(R, S, ord, first, drop) {
  var n = R.start.length, m = S.start.length, fly = MODES.indexOf('FLYING'), took = new Uint16Array(m);
  function near(i, la, lo, lim) {
    var a = R.pathOff[i], b = R.pathOff[i + 1];
    if (b - a < 1) return kmLL(R.from[2 * i], R.from[2 * i + 1], la, lo) <= lim && kmLL(R.to[2 * i], R.to[2 * i + 1], la, lo) <= lim;
    for (var q = a; q < b; q++) if (kmLL(R.pathPts[2 * q], R.pathPts[2 * q + 1], la, lo) > lim) return false;
    return true;
  }
  // A stay of a minute or more between two times means you stopped there: what comes after is a trip of its own.
  var nv = R.vs ? R.vs.length : 0, vo = Array.from({ length: nv }, function (_, x) { return x; }).sort(function (a, b) { return R.vs[a] - R.vs[b]; }), vmax = 0;
  for (var v = 0; v < nv; v++) vmax = Math.max(vmax, R.ve[v] - R.vs[v]);
  function stopped(a, b) {
    if (b - a < 60000) return false;
    var lo = 0, hi = nv; while (lo < hi) { var mid = (lo + hi) >> 1; if (R.vs[vo[mid]] < a - vmax) lo = mid + 1; else hi = mid; }
    for (var x = lo; x < nv && R.vs[vo[x]] < b; x++) if (Math.min(b, R.ve[vo[x]]) - Math.max(a, R.vs[vo[x]]) >= 60000) return true;
    return false;
  }
  // The stay where bits going out from the activity (before: the stay they left; after: the one they reached)
  // must be the activity's own end, within STAY_KM: a short ride on to a café 400 m away is a trip of its own.
  // The longest run of bits that passes is kept, marked 2 in drop.
  function keep(chain, la, lo, before) {
    for (var c = chain.length; c > 0; c--) {
      var last = chain[c - 1], t = before ? R.start[last] : R.end[last], bad = false;
      var lo_ = 0, hi = nv; while (lo_ < hi) { var mid = (lo_ + hi) >> 1; if (R.vs[vo[mid]] < t - vmax - STAY_NEAR) lo_ = mid + 1; else hi = mid; }
      for (var x = lo_; x < nv && R.vs[vo[x]] <= t + STAY_NEAR; x++) {
        var w = vo[x], at = before ? R.ve[w] : R.vs[w];
        if (at >= t - STAY_NEAR && at <= t + STAY_NEAR && kmLL(R.vll[2 * w], R.vll[2 * w + 1], la, lo) > STAY_KM) { bad = true; break; }
      }
      if (!bad) { for (var y = 0; y < c; y++) drop[chain[y]] = 2; return c; }
    }
    return 0;
  }
  function ok(i, fam) { return !drop[i] && R.mode[i] !== fly && fam && stravaFamily(R.mode[i]) === fam; }
  for (var k = 0; k < m; k++) {
    var fam = stravaFamily(S.mode[k]), s = S.start[k], e = S.end[k], j, i, cur, hit;
    if (!fam) continue;
    var sa = S.pathOff[k], sb = S.pathOff[k + 1] - 1;
    if (sb < sa) continue;
    var fLa = S.pathPts[2 * sa], fLo = S.pathPts[2 * sa + 1], tLa = S.pathPts[2 * sb], tLo = S.pathPts[2 * sb + 1];
    // The same journey a few minutes off.
    for (j = first(s - COPY_SHIFT); j < n && R.start[ord[j]] <= s + COPY_SHIFT; j++) {
      i = ord[j];
      if (!ok(i, fam) || Math.abs(R.end[i] - e) > COPY_SHIFT) continue;
      if (kmLL(R.from[2 * i], R.from[2 * i + 1], fLa, fLo) <= COPY_KM && kmLL(R.to[2 * i], R.to[2 * i + 1], tLa, tLo) <= COPY_KM) { drop[i] = 2; took[k]++; }
    }
    // Bits before the start, one after another back from it.
    var chain = [];
    for (cur = s; ; cur = R.start[hit]) {
      hit = -1;
      for (j = first(cur) - 1; j >= 0 && R.start[ord[j]] >= cur - EDGE_GAP - EDGE_DUR; j--) {
        i = ord[j];
        if (ok(i, fam) && chain.indexOf(i) < 0 && R.end[i] >= cur - EDGE_GAP && R.end[i] <= e && R.end[i] - R.start[i] <= EDGE_DUR && !stopped(R.end[i], cur) && near(i, fLa, fLo, EDGE_KM)) { hit = i; break; }
      }
      if (hit < 0) break;
      chain.push(hit);
    }
    took[k] += keep(chain, fLa, fLo, true);
    // Bits after the end, one after another on from it.
    chain = [];
    for (cur = e; ; cur = R.end[hit]) {
      hit = -1;
      for (j = first(s); j < n && R.start[ord[j]] <= cur + EDGE_GAP; j++) {
        i = ord[j];
        if (ok(i, fam) && chain.indexOf(i) < 0 && R.end[i] > cur && R.end[i] - R.start[i] <= EDGE_DUR && !stopped(cur, R.start[i]) && near(i, tLa, tLo, EDGE_KM)) { hit = i; break; }
      }
      if (hit < 0) break;
      chain.push(hit);
    }
    took[k] += keep(chain, tLa, tLo, false);
  }
  return took;
}
function withStrava(R) {
  var S = R.strava;
  if (!S || !S.start.length) return R;
  var n = R.start.length, m = S.start.length, i, j, k, fly = MODES.indexOf('FLYING');
  var ord = Array.from({ length: n }, function (_, x) { return x; }).sort(function (a, b) { return R.start[a] - R.start[b]; });
  var maxDur = 0;
  for (i = 0; i < n; i++) if (R.mode[i] !== fly) maxDur = Math.max(maxDur, R.end[i] - R.start[i]);
  function first(t) { var lo = 0, hi = n; while (lo < hi) { var mid = (lo + hi) >> 1; if (R.start[ord[mid]] < t) lo = mid + 1; else hi = mid; } return lo; }
  var drop = new Uint8Array(n), cnt = new Uint16Array(m), off = new Int16Array(m), matched = 0, replaced = 0;
  for (k = 0; k < m; k++) {
    var s = S.start[k], e = S.end[k], o = S.off ? S.off[k] : NO_OFF;
    for (j = first(s - maxDur); j < n && R.start[ord[j]] < e; j++) {
      i = ord[j];
      if (R.mode[i] === fly) continue;
      var dur = R.end[i] - R.start[i], ov = Math.min(e, R.end[i]) - Math.max(s, R.start[i]);
      if (dur > 0 ? ov >= dur / 2 : R.start[i] >= s) {
        if (!drop[i]) { drop[i] = 1; replaced++; }
        cnt[k]++;
        if (o === NO_OFF) o = R.off[i];
      }
    }
    if (cnt[k]) matched++;
    // No trip to take the local time from: use the nearest trip within 3 days that has one.
    for (var step = 0, at = first(s); o === NO_OFF && step < 40; step++) {
      var a = ord[at - 1 - step], b = ord[at + step];
      if (b != null && R.off[b] !== NO_OFF && R.start[b] - s < 3 * 864e5) o = R.off[b];
      else if (a != null && R.off[a] !== NO_OFF && s - R.start[a] < 3 * 864e5) o = R.off[a];
    }
    off[k] = o;
  }
  var took = stravaEdges(R, S, ord, first, drop);
  for (k = 0; k < m; k++) if (took[k]) { if (!cnt[k]) matched++; cnt[k] += took[k]; replaced += took[k]; }
  var list = [];
  for (i = 0; i < n; i++) list.push([0, i]);
  for (k = 0; k < m; k++) list.push([1, k]);
  list.sort(function (x, y) { return (x[0] ? S : R).start[x[1]] - (y[0] ? S : R).start[y[1]]; });
  var O = gather([R, S], list, function (p, x) { return p === S ? SRC.strava : p.srcs ? p.srcs[x] : 0; });
  O.repl = new Uint16Array(list.length);
  O.dup = new Uint8Array(list.length);
  list.forEach(function (x, j) {
    if (!x[0]) { O.dup[j] = drop[x[1]]; return; }
    var k_ = x[1];
    O.repl[j] = cnt[k_];
    O.est[j] |= STRAVA;
    if (off[k_] !== NO_OFF) { O.off[j] = off[k_]; O.day[j] = Math.floor((S.start[k_] + off[k_] * 60000) / 864e5); }
  });
  ['vs', 've', 'vday', 'voff', 'vll', 'vtype', 'vname', 'vpid', 'vgoog', 'vsrcs', 'files', 'strava', 'track', 'workouts'].forEach(function (key) { O[key] = R[key]; });
  var apps = {};
  for (k = 0; k < m; k++) { var sm = S.smeta && S.smeta[k], a = sm && sm.app != null ? sm.app : 'Strava'; apps[a] = (apps[a] || 0) + 1; }
  O.stravaStats = { acts: m, matched: matched, replaced: replaced, added: m - matched, apps: apps };
  return O;
}
function stravaText(st) {
  if (!st) return '';
  var one = actsLabel(st), apps = Object.keys(st.apps || {}).filter(Boolean);
  return fmt(st.acts) + (one === 'Activities' ? ' recorded ' + (st.acts === 1 ? 'activity' : 'activities') + (apps.length ? ' (' + apps.join(', ') + ')' : '') : ' ' + one + ' ' + (st.acts === 1 ? 'activity' : 'activities')) + ': ' + fmt(st.matched) + ' replaced ' + fmt(st.replaced) + ' Google Timeline trip' + (st.replaced === 1 ? '' : 's') +
    (st.added ? ', ' + fmt(st.added) + ' added where Google Timeline had nothing' : '') + '.';
}
function runParser(files) {
  return new Promise(function (resolve) {
    var results = [], errors = [], skipped = 0, worker = null;
    try { worker = new Worker(URL.createObjectURL(new Blob([$('parser').textContent], { type: 'text/javascript' }))); } catch (e) { worker = null; }
    function done() { resolve({ results: results, errors: errors, skipped: skipped }); }
    if (worker) {
      worker.onmessage = function (e) {
        var m = e.data;
        if (m.type === 'progress') busy(m.text);
        else if (m.type === 'file') results.push(m.result);
        else if (m.type === 'error') { if (m.skipped) skipped++; else errors.push(m.name + ': ' + m.text); }
        else if (m.type === 'done') { worker.terminate(); done(); }
      };
      worker.onerror = function () { worker.terminate(); mainThread(); };
      // The airports, for the check on places Google moved (see movedPlaces).
      if (!AP) buildAirports();
      worker.postMessage({ files: files, airports: AP.all.map(function (a) { return [a.lat, a.lng]; }) });
    } else mainThread();
    function mainThread() {
      results = []; errors = []; skipped = 0;
      (function next(i) {
        if (i >= files.length) { done(); return; }
        busy('Reading ' + files[i].name + '…');
        parseFile(files[i], function () {}).then(function (r) { [].concat(r).forEach(function (x) { x.name = files[i].name; results.push(x); }); })
          .catch(function (err) { if (err && err.message === NOT_TIMELINE) skipped++; else errors.push(files[i].name + ': ' + (err && err.message || err)); })
          .then(function () { next(i + 1); });
      })(0);
    }
  });
}
// Your edits files are picked out first (see mrIsFile) and loaded on their own; the rest are location files.
function importFiles(list) {
  if (openId === 'about' || openId === 'getFiles') closeSheets();
  var all = Array.prototype.slice.call(list);
  Promise.all(all.map(mrIsFile)).then(function (is) {
    var rules = all.filter(function (_, k) { return is[k]; }), rest = all.filter(function (_, k) { return !is[k]; });
    // A .geojson a routine names as its line is the line, not location data (see mrLineNames).
    return Promise.all(rules.map(function (f) { return f.text().catch(function () { return ''; }); })).then(function (texts) {
      var names = mrLineNames(texts), lines = rest.filter(function (f) { return names[f.name]; });
      rest = rest.filter(function (f) { return !names[f.name]; });
      var p = rules.length ? mrImport(rules) : Promise.resolve();
      if (lines.length) p.then(function () { mrImportLines(lines); });
      if (rest.length || !rules.length && !lines.length) importLocationFiles(rest);
    });
  });
}
function importLocationFiles(list) {
  var files = Array.prototype.filter.call(list, function (f) { return isLocationName(f.name); });
  if (!files.length) { setStatus('No location files found there. Files that load: Google Timeline and Dawarich (.json), Strava and Garmin exports (.zip), and .gpx, .kml, .kmz, .geojson, .tcx and .fit files.', true); return; }
  setStatus('');
  busy('Reading…');
  runParser(files).then(function (r) {
    if (!r.results.length) { busy(''); setStatus(r.errors.length ? r.errors.join(' · ') : NOT_TIMELINE, true); return; }
    busy('Reading your trips…');
    setTimeout(function () {
      // Your own files replace the demo rather than joining it.
      if (DEMO) { RAW = null; leaveDemo(); }
      var next = merge(RAW, r.results);
      setDataSoon(next).then(function () {
        // Saved after the trips are set up, which leaves out bad GPS jumps, so the saved copy is the cleaned one.
        saveData(next);
        busy('');
        var nv = D.vs.length;
        var onlyStrava = r.results.every(function (x) { return x.strava; }), nfiles = new Set(r.results.map(function (x) { return x.name; })).size;
        var msg = onlyStrava ? '' : 'Loaded ' + tripsText(tripTotal()) + (nv ? ' and ' + fmt(nv) + ' stays' : '') + ' from ' + nfiles + ' file' + (nfiles > 1 ? 's' : '') + '.';
        if (r.skipped) msg += ' Skipped ' + r.skipped + ' file' + (r.skipped > 1 ? 's' : '') + ' without location data.';
        if (next.dropped) msg += ' Left out ' + fmt(next.dropped) + ' trips already covered by another export.';
        if (next.gapKept) msg += ' Kept ' + tripsText(next.gapKept) + ' from ' + pointsName(next.files) + ' where Google Timeline recorded nothing.';
        if (next.redrawn) msg += ' Drew ' + tripsText(next.redrawn) + ' along the GPS track from ' + pointsName(next.files) + '.';
        if (next.simReplaced) msg += ' Simulated trips replaced ' + fmt(next.simReplaced) + ' exported trip' + (next.simReplaced === 1 ? '' : 's') + '.';
        if (r.results.some(function (x) { return x.strava; })) msg += ' ' + stravaText(D.stravaStats);
        msg = msg.trim();
        if (r.errors.length) msg += ' Problems: ' + r.errors.join(' · ');
        setStatus(msg, r.errors.length > 0);
        // First your map. After a while, without a Home in Your edits, the question whether the likeliest
        // place is home. Packs are offered on a trip they'd help (packHint in packs.js).
        setTimeout(homeAsk, HOME_AFTER);
      });
    }, 30);
  });
}
$('fileIn').addEventListener('change', function () { closeSheets(); importFiles(this.files); this.value = ''; });
$('dirIn').addEventListener('change', function () { importFiles(this.files); this.value = ''; });
// The welcome Load button's chevron opens a small menu (like a split Send button) with Load a whole folder.
(function () {
  var more = $('loadMore'), menu = $('loadMenu'), item = $('loadFolder');
  function show(open) {
    menu.hidden = !open; more.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) item.focus();
  }
  more.addEventListener('click', function (e) { e.stopPropagation(); show(menu.hidden); });
  item.addEventListener('click', function () { show(false); $('dirIn').click(); });
  document.addEventListener('click', function (e) { if (!menu.hidden && !$('loadSplit').contains(e.target)) show(false); });
  $('loadSplit').addEventListener('keydown', function (e) { if (e.key === 'Escape' && !menu.hidden) { show(false); more.focus(); } });
})();
// About and How to get your files: side panels, from the landing; About also from the Menu, with a way back.
function openAbout(id, fromMenu) {
  $('aboutBack').hidden = !fromMenu;
  openSheet(id);
  $(id).querySelector('.about-body').scrollTop = 0;
}
$('aboutBtn').addEventListener('click', function () { openAbout('about'); });
$('filesBtn').addEventListener('click', function () { openAbout('getFiles'); });
$('settingsAbout').addEventListener('click', function () { openAbout('about', true); });
document.body.addEventListener('dragover', function (e) { e.preventDefault(); });
document.body.addEventListener('drop', function (e) { e.preventDefault(); if (e.dataTransfer.files.length) importFiles(e.dataTransfer.files); });

// ---------- demo ----------
// Made-up data (three years of someone living in Amsterdam, from source/demo/make_demo.py) to look
// around before loading a file. It is read like any Timeline.json but never saved, so leaving it
// (a reload) goes back to the welcome page, and loading your own files replaces it.
// DEMO holds your own Countries visited setting, which the demo turns on for itself.
var DEMO = null;
$('demoBtn').addEventListener('click', function () {
  closeSheets();
  setStatus('');
  busy('Opening the demo…');
  // The demo's Timeline, and the Strava export of the activities the same made-up person recorded
  // (runs, road rides, Halfbike loops and hikes with heart rate, and the Halfbike as gear, from
  // source/demo/make_activities.py). The demo opens without them if they don't load.
  function get(url, name) {
    return fetch(url).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.blob();
    }).then(function (b) { return new File([b], name); });
  }
  Promise.all([get('demo.json', 'demo.json'), get('demo-activities.zip', 'demo-activities.zip').catch(function () { return null; })]).then(function (fs) {
    return runParser(fs.filter(Boolean));
  }).then(function (r) {
    if (!r.results.length) throw new Error('no data');
    DEMO = { cc: PREFS.cc };
    document.documentElement.classList.add('demo');
    $('demoBar').hidden = false;
    PREFS.cc = true;
    syncLayersUI();
    RAW = null;
    // Your own Your edits don't apply to the made-up person; a file loaded during the demo does, unsaved.
    MR = null;
    return setDataSoon(merge(null, r.results)).then(function () {
      // The demo opens on all of its data, the whole map in view.
      F.dm = 'all';
      allCalendar();
      syncFilterUI();
      mapReset();
      apply();
      busy('');
    });
  }).catch(function () {
    busy('');
    setStatus('The demo couldn’t open. Check your internet connection and try again.', true);
  });
});
function leaveDemo() {
  if (!DEMO) return;
  PREFS.cc = DEMO.cc;
  DEMO = null;
  savePrefs(); syncLayersUI();
  document.documentElement.classList.remove('demo');
  $('demoBar').hidden = true;
}
$('demoExit').addEventListener('click', function () { leaveDemo(); location.reload(); });

// ---------- remember the last import on this device ----------
// Kept in this browser's IndexedDB so the app opens with it next time. Nothing leaves the device.
function withStore(name, mode, fn) {
  return new Promise(function (resolve, reject) {
    var rq;
    try { rq = indexedDB.open(name, 1); } catch (e) { reject(e); return; }
    rq.onupgradeneeded = function () { rq.result.createObjectStore('kv'); };
    rq.onerror = function () { reject(rq.error); };
    rq.onsuccess = function () {
      var db = rq.result, tx = db.transaction('kv', mode), req = fn(tx.objectStore('kv'));
      tx.oncomplete = function () { db.close(); resolve(req.result); };
      tx.onerror = tx.onabort = function () { db.close(); reject(tx.error); };
    };
  });
}
function saveData(R) {
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* ignore */ }
  var keep = {};
  ['start', 'end', 'day', 'mode', 'km', 'est', 'off', 'orig', 'from', 'to', 'srcs', 'pathPts', 'pathT', 'pathOff',
    'vs', 've', 'vday', 'voff', 'vll', 'vtype', 'vname', 'vpid', 'vgoog', 'vsrcs', 'files', 'strava', 'track', 'workouts'].forEach(function (k) { keep[k] = R[k]; });
  return withStore('btdt', 'readwrite', function (s) { return s.put(keep, 'trips'); }).catch(function () { /* this visit still works */ });
}
function loadSaved() {
  var get = function (s) { return s.get('trips'); };
  var load = function (name) { return withStore(name, 'readonly', get).catch(function () { return null; }); };
  return load('btdt').then(function (R) {
    if (R && R.day) return R;
    // Trips saved while the app was called Timeliner: same format, so they are copied over as they are.
    return load('timeliner').then(function (prev) {
      if (prev && prev.day) { saveData(prev); return prev; }
      // Trips saved by Transport Footprint 1.0 on this device.
      return load('footprint').then(function (old) {
        if (old && old.day) { saveData(upgrade(old)); return old; }
        return null;
      });
    });
  });
}
// Remove from this device: Your edits changes not exported are offered for download first, then it asks.
$('forgetBtn').addEventListener('click', function () {
  if (MR && MR.changes.length) mrBeforeLosing('Remove', forgetAll);
  else mrConfirm('Remove', 0, forgetAll);
});
function forgetAll() {
  // A clean sheet: the packs are offered again for the new trips (installed ones are not).
  PREFS.packAsked = []; PREFS.roadAsked = []; savePrefs();
  var del = function (s) { s.delete('myrules'); s.delete('edits'); return s.delete('trips'); };
  Promise.all([withStore('btdt', 'readwrite', del).catch(function () {}), withStore('timeliner', 'readwrite', del).catch(function () {}), withStore('footprint', 'readwrite', del).catch(function () {})])
    .then(function () { location.reload(); });
}
