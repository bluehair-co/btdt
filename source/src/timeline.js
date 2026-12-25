// ---------- timeline ----------
// A list of every trip in the selection, newest first, one printed card per day. Only the days near
// the visible part are in the page, so years of trips scroll smoothly. The search box above
// it is the same filter as the one in Filters (F.q): trips whose title, places or type hold every
// word typed, everywhere in the app.
var TL = { days: [], tops: [], total: 0, sel: null, r0: -1, r1: -1, map: null, layer: null, q: '', words: [], hay: null, n: 0 };
// Each day is a printed card (crop marks round it, like the Insights cards): its date and totals on
// top, then its trips, their icons joined by a line. Heights in px: the space above the first card,
// a card's head, a trip, a card's top and bottom padding, the gap between cards, the end of the list.
var TL_H = { first: 14, head: 52, row: 64, stay: 56, padT: 6, padB: 8, gap: 30, end: 120 };
// Stays of at least this long are listed between the trips (the whole stay counts, not one day's part).
var TL_STAY_MIN = 15 * 60000;
// Lower case without accents, so "cafe" finds "Café" and "zurich" finds "Zürich".
function tlNorm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
// What a trip can be found by: its title (Strava, activity file or Trip info), where it
// started and ended, and its type or sport.
function tlHay(i) {
  var h = TL.hay || (TL.hay = {});
  if (h[i] === undefined) {
    var lab = String(tripLabel(i)).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    h[i] = tlNorm([tripName(i), tripRoute(i), lab, LABEL[modeOf(i)] || ''].join(' \n '));
  }
  return h[i];
}
// A stay is found by its place's name.
function tlStayHay(v) {
  var h = TL.vhay || (TL.vhay = {});
  if (h[v] === undefined) h[v] = tlNorm(tlStayName(v));
  return h[v];
}
function tlMatch(i, stay) {
  if (!TL.words.length) return true;
  var h = stay ? tlStayHay(i) : tlHay(i);
  for (var w = 0; w < TL.words.length; w++) if (h.indexOf(TL.words[w]) < 0) return false;
  return true;
}
// The place a stay was at: its spot (name, icon and page), worked out once per build for all stays.
function tlSpot(v) {
  if (!TL.spots) {
    needPlaces(); findHome();
    var all = [];
    for (var k = 0; k < D.vs.length; k++) if (D.pv[k] >= 0) all.push(k);
    TL.spots = {};
    spotsOf(all).forEach(function (sp) { TL.spots[sp.key] = sp; });
  }
  return D.pv[v] >= 0 ? TL.spots[spotKey(v)] : null;
}
function tlStayName(v) {
  var sp = tlSpot(v);
  if (!sp) return D.vname && D.vname[v] || 'A place';
  return sp._tlName || (sp._tlName = spotName(sp));
}
// The local day a moment falls on, in the stay's own time zone.
function tlDayAt(ms, off) { return Math.floor((ms + (off === NO_OFF || off == null ? -new Date(ms).getTimezoneOffset() : off) * 60000) / 864e5); }
function tlDayStart(d, off) { return d * 864e5 - (off === NO_OFF || off == null ? -new Date(d * 864e5).getTimezoneOffset() : off) * 60000; }
// keepHay: only the search changed, so the trips' and places' names are still good.
// Each day holds its entries newest first: trips (an index) and parts of stays ({ v, t, part }, where
// part is 'all' for a stay on one day, 'from' on its first day, 'until' on its last and 'day' between).
function buildTimeline(keepHay) {
  if (keepHay !== true) { TL.hay = TL.vhay = null; TL.spots = null; }
  var by = {}, n = 0, selIn = false, j, i, d;
  function dayOf(d) { return by[d] || (by[d] = { d: d, items: [], km: 0, trips: 0 }); }
  for (j = 0; j < sel.length; j++) {
    i = sel[j];
    var dy = dayOf(D.day[i]);
    dy.items.push({ i: i, t: D.start[i] }); dy.km += D.km[i]; dy.trips++; n++;
    if (i === TL.sel) selIn = true;
  }
  // Stays, unless the filters pick trips by type or gear (then only those trips are asked for).
  if (!tripsOnly()) for (j = 0; j < selV.length; j++) {
    var v = selV[j];
    if (D.ve[v] - D.vs[v] < TL_STAY_MIN) continue;
    var off = D.voff[v], d0 = D.vday[v], d1 = Math.max(d0, tlDayAt(D.ve[v] - 1, off));
    // A stay of many weeks (a home with no trips recorded) is shown on its first and last day only.
    var long = d1 - d0 > 31;
    for (d = d0; d <= d1; d++) {
      if (long && d > d0 && d < d1) { d = d1 - 1; continue; }
      if (d > d0 && !dayOk(d)) continue;
      dayOf(d).items.push({ v: v, t: d === d0 ? D.vs[v] : tlDayStart(d, off), part: d0 === d1 ? 'all' : d === d0 ? 'from' : d === d1 ? 'until' : 'day' });
    }
  }
  var days = Object.keys(by).map(Number).sort(function (a, b) { return b - a; }).map(function (d) {
    var dy = by[d]; dy.items.sort(function (a, b) { return b.t - a.t; }); return dy;
  });
  var tops = [], y = TL_H.first;
  for (var k = 0; k < days.length; k++) {
    tops.push(y);
    var h = 0;
    days[k].items.forEach(function (e) { h += e.v != null ? TL_H.stay : TL_H.row; });
    y += TL_H.padT + TL_H.head + h + TL_H.padB + TL_H.gap;
  }
  tops.push(y); y += days.length ? TL_H.end : 400;
  TL.days = days; TL.tops = tops; TL.total = y; TL.n = n; TL.r0 = TL.r1 = -1;
  $('tlInner').style.height = y + 'px';
  if (TL.sel != null && !selIn) tlClose();
  $('tlList').scrollTop = 0;
  tlLayout();
}
function tlLayout() {
  if (TL.map && $('tripMap')) TL.map.invalidateSize();
  tlRender(true);
}
// Index of the card (or the end of the list, the last index) at height y.
function tlAt(y) {
  var lo = 0, hi = TL.tops.length - 1;
  while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (TL.tops[mid] <= y) lo = mid; else hi = mid - 1; }
  return lo;
}
// A trip: its type (or its own name, from Trip info or its file, with the type under it), when and
// how far. Where it went from and to needn't be said: the stays above and below it say so.
function tlTrip(i) {
  var m = modeOf(i), ms = D.end[i] - D.start[i], name = tripName(i);
  var when = clock(D.start[i], D.off[i]) + (ms > 0 ? '–' + clock(D.end[i], D.off[i]) : '') + (D.est[i] & 16 ? ' · ' + esc(actApp(i) || 'Activity') : D.est[i] & 4 ? ' · transport guessed' : '');
  return '<button type="button" class="tl-trip" data-i="' + i + '" aria-pressed="' + (i === TL.sel && TL.selV == null) + '">' + badge(m, false, D.est[i] & 16 ? actApp(i) || true : 0, tripIcon(i)) +
    '<span class="t"><b>' + (name ? esc(name) : tripLabel(i) + simTag(i)) + '</b><small>' + (name ? tripLabel(i) + simTag(i) + ' · ' : '') + when + '</small></span>' +
    '<span class="r">' + dist(D.km[i]) + '<small>' + (ms > 0 ? duration(ms) : '') + '</small></span></button>';
}
// A stay: the place's own icon (smaller, on the same line as the trips), its name, and when.
function tlStayId(e) { return e.v + ':' + e.t; }
function tlStay(e) {
  var v = e.v, off = D.voff[v], sp = tlSpot(v), ms = D.ve[v] - D.vs[v];
  var when = e.part === 'all' ? clock(D.vs[v], off) + '–' + clock(D.ve[v], off) :
    e.part === 'from' ? 'From ' + clock(D.vs[v], off) :
    e.part === 'until' ? 'Until ' + clock(D.ve[v], off) : 'All day';
  return '<button type="button" class="tl-trip tl-stay"' + (sp ? ' data-spot="' + esc(sp.key) + '" data-e="' + tlStayId(e) + '" aria-pressed="' + (tlStayId(e) === TL.selV) + '"' : ' disabled') + '><span class="tl-slot">' + (sp ? lookBadge(spotLook(sp), true) : badgeHtml('var(--rule)', 'pin', true)) + '</span>' +
    '<span class="t"><b>' + esc(tlStayName(v)) + '</b><small>' + when + '</small></span>' +
    '<span class="r">' + duration(ms) + '</span></button>';
}
function tlRender(force) {
  var list = $('tlList'), st = list.scrollTop, h = list.clientHeight || innerHeight;
  var a = tlAt(Math.max(0, st - 600)), b = tlAt(st + h + 600);
  if (!force && a === TL.r0 && b === TL.r1) return;
  TL.r0 = a; TL.r1 = b;
  var out = '';
  for (var k = a; k <= b; k++) {
    var top = 'style="top:' + TL.tops[k] + 'px"';
    if (k < TL.days.length) {
      var dy = TL.days[k], rows = '';
      for (var t = 0; t < dy.items.length; t++) { var e = dy.items[t]; rows += e.v != null ? tlStay(e) : tlTrip(e.i); }
      // The line runs from the first icon to the last; an arrowhead just under the top one and one just
      // over the bottom one point up it, the way the day went (newest at the top).
      var e0 = dy.items[0], e1 = dy.items[dy.items.length - 1], h0 = e0.v != null ? TL_H.stay : TL_H.row, h1 = e1.v != null ? TL_H.stay : TL_H.row;
      var arrows = dy.items.length > 1 ? '<i class="tl-arrow" style="top:' + (h0 / 2 + (e0.v != null ? 17 : 20) + 4) + 'px"></i><i class="tl-arrow" style="bottom:' + (h1 / 2 + (e1.v != null ? 17 : 20) + 4) + 'px"></i>' : '';
      out += '<section class="tl-item" ' + top + '><div class="tl-card"><div class="tl-day"><h2>' + longDate(dy.d) + '</h2></div>' +
        '<div class="tl-rows" style="--lt:' + h0 / 2 + 'px;--lb:' + h1 / 2 + 'px">' + rows + arrows + '</div></div></section>';
    } else {
      var q = '<mark>\u201c' + esc(TL.q) + '\u201d</mark>';
      if (!TL.days.length) out += '<div class="tl-item tl-end tl-empty" ' + top + '>' + emptyCard() + '</div>';
      else out += '<div class="tl-item tl-end" ' + top + '>' + (!TL.words.length ? (!sel.length ? 'No trips match your filters.' : 'That’s all ' + tripsText(sel.length) + ' for ' + esc(filterText()) + '.') :
        !sel.length ? 'No trips match ' + q + ' in ' + esc(filterText(true)) + '.' :
        tripsText(sel.length) + (sel.length === 1 ? ' matches ' : ' match ') + q + ' in ' + esc(filterText(true)) + '.') + '</div>';
    }
  }
  $('tlInner').innerHTML = out;
}
var tlRaf = 0;
$('tlList').addEventListener('scroll', function () { if (!tlRaf) tlRaf = requestAnimationFrame(function () { tlRaf = 0; tlRender(); }); }, { passive: true });
$('tlInner').addEventListener('click', function (ev) {
  var st = ev.target.closest('.tl-stay[data-spot]');
  // One row is marked: the place opened here takes over from the trip.
  if (st) { if (openSpot(st.dataset.spot)) { TL.sel = null; TL.selV = st.dataset.e; tlRender(true); } return; }
  var b = ev.target.closest('.tl-trip[data-i]');
  if (!b) return;
  // One tap opens the trip, with its map at the top of the sheet (tlSheetMap).
  var i = +b.dataset.i;
  tlSelect(i, false);
  openTrip(i);
});

