// ---------- opening and closing ----------
// One set of rules for everything that opens over the app (docs/design-rules.md, Opening and closing):
// - Trip, place, route, day and list pages share one sheet. A page opened from inside another keeps the
//   one before it, and the back arrow at the top left returns there (pageGo, pageBack).
// - The phone's back button, Escape and the browser's Back close the top layer only (navDepth, navCloseTop).
// - On a phone a sheet closes by dragging its header down.
// - A tool that needs the map (select, split, snap…) puts you back where you started it (toolStart, toolBack).

// ---------- pages in the trip sheet ----------
// PAGE is the page showing, PAGES the ones under it. redo draws a page again.
var PAGE = null, PAGES = [], PAGE_IN = false;
// A tap inside a page opens the next one over it; from anywhere else (the list, the map) it starts afresh.
$('tripBody').addEventListener('click', function () { PAGE_IN = true; setTimeout(function () { PAGE_IN = false; }, 0); }, true);
function pageGo(key, redo) {
  if (openId !== 'tripSheet') PAGES = [];
  else if (PAGE && PAGE.key !== key) {
    if (PAGE_IN) PAGES.push({ key: PAGE.key, redo: PAGE.redo, top: $('tripBody').scrollTop });
    else PAGES = [];
  }
  PAGE = { key: key, redo: redo };
  $('tripBack').hidden = !PAGES.length;
  navSoon();
}
function pageBack() {
  var p = PAGES.pop();
  if (!p) return false;
  PAGE = null;
  p.redo();
  $('tripBody').scrollTop = p.top;
  return true;
}
$('tripBack').addEventListener('click', pageBack);

// A simple page for a set of trips: a route, a day or some gear. o: { key, title, name, sub, badge, trips,
// button: [label, icon, fn] }. The button is the page's one action, mostly Show on the map.
var TRIPS_PAGE = null;
function tripsPage(o) {
  pageGo(o.key, function () { tripsPage(o); });
  setPinOn([]); placeLast = null; highlight(null);
  TRIPS_PAGE = o;
  var list = o.trips.slice().sort(function (a, b) { return D.start[b] - D.start[a]; }), n = list.length, km = 0, ms = 0, nt = 0;
  list.forEach(function (i) { km += D.km[i] || 0; if (D.end[i] > D.start[i]) { ms += D.end[i] - D.start[i]; nt++; } });
  var rows = [['Trips', fmt(n)], ['Distance', dist(km)]];
  if (n > 1) rows.push(['Average trip', dist(km / n) + (nt ? ', ' + duration(ms / nt) : '')]);
  if (n > 1 && D.day[list[0]] !== D.day[list[n - 1]]) rows.push(['First trip', niceDate(D.day[list[n - 1]])], ['Last trip', niceDate(D.day[list[0]])]);
  $('tripSheetTitle').textContent = o.title;
  $('tripBody').innerHTML = (tab !== 'map' ? '<div class="trip-map" id="tripMap" role="img" aria-label="Map of these trips"></div>' : '') +
    '<div class="trip-head">' + (o.badge || '') + '<div><h3>' + o.name + '</h3>' + (o.sub ? '<p>' + o.sub + '</p>' : '') + '</div></div>' +
    '<div class="btn-row u-mt-5">' + btn(o.button[0], { icon: o.button[1], attrs: 'data-page-act' }) + '</div>' +
    '<dl class="kv u-mt-6">' + rows.map(function (x) { return '<div><dt>' + x[0] + '</dt><dd>' + x[1] + '</dd></div>'; }).join('') + '</dl>' +
    '<h4 class="place-h">Trips</h4><div class="list-rows">' + list.slice(0, 300).map(function (i) { return tripRowHtml(i, true); }).join('') + '</div>' +
    (n > 300 ? '<p class="fine">Showing the latest 300.</p>' : '');
  openSheet('tripSheet');
  $('tripBody').scrollTop = 0;
  sheetMap(list.slice(0, 300).map(function (i) { return { pts: tripPath(i), color: cssVar(groupOf(modeOf(i)).v) }; }));
}
$('tripBody').addEventListener('click', function (ev) {
  var b = ev.target.closest('[data-page-act],[data-trip-map]');
  if (!b) return;
  if (b.dataset.tripMap != null) mapFrom(function () { showTripOnMap(+b.dataset.tripMap); });
  else if (TRIPS_PAGE) TRIPS_PAGE.button[2]();
});
// The map, with this trip in view and drawn on top. On a phone the sheet goes, or it would cover it.
function showTripOnMap(i) {
  if (PREFS.proj !== 'merc') setProj('merc');
  setTab('map');
  if (!initMap()) return;
  if (wide()) openTrip(i); else { closeSheets(); highlight(i); }
  var pts = tripPath(i);
  if (pts.length) map.fitBounds(L.latLngBounds(pts), wide() ? { paddingTopLeft: [60, 100], paddingBottomRight: [420, 100], maxZoom: 16 } : { padding: [40, 120], maxZoom: 16 });
}

// ---------- tools ----------
// Where a tool was started: the tab, and the page or Menu page that was open.
var TOOL = null;
function toolStart() {
  TOOL = { tab: tab, page: openId === 'tripSheet' ? PAGE : null, pages: PAGES.slice(), menu: menuSheet(openId) ? openId : null };
}
// Leaving a tool. then draws what should show instead of the page you came from (after a save).
function toolBack(then) {
  var t = TOOL;
  TOOL = null;
  if (t && t.tab !== tab) setTab(t.tab);
  if (then) { then(); return; }
  if (!t) return;
  if (t.page) { t.page.redo(); PAGES = t.pages; $('tripBack').hidden = !PAGES.length; navSoon(); }
  else if (t.menu) openMenuPage(t.menu);
}