// The selected trip: marked in the list (and scrolled to, from the map or Insights).
function tlSelect(i, scroll) {
  if (dirty.timeline) { dirty.timeline = false; buildTimeline(); }
  // A trip opened from the map or Insights that the search hides: clear the search to show it.
  if (TL.words.length && !tlMatch(i)) tlSetSearch('');
  TL.sel = i; TL.selV = null;
  var y = -1;
  for (var k = 0; k < TL.days.length && y < 0; k++) {
    var it = TL.days[k].items, off = TL_H.padT + TL_H.head, prev = 0;
    for (var p = 0; p < it.length; p++) {
      if (it[p].i === i) { y = TL.tops[k] + (p ? off - prev : 0); break; }
      prev = it[p].v != null ? TL_H.stay : TL_H.row; off += prev;
    }
  }
  if (scroll && y >= 0) {
    // The day's card from its top, or with the trip before it still in view.
    requestAnimationFrame(function () { $('tlList').scrollTop = Math.max(0, y - TL_H.first); tlRender(true); });
  } else tlRender(true);
}
// The trip's own map at the top of its sheet, when it is opened from Timeline (the main map isn't
// in view there). Made again for each trip; the one before is let go.
function tlSheetMap(i) { sheetMap([{ pts: tripPath(i), color: cssVar(groupOf(modeOf(i)).v) }]); }
// lines: [{ pts, color }]. One line gets its start and end marked; many are drawn thinner.
function sheetMap(lines) {
  if (TL.map) { TL.map.remove(); TL.map = null; }
  var el = $('tripMap');
  if (!el) return;
  if (!window.L) { el.innerHTML = '<p class="empty">The map couldn’t load. Check your internet connection and try again.</p>'; return; }
  TL.map = L.map(el, { worldCopyJump: true, minZoom: 0, zoomControl: false, attributionControl: true, preferCanvas: lines.length > 1 }).setView([50, 8], 4);
  addTiles(TL.map);
  TL.layer = L.layerGroup().addTo(TL.map);
  var panel = cssVar('--panel'), bb = L.latLngBounds([]), one = lines.length === 1;
  lines = lines.filter(function (l) { return l.pts.length; });
  lines.forEach(function (l) { l.pts.forEach(function (q) { bb.extend(q); }); });
  function fit() {
    if (!TL.map || !bb.isValid()) return;
    TL.map.invalidateSize();
    if (bb.getNorthEast().equals(bb.getSouthWest())) TL.map.setView(bb.getCenter(), 15);
    else TL.map.fitBounds(bb, { padding: [20, 20], maxZoom: 16 });
  }
  if (one) lines.forEach(function (l) { L.polyline(l.pts, { color: panel, weight: 8, opacity: 0.9, interactive: false }).addTo(TL.layer); });
  lines.forEach(function (l) { L.polyline(l.pts, { color: l.color, weight: one ? 4.5 : 2.5, opacity: one ? 1 : 0.6, interactive: false }).addTo(TL.layer); });
  // A place: its pin, or a town's places as dots.
  lines.forEach(function (l) { if (l.pts.length === 1) L.circleMarker(l.pts[0], { radius: one ? 9 : 6, color: panel, weight: 2, fillColor: l.color, fillOpacity: 1, interactive: false }).addTo(TL.layer); });
  if (one && lines.length && lines[0].pts.length > 1) {
    var pts = lines[0].pts, color = lines[0].color;
    L.circleMarker(pts[0], { radius: 7, color: panel, weight: 2, fillColor: color, fillOpacity: 1 }).bindTooltip('Start').addTo(TL.layer);
    L.circleMarker(pts[pts.length - 1], { radius: 7, color: color, weight: 3, fillColor: panel, fillOpacity: 1 }).bindTooltip('End').addTo(TL.layer);
  }
  fit();
  // Once the sheet has slid in, its size is final.
  setTimeout(fit, 260);
}
function tlClose() {
  TL.sel = TL.selV = null;
  tlRender(true);
}

// The search boxes: one in Filters and one above the Timeline, both the search filter (F.q).
var tlQT = 0, tlTyping = false;
function tlSetSearch(v) {
  clearTimeout(tlQT);
  var q = String(v).trim();
  tlTyping = true;
  if (!F || q === F.q) syncSearch();
  else { F.q = q; syncFilterUI(); changed(); }
  tlTyping = false;
}
// Both boxes show the search in use. While typing, the box being typed in keeps what was typed (its
// spaces too); anything else that changes the search (Reset, the chip's cross) shows in both at once.
function syncSearch() {
  if (!tlTyping) clearTimeout(tlQT);
  ['tlSearch', 'fSearch'].forEach(function (id) {
    var box = $(id);
    if (!(tlTyping && document.activeElement === box) && box.value.trim() !== (F ? F.q : '')) box.value = F ? F.q : '';
    $(id + 'Clear').hidden = !box.value;
  });
}
['tlSearch', 'fSearch'].forEach(function (id) {
  var box = $(id);
  box.addEventListener('input', function () {
    var v = box.value;
    $(id + 'Clear').hidden = !v;
    clearTimeout(tlQT);
    tlQT = setTimeout(function () { tlSetSearch(v); }, 250);
  });
  box.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && box.value) { ev.stopPropagation(); box.value = ''; tlSetSearch(''); }
    else if (ev.key === 'Enter') { tlSetSearch(box.value); box.blur(); }
  });
  // Leaving the box applies what was typed, even within the short wait after a key.
  box.addEventListener('blur', function () { tlSetSearch(box.value); });
  $(id + 'Clear').addEventListener('click', function () { box.value = ''; tlSetSearch(''); box.focus(); });
});