// Show on the map, from a page in another tab: Back returns to that page, until you pick a tab yourself.
var MAP_FROM = null;
function mapFrom(show) {
  toolStart();
  MAP_FROM = tab !== 'map' ? TOOL : null;
  TOOL = null;
  show();
  navSoon();
}
document.querySelector('.dock').addEventListener('click', function () { MAP_FROM = null; navSoon(); });

// ---------- back ----------
function navTool() { return document.querySelector('.prompt:not([hidden]) [data-a="cancel"]'); }
function navDialogs() { return document.querySelectorAll('dialog[open]'); }
// How many things are open over the app, each closed by one press of Back.
function navDepth() {
  var n = navDialogs().length + document.querySelectorAll('.more-menu:not([hidden])').length;
  if (!$('calPop').hidden) n++;
  if (!$('toolsMenu').hidden) n++;
  if (navTool()) n++;
  if (document.body.classList.contains('play-mode')) n++;
  if (MAP_FROM && tab === 'map') n++;
  if (openId) n += 1 + (openId === 'tripSheet' ? PAGES.length : sheetBackBtn() ? 1 : 0);
  return n;
}
function sheetBackBtn() { return openId && $(openId).querySelector('.head-back .icon-btn:not([hidden])'); }
function navCloseTop() {
  var d = navDialogs(), b;
  if (document.querySelector('.more-menu:not([hidden])')) moreClose(null);
  else if (!$('calPop').hidden) { b = calBtn; closeCal(); if (b) b.focus(); }
  else if (!$('toolsMenu').hidden) toolsMenu(false);
  else if (d.length) { d = d[d.length - 1]; if (d.dispatchEvent(new Event('cancel', { cancelable: true })) && d.open) d.close(); }
  else if (openId) { b = sheetBackBtn(); if (b) b.click(); else closeSheets(); }
  else if ((b = navTool())) b.click();
  else if (document.body.classList.contains('play-mode')) setScrub(false);
  else if (MAP_FROM && tab === 'map') { TOOL = MAP_FROM; MAP_FROM = null; toolBack(); }
}
// Every open layer has an entry in the browser's history, so Back closes it instead of leaving the app.
// NAV.d is how many are there; navSync makes it match what is open.
var NAV = { d: history.state && history.state.nav || 0, t: 0, going: 0 };
function navSoon() { if (!NAV.t) NAV.t = setTimeout(navSync, 0); }
function navSync() {
  NAV.t = 0;
  if (NAV.going) return;
  var n = navDepth();
  if (n > NAV.d) while (NAV.d < n) history.pushState({ nav: ++NAV.d }, '');
  else if (n < NAV.d) {
    // The pop it causes is ours; if none comes (the entries are gone), carry on from here.
    NAV.going = setTimeout(function () { NAV.going = 0; NAV.d = navDepth(); }, 600);
    history.go(n - NAV.d);
  }
}
window.addEventListener('popstate', function (ev) {
  var at = ev.state && ev.state.nav || 0, steps = NAV.d - at;
  NAV.d = at;
  if (NAV.going) { clearTimeout(NAV.going); NAV.going = 0; }
  else for (; steps > 0 && navDepth(); steps--) navCloseTop();
  navSoon();
});
var navSeen = new MutationObserver(navSoon);
function navWatch(el, what) { navSeen.observe(el, { attributes: true, attributeFilter: [what] }); }
navWatch(document.body, 'class');
navWatch($('calPop'), 'hidden');
navWatch($('toolsMenu'), 'hidden');
document.querySelectorAll('dialog').forEach(function (d) { navWatch(d, 'open'); });
document.addEventListener('click', function (ev) { if (ev.target.closest('.more-btn, .more-menu')) navSoon(); });
// Escape does the same as Back. A dialog that covers everything handles its own.
document.addEventListener('keydown', function (ev) {
  if (ev.key !== 'Escape' || ev.defaultPrevented) return;
  hideTip();
  if (!document.querySelector('dialog:modal')) navCloseTop();
});
navSoon();

// ---------- dragging a sheet closed (phones) ----------
(function () {
  var g = null;
  document.addEventListener('pointerdown', function (ev) {
    var head = !wide() && ev.isPrimary && ev.target.closest('.sheet.open > .sheet-head');
    if (!head || ev.target.closest('button')) return;
    g = { el: head.parentNode, y: ev.clientY, dy: 0, t: ev.timeStamp };
    head.setPointerCapture(ev.pointerId);
  });
  document.addEventListener('pointermove', function (ev) {
    if (!g || !ev.isPrimary) return;
    g.dy = Math.max(0, ev.clientY - g.y);
    g.el.style.transition = 'none';
    g.el.style.transform = 'translateY(' + g.dy + 'px)';
  });
  function end(ev) {
    if (!g || !ev.isPrimary) return;
    var was = g, fast = was.dy > 30 && was.dy / Math.max(1, ev.timeStamp - was.t) > 0.5;
    g = null;
    was.el.style.transition = was.el.style.transform = '';
    if (ev.type === 'pointerup' && (was.dy > 110 || fast)) closeSheets();
  }
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
})();
