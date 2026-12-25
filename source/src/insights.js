// ---------- insights ----------
function stat(label, value, unit, note) {
  return '<div class="stat"><div class="label">' + label + '</div><div class="value">' + value + (unit ? '<small>' + unit + '</small>' : '') + '</div>' + (note ? '<div class="note">' + note + '</div>' : '') + '</div>';
}
function hours(i) { return Math.max(0, D.end[i] - D.start[i]) / 36e5; }
function renderInsights() {
  var n = sel.length;
  $('insightsPage').querySelectorAll('.card').forEach(function (c) { if (c.id !== 'sumCard') c.hidden = !n; });
  $('sumCard').hidden = !n;
  $('insEmpty').hidden = !!n;
  if (!n) {
    $('insEmpty').innerHTML = emptyCard();
    insGroups(); insLayout();
    return;
  }
  needPlaces(); findHome();
  // The columns first, so each card is drawn at its own width; then again for the heights.
  insLayout();
  renderSummary(); renderFar(); renderSplit(); renderRhythm(); renderTime(); renderRoutes(); renderPlaces(); renderKinds(); renderSquares(); renderGear(); renderWorkouts(); renderHeart(); renderTraining(); renderRecords(); renderCountries();
  insGroups(); insLayout();
}
// ---------- the cards on a wide screen ----------
// With 720 px or more of room (and a screen of 960 px or more) the cards are laid out as masonry: as many
// columns as fit at INS_MIN px or more (two to six), each card 1, 2 or 3 of them wide (its data-span, or
// "all" for the whole row), placed in INS_CARDS order in the highest free spot. A CSS grid of INS_ROW px
// rows does it: each card spans as many rows as it is tall, with the gap below it, and dense packing
// fills the holes. The scores are four cards side by side, all as tall as the tallest, instead of the
// carousel, and the section headings go. With less room: one column, the sections and the carousel.
var INS = { n: 0, raf: 0 }, INS_ROW = 4, INS_MIN = 300;
var INS_CARDS = FAR_SOLOS_EL().concat(['cctlCard', 'sumCard', 'timeChart', 'splitBars', 'rhythm', 'records', 'placesCard', 'kindCard', 'sqCard', 'hrCard', 'gearCard', 'insEmpty'].map(function (id) { return $(id).closest('.card') || $(id); }));
function FAR_SOLOS_EL() { return Array.prototype.slice.call(document.querySelectorAll('.far-solo')); }
function insLayout() {
  var page = $('insightsPage'), cards = page.querySelector('.cards');
  if (page.hidden) return;
  var W = cards.clientWidth, gap = parseFloat(getComputedStyle(cards).columnGap) || 28;
  var n = innerWidth >= 960 && W >= 720 ? Math.max(2, Math.min(6, Math.floor((W + gap) / (INS_MIN + gap)))) : 1;
  var was = INS.n;
  INS.n = n;
  cards.classList.toggle('masonry', n > 1);
  if ((was > 1) !== (n > 1)) farMode(n > 1);
  else farShow();
  if (n === 1) {
    INS_CARDS.forEach(function (c) { c.style.gridColumn = c.style.gridRowEnd = c.style.order = c.style.minHeight = c.style.marginBottom = ''; });
    return;
  }
  cards.style.setProperty('--ins-n', n);
  var vis = INS_CARDS.filter(function (c) { return !c.hidden; });
  vis.forEach(function (c, k) {
    var sp = c.dataset.span || (c.id === 'insEmpty' ? 'all' : '1');
    c.style.gridColumn = 'span ' + (sp === 'all' ? n : Math.min(n, +sp || 1));
    c.style.order = k; c.style.minHeight = ''; c.style.marginBottom = gap + 'px';
  });
  var hs = vis.map(function (c) { return c.offsetHeight; }), top = 0;
  vis.forEach(function (c, k) { if (c.classList.contains('far-solo')) top = Math.max(top, hs[k]); });
  vis.forEach(function (c, k) {
    var solo = c.classList.contains('far-solo');
    c.style.gridRowEnd = 'span ' + Math.ceil(((solo ? top : hs[k]) + gap) / INS_ROW);
    if (solo) c.style.minHeight = top + 'px';
  });
}
function insLayoutSoon() { if (!INS.raf) INS.raf = requestAnimationFrame(function () { INS.raf = 0; insLayout(); }); }
// Again when a card's height changes (a switch, an (i), a font arriving) or the room for them does.
if (window.ResizeObserver) {
  var insRO = new ResizeObserver(insLayoutSoon);
  insRO.observe(document.querySelector('#insightsPage .cards'));
  INS_CARDS.forEach(function (c) { insRO.observe(c); });
}
// Sections: the cards in groups (Scores first, then Overview, Places, Countries, Fitness, CO₂), each
// under its own heading. A group with no card showing is hidden; on a wide screen, the last card of a
// group that would sit alone in its row takes the whole row.
function insGroups() {
  $('insightsPage').querySelectorAll('.ins-group').forEach(function (g) {
    var cards = [].slice.call(g.querySelectorAll(':scope > .card')).filter(function (c) { return !c.hidden; });
    g.hidden = !cards.length;
    var half = cards.filter(function (c) { return !c.classList.contains('wide'); });
    cards.forEach(function (c) { c.classList.remove('span'); });
    if (half.length % 2) half[half.length - 1].classList.add('span');
  });
}
function renderSummary() {
  var n = sel.length, kmT = 0, h = 0, kg = 0, days = {}, places = {}, cc = {}, j, i;
  for (j = 0; j < n; j++) {
    i = sel[j]; kmT += D.km[i]; h += hours(i); kg += tripKg(i); days[D.day[i]] = 1;
    if (D.pb[i] >= 0) places[D.pb[i]] = 1;
    if (D.ccList[D.cs[i]]) cc[D.ccList[D.cs[i]]] = 1;
    if (D.ccList[D.ce[i]]) cc[D.ccList[D.ce[i]]] = 1;
  }
  for (j = 0; j < selV.length; j++) places[D.pv[selV[j]]] = 1;
  var nd = Object.keys(days).length, d0 = D.day[sel[0]], d1 = D.day[sel[n - 1]], span = d1 - d0 + 1, d = distParts(kmT), avg = distParts(kmT / n);
  $('sumNote').textContent = d0 === d1 ? longDate(d0) : niceDate(d0) + ' – ' + niceDate(d1);
  $('sumStats').innerHTML =
    stat('Trips', fmt(n), '', fmt(n / nd, 1) + ' on days you travelled') +
    stat('Distance', d.v, d.u, avg.v + ' ' + avg.u + ' per trip on average') +
    stat('Time travelling', hoursLabel(h).replace(/ min$/, '<small>min</small>').replace(/ h( |$)/, '<small>h</small>$1'), '', hoursLabel(h / nd) + ' a day you travelled') +
    stat('Days travelled', fmt(nd), '', span > 1 ? 'Out of ' + fmt(span) + ' days (' + Math.round(nd / span * 100) + '%)' : '') +
    stat('Countries', fmt(Object.keys(cc).length), '', '') +
    stat('Places', fmt(Object.keys(places).length), '', selV.length ? fmt(selV.length) + ' stays' : 'Where trips ended') +
    stat('CO₂', co2(kg).v, co2(kg).u, co2s(kg / nd) + ' a day you travelled');
}

// ---------- how far is that? ----------
// The selection's distance as laps of the Earth (Magellan) and legs to the Moon and back (Armstrong).
// Mars counts at its closest, when launches to it are timed.
var EARTH_KM = 40075, MOON_KM = 384400, MARS_KM = 55e6;
// A long way played out: the drawings move through FAR_ROUNDS rounds at most (a round is unit km) and end
// where you really are, starting that many rounds short of it; the number still counts the whole way.
var FAR_ROUNDS = 3;
function farDrawKm(km, unit, g) { var cap = FAR_ROUNDS * unit; return km > cap ? km - cap * (1 - g) : km * g; }
function farPct(share) { return share > 0 && share < .01 ? '<1' : String(Math.floor(share * 100)); }
// One of the 24×24 icons, drawn at (x, y) as its centre and s wide, in an SVG.
function glyph(name, x, y, s, color, rot) {
  return '<path d="' + ICONS[name] + '" fill="' + color + '"' + (name === 'capsule' || name === 'moon' || name === 'rocket' || name === 'mars' ? ' fill-rule="evenodd"' : '') +
    ' transform="translate(' + x.toFixed(1) + ',' + y.toFixed(1) + ')' + (rot ? ' rotate(' + rot.toFixed(1) + ')' : '') + ' scale(' + s / 24 + ') translate(-12,-12)"/>';
}
// A marker riding a track: a disc in the track's colour with a paper icon, like the transport badges
// (a dark one on the yellow cycling fill). Printed clean: the ink grain stays off it (.rider-g).
function rider(x, y, fill, color, name, s, rot, nudge) {
  return '<g class="rider-g"><circle class="rider" cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + (s / 2).toFixed(1) + '" fill="' + fill + '"/>' +
    glyph(name, x, y + (nudge || 0) * .7, s * .66, 'var(--on-color)', rot) + '</g>';
}
function polyD(pts) { return pts.map(function (p, k) { return (k ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(''); }
// One of the planets drawn in Figma, centred on (x, y) and s across.
function planet(name, x, y, s) { return '<use href="#art-' + name + '" x="' + (x - s / 2).toFixed(1) + '" y="' + (y - s / 2).toFixed(1) + '" width="' + s + '" height="' + s + '"/>'; }
// How wide the scores' drawings are, in px, and how big the planets are at that width.
// id: the score's own box (#polo…), in the carousel or in its card.
function farWidth(id) { var w = $(id).clientWidth; return w > 100 ? w : 340; }
function farScale(w) { return Math.max(.72, Math.min(1, w / 700)); }
// Armstrong and Musk: a figure of eight W wide and 164 high, out of the left of the Earth and round the far
// planet (r is the radius of the turn round it). It is a semicircle at each end and two crossing curves
// between them, which stretch or squeeze to the width. The first half goes out over the top to the far side
// of the planet, the second half comes home underneath.
function makeEight(W, r) {
  var cy = 82, R = 72, lx = 89, rx = W - 17 - r, L = rx - lx, pts = [[lx - R, cy]], k, t;
  function arc(cx, rr, a0, a1) { for (k = 1; k <= 24; k++) { t = a0 + (a1 - a0) * k / 24; pts.push([cx + rr * Math.cos(t), cy + rr * Math.sin(t)]); } }
  function bez(a, b, c, d) { for (k = 1; k <= 60; k++) { t = k / 60; var u = 1 - t; pts.push([u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0], u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1]]); } }
  var P = Math.PI;
  arc(lx, R, P, P * 1.5);
  bez([lx, cy - R], [lx + L * .34, cy - R], [lx + L * .6, cy + r + 5], [rx, cy + r]);
  arc(rx, r, P / 2, 0);
  arc(rx, r, 0, -P / 2);
  bez([rx, cy - r], [lx + L * .6, cy - r - 5], [lx + L * .34, cy + R], [lx, cy + R]);
  arc(lx, R, P / 2, P);
  var len = [0];
  for (k = 1; k < pts.length; k++) len.push(len[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
  var d = 'M' + (lx - R) + ',' + cy + 'A' + R + ',' + R + ' 0 0 1 ' + lx + ',' + (cy - R) +
    'C' + (lx + L * .34).toFixed(1) + ',' + (cy - R) + ' ' + (lx + L * .6).toFixed(1) + ',' + (cy + r + 5) + ' ' + rx + ',' + (cy + r) +
    'A' + r + ',' + r + ' 0 0 0 ' + rx + ',' + (cy - r) +
    'C' + (lx + L * .6).toFixed(1) + ',' + (cy - r - 5) + ' ' + (lx + L * .34).toFixed(1) + ',' + (cy + R) + ' ' + lx + ',' + (cy + R) +
    'A' + R + ',' + R + ' 0 0 1 ' + (lx - R) + ',' + cy;
  return { pts: pts, len: len, d: d, rx: rx, cy: cy, W: W };
}
// The route up to fraction f: the points so far, where the rider is, and which way it points.
function loopAt(f, L) {
  var d = L.len[L.len.length - 1] * Math.max(0, Math.min(1, f)), k = 1;
  while (k < L.len.length - 1 && L.len[k] < d) k++;
  var a = L.pts[k - 1], b = L.pts[k], t = (d - L.len[k - 1]) / ((L.len[k] - L.len[k - 1]) || 1), p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  return { pts: L.pts.slice(0, k).concat([p]), x: p[0], y: p[1], ang: Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI };
}
// The eight as an SVG, drawn W px wide: the route, the part travelled (fraction f), the Earth, the far planet and the rider.
function eightArt(id, f, far, farSize, r, cls, rideName, label) {
  var w = farWidth(id), k = farScale(w), L = makeEight(w / k, r), at = loopAt(f, L);
  return '<svg class="far-art eight" viewBox="0 0 ' + L.W.toFixed(1) + ' 164" style="height:' + (164 * k).toFixed(1) + 'px" role="img" aria-label="' + label + '">' +
    '<path class="trk" d="' + L.d + '"/>' + planet('earth', 81, 82, 128) + planet(far, L.rx, L.cy, farSize) +
    (f > 0 ? '<path class="' + cls + '" d="' + polyD(at.pts) + '"/>' : '') +
    rider(at.x, at.y, 'var(--m-' + { space: 'bike', mars: 'air' }[cls] + ')', '', rideName, 24, at.ang) + '</svg>';
}
// Musk: a straight line from the Earth to Mars, to scale. While the rocket would be lost in the Earth's edge,
// a magnifier over the edge shows the start of the line zoomed in, by the biggest step of 1-2-5 that keeps the
// rocket inside the lens, and says by how much. From 20 px out the line shows as it is.
var MUSK_ZOOMS = [2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 1e4, 2e4, 5e4, 1e5];
function muskArt(share) {
  var w = farWidth('musk'), k = farScale(w), W = w / k, cy = 82, ex = 145, rx = W - 17 - 34, x1 = rx - 33.5, px = (x1 - ex) * Math.min(1, share), R = 48;
  var s = '<svg class="far-art eight" viewBox="0 0 ' + W.toFixed(1) + ' 164" style="height:' + (164 * k).toFixed(1) + 'px" role="img" aria-label="' + marsPct(Math.min(1, share)) + '% of the way to Mars">' +
    '<path class="trk" d="M' + ex + ',' + cy + 'H' + x1 + '"/>' + planet('mars', rx, cy, 68) + planet('earth', 81, cy, 128);
  if (px >= 20) return s + '<path class="mars" d="M' + ex + ',' + cy + 'H' + (ex + px).toFixed(1) + '"/>' + rider(ex + px, cy, 'var(--m-air)', '', 'rocket', 24, 0) + '</svg>';
  var z = 2, j, zx;
  for (j = 0; j < MUSK_ZOOMS.length; j++) if (px * MUSK_ZOOMS[j] <= 36) z = MUSK_ZOOMS[j];
  zx = ex + Math.max(0, px * z);
  // The lens sits a little right of the Earth's edge, so the Earth fills less of it than the line.
  // A glare on the glass: a bright arc along the upper left of the lens and a small glint beside it.
  var lx = ex + 14, g0 = 200 * Math.PI / 180, g1 = 252 * Math.PI / 180, gr = R - 11, hx = lx + 27, hy = cy + 36.1;
  return s + '<defs><clipPath id="muskLens"><circle cx="' + lx + '" cy="' + cy + '" r="' + R + '"/></clipPath></defs>' +
    '<rect class="lens-rim" x="' + hx + '" y="' + hy + '" width="8" height="29" transform="rotate(-45 ' + hx + ' ' + hy + ')"/>' +
    '<g clip-path="url(#muskLens)"><circle class="lens-bg" cx="' + lx + '" cy="' + cy + '" r="' + R + '"/>' + planet('earth', ex - 279, cy, 558) +
    '<path class="trk" d="M' + ex + ',' + cy + 'H' + (lx + R) + '"/>' + (share > 0 ? '<path class="mars" d="M' + ex + ',' + cy + 'H' + zx.toFixed(1) + '"/>' : '') +
    rider(zx, cy, 'var(--m-air)', '', 'rocket', 24, 0) + '<circle class="lens-in" cx="' + lx + '" cy="' + cy + '" r="' + (R - 2.5) + '"/>' +
    '<path class="lens-glare" d="M' + (lx + gr * Math.cos(g0)).toFixed(1) + ',' + (cy + gr * Math.sin(g0)).toFixed(1) + 'A' + gr + ',' + gr + ' 0 0 1 ' + (lx + gr * Math.cos(g1)).toFixed(1) + ',' + (cy + gr * Math.sin(g1)).toFixed(1) + '"/>' +
    '<circle class="lens-glint" cx="' + (lx + gr * Math.cos(266 * Math.PI / 180)).toFixed(1) + '" cy="' + (cy + gr * Math.sin(266 * Math.PI / 180)).toFixed(1) + '" r="2.6"/></g>' +
    '<circle class="lens-rim" cx="' + lx + '" cy="' + cy + '" r="' + R + '"/><text class="lens-zoom" x="' + (lx + R + 10) + '" y="' + (cy + R + 10) + '">×' + fmt(z) + '</text></svg>';
}
// Marco Polo: Venice to Kublai Khan's China and back over land, so only trips on the ground count (road,
// public transport, on foot and cycling). Odd legs head east along a winding Silk Road, even legs come home.
var POLO_KM = 12000, LAND = { road: 1, transit: 1, foot: 1, bike: 1 };
// The Silk Road as drawn in Figma, from Venice (0, 0) to Kublai Khan's court (910, 34.5), in px.
var POLO_ROAD = [[0, 0], [54.5, 34.5], [126.5, 14], [217.5, 42], [295, 0], [374.5, 34.5], [417.5, 83.5], [519, 113], [583.5, 59.5],
  [654, 59.5], [712.5, 83.5], [764.5, 26.5], [830, 26.5], [878, 34.5], [910, 34.5]];
function renderPolo(g) {
  var km = 0, j;
  for (j = 0; j < sel.length; j++) if (LAND[groupOf(MODES[D.mode[sel[j]]]).key]) km += D.km[sel[j]];
  var dl = farDrawKm(km, 2 * POLO_KM, g) / POLO_KM, dback = Math.floor(dl) % 2 === 1, dpart = dl - Math.floor(dl);
  km *= g;
  FAR.notes[0] = 'How far your trips over land here would take you along the Silk Road from Venice to China, about ' + dist(POLO_KM) + ', and back. Only road, public transport, walking and cycling count; flights and boats don’t.';
  var legs = km / POLO_KM, leg = Math.floor(legs), part = legs - leg, back = leg % 2 === 1, trips = Math.floor(leg / 2), left = dist(POLO_KM - part * POLO_KM), value, sub, note;
  if (legs < 1) { value = farPct(legs) + '%'; sub = 'of the way to China'; note = left + ' still to go to Kublai Khan’s court'; }
  else {
    var there = trips ? 'There and back ' + (trips === 1 ? 'once' : trips === 2 ? 'twice' : fmt(trips) + ' times') : '';
    value = fmt(legs / 2, legs < 20 ? 2 : 1); sub = '× Venice to China and back';
    note = back ? (trips ? there + ', then out again and on the way home: ' : 'Made it to China! On the way home to Venice, with ') + left + ' to go' : there + '. Heading east again, with ' + left + ' to China';
  }
  // The road from the Figma drawing: Italy on the left, China on the right, and the Silk Road between, drawn
  // from Venice to Kublai Khan's court with its middle stretched or squeezed to the card's width.
  // On a narrow card the maps shrink (around Venice and the court, so the road still starts and ends there).
  var w = farWidth('polo'), k = farScale(w), W = Math.max(420, w / k), ms = Math.max(.7, Math.min(1, W / 760)), x0 = 87, x1 = W - 50 * ms, sx = (x1 - x0) / 910, i;
  var pts = POLO_ROAD.map(function (p) { return [x0 + p[0] * sx, 37.5 + p[1]]; }), len = [0];
  for (i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  var road = { pts: pts, len: len }, f = dback ? 1 - dpart : dpart, at = loopAt(f, road), done = dback ? [[at.x, at.y]].concat(pts.slice(at.pts.length - 1)) : at.pts;
  var ride = rider(at.x, at.y, 'var(--m-transit)', '', 'camel', 24, 0);
  if (dback) ride = '<g transform="translate(' + (2 * at.x).toFixed(1) + ',0) scale(-1,1)">' + ride + '</g>';
  $('polo').innerHTML = '<svg class="far-art eight" viewBox="0 0 ' + W.toFixed(1) + ' 164" style="height:' + (164 * k).toFixed(1) + 'px" role="img" aria-label="' + farPct(dpart) + '% of the way ' + (dback ? 'home to Venice' : 'to China') + '">' +
    '<use href="#art-italy" x="' + (x0 * (1 - ms)).toFixed(1) + '" y="' + (37.5 * (1 - ms)).toFixed(1) + '" width="' + (138 * ms).toFixed(1) + '" height="' + (164 * ms).toFixed(1) + '"/>' +
    '<use href="#art-china" x="' + (x1 - 143 * ms).toFixed(1) + '" y="' + (72 * (1 - ms)).toFixed(1) + '" width="' + (193 * ms).toFixed(1) + '" height="' + (164 * ms).toFixed(1) + '"/>' +
    '<path class="trk" d="' + polyD(pts) + '"/>' + (dpart > 0 ? '<path class="polo" d="' + polyD(done) + '"/>' : '') + ride + '</svg>' +
    '<div class="far-stat">' + stat('', value, sub, note) + '</div>';
}
// Merckx: the Tour de France on a little map of France, about 3,400 km in 21 stages from Brittany, through the
// Pyrenees and the Alps, to Paris. Only cycling counts. Each Tour starts again from Brest.
var TOUR_KM = 3400;
// The Tour as drawn in Figma over the map of France (#art-france, 166 × 164 px): from the north, west to
// Brittany, down the Atlantic to the Pyrenees, across to the Alps, and up to Paris.
var TOUR = [[74.5, 0], [50.5, 21], [25, 27], [0, 35.5], [19.5, 50.5], [34, 72], [34, 94], [29.5, 119], [50.5, 128.5], [58, 111.5],
  [83, 103.5], [102.5, 119], [124, 111.5], [102.5, 67.5], [117.5, 47], [117.5, 27], [90.5, 17], [74.5, 35.5]].map(function (p) { return [p[0] + 24, p[1] + 22.5]; });
function renderMerckx(g) {
  var km = 0, j;
  for (j = 0; j < sel.length; j++) if (groupOf(MODES[D.mode[sel[j]]]).key === 'bike') km += D.km[sel[j]];
  var dt = farDrawKm(km, TOUR_KM, g) / TOUR_KM, dpart = dt - Math.floor(dt), dstage = Math.min(21, Math.floor(dpart * 21) + 1);
  km *= g;
  FAR.notes[1] = 'How many Tours de France your bike rides here add up to, at about ' + dist(TOUR_KM) + ' in 21 stages each. Only cycling counts.';
  var tours = km / TOUR_KM, done = Math.floor(tours), part = tours - done, stage = Math.min(21, Math.floor(part * 21) + 1), left = dist(TOUR_KM - part * TOUR_KM), value, sub, note;
  if (!km) { value = '0'; sub = 'stages ridden'; note = 'No bike rides in these trips yet'; }
  else if (tours < 1) { value = 'Stage ' + stage; sub = 'of 21'; note = left + ' still to ride to Paris'; }
  else {
    value = fmt(tours, tours < 10 ? 2 : 1); sub = '× the Tour de France';
    note = (done >= 5 ? 'As many as Merckx’s five wins' + (done > 5 ? ', and more' : '') + '. ' : (done === 1 ? 'One Tour' : fmt(done) + ' Tours') + ' done. ') + 'On stage ' + stage + ' of the next, ' + left + ' from Paris';
  }
  var road = (function (pts) { var len = [0]; for (var k = 1; k < pts.length; k++) len.push(len[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1])); return { pts: pts, len: len }; })(TOUR);
  var at = loopAt(dpart, road), ks = farScale(farWidth('merckx')), dots = '', s;
  // A dot where each stage ends; the ones ridden on this Tour are filled.
  for (s = 1; s < 21; s++) { var p = loopAt(s / 21, road); dots += '<circle class="stage' + (km && s / 21 <= dpart ? ' on' : '') + '" cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="3"/>'; }
  var paris = TOUR[TOUR.length - 1];
  $('merckx').innerHTML = '<svg class="far-art map" viewBox="0 0 166 164" style="width:' + (166 * ks).toFixed(1) + 'px" role="img" aria-label="' + (km ? 'On stage ' + dstage + ' of 21' : 'No stages ridden') + '">' +
    '<use href="#art-france" x="0" y="0" width="166" height="164"/><path class="trk" d="' + polyD(road.pts) + '"/>' +
    (km && dpart > 0 ? '<path class="tour" d="' + polyD(at.pts) + '"/>' : '') + dots +
    '<circle class="tour-end" cx="' + paris[0].toFixed(1) + '" cy="' + paris[1].toFixed(1) + '" r="6"><title>Paris</title></circle>' +
    rider(at.x, at.y, 'var(--m-bike)', '', 'CYCLING', 24, 0) + '</svg>' +
    '<div class="far-stat">' + stat('', value, sub, note) + '</div>';
}
// A share of the way to Mars, with enough decimals to show something for a few trips.
function marsPct(share) {
  var p = share * 100;
  if (p <= 0) return '0';
  if (p < .0001) return '<0.0001';
  return p >= 10 ? fmt(Math.floor(p)) : p >= 1 ? fmt(Math.floor(p * 10) / 10, 1) : fmt(p, Math.min(4, 1 - Math.floor(Math.log10(p))));
}
function yearsText(y) {
  if (y < 1) return fmt(Math.max(1, Math.round(y * 365.25))) + ' days';
  if (y < 1e6) return fmt(y, y < 10 ? 1 : 0) + ' years';
  return 'over a million years';
}
function renderMusk(g) {
  var kmT = FAR.km * g, share = kmT / MARS_KM, left = MARS_KM - kmT, note, value, sub;
  var d0 = D.day[sel[0]], d1 = D.day[sel[sel.length - 1]], perDay = kmT / Math.max(1, d1 - d0 + 1);
  FAR.notes[4] = 'How far your trips here would take you towards Mars when it’s closest, about ' + bigDist(MARS_KM) + ' away (it averages ' + bigDist(225e6) + ', and is ' + bigDist(401e6) + ' away on the far side of the Sun). The line is to scale: while your rocket is too close to the Earth to see, the magnifier zooms in on it. The pace is your distance per day over these dates.';
  if (share < 1) { value = marsPct(share) + '%'; sub = 'of the way to Mars'; note = dist(left) + ' still to go' + (perDay > 0 ? '. At this pace you’d land in ' + yearsText(left / perDay / 365.25) : ''); }
  else { value = fmt(share, share < 10 ? 2 : 1); sub = '× the way to Mars'; note = 'Made it to Mars, with ' + dist(kmT - MARS_KM) + ' to spare'; }
  $('musk').innerHTML = muskArt(share) +
    '<div class="far-stat">' + stat('', value, sub, note) + '</div>';
}
// Voyager 1: about 17 km/s, and one light-day (25,902 million km) from Earth in mid-November 2026.
var VOY_KMH = 61200, VOY_KM0 = 25.902e9, VOY_T0 = Date.UTC(2026, 10, 15), VOY_PER_DAY = VOY_KMH * 24;
function voyagerKm() { return VOY_KM0 + (Date.now() - VOY_T0) / 864e5 * VOY_PER_DAY; }
// Millions and billions in words, in the chosen unit.
function bigDist(km) {
  var v = distVal(km), u = ' ' + distUnit();
  return v >= 1e9 ? fmt(v / 1e9, 1) + ' billion' + u : v >= 1e6 ? fmt(v / 1e6, 1) + ' million' + u : dist(km);
}
function raceTime(h) { return h * 60 < 1 ? fmt(Math.max(1, Math.round(h * 3600))) + ' s' : hoursLabel(h); }
// Playing it runs the race: Voyager rides from the start to the flag (g of the way) and you keep your pace.
function renderVoyager(g) {
  var kmT = FAR.km, dV = voyagerKm(), raceH = kmT / VOY_KMH, d0 = D.day[sel[0]], d1 = D.day[sel[sel.length - 1]], span = d1 - d0 + 1;
  var youF = Math.min(1, raceH / (span * 24)), faster = VOY_KMH / Math.max(1e-9, kmT / (span * 24)), share = kmT / dV, ratio = VOY_PER_DAY / Math.max(1, kmT);
  FAR.notes[5] = 'It’s the farthest thing people have made: about ' + bigDist(dV) + ' away, a light-day, and moving at about ' + fmt(distVal(VOY_KMH)) + ' ' + distUnit() + '/h. ' +
    'The race is your distance here against Voyager over the same distance, with you going at your average pace for these dates. Zoom out for the whole way to Voyager.';
  var out = FAR.zoom;
  function art(W, cls) {
  var x0 = 96, x1 = W - 80, youX = x0 + (x1 - x0) * youF * g, vX = x0 + (x1 - x0) * g;
  var race = '<g class="v-race">' +
    '<line x1="' + x1 + '" y1="30" x2="' + x1 + '" y2="148" stroke="var(--fg)" stroke-width="2" stroke-dasharray="4 4"/>' + glyph('flag', x1 + 12, 26, 20, 'var(--fg)') +
    '<text class="vl" x="' + (x1 + 30) + '" y="168" text-anchor="end">' + dist(kmT) + ', your distance</text>' +
    '<text class="vl" x="16" y="66">Voyager</text><path class="trk" stroke-width="10" d="M' + x0 + ',62H' + x1 + '"/>' + (vX > x0 + 1 ? '<path class="gold" stroke-width="10" d="M' + x0 + ',62H' + vX.toFixed(1) + '"/>' : '') +
    rider(vX, 62, 'var(--m-foot)', 'var(--m-foot)', 'voyager', 24) +
    '<text class="vl" x="16" y="122">You</text><path class="trk" stroke-width="10" d="M' + x0 + ',118H' + x1 + '"/>' +
    (youX > x0 + 1 ? '<path class="you" stroke-width="10" stroke="var(--accent)" stroke-linecap="round" d="M' + x0 + ',118H' + youX.toFixed(1) + '"/>' : '') +
    rider(youX, 118, 'var(--accent)', 'var(--accent)', 'pin', 20) +
    (youF < .6 ? '<text class="vl" x="' + (youX + 20).toFixed(1) + '" y="102">' + dist(kmT * youF * g) + ' in, at your pace</text>' : '') +
    '<g transform="translate(' + W / 2 + ',22)"><rect x="-74" y="-12" width="148" height="24" rx="12" fill="var(--chip-on-bg)"/><text class="vb" y="4.5" text-anchor="middle" style="fill:var(--chip-on-fg)">Race time ' + raceTime(raceH * g) + '</text></g></g>';
  var c0 = 74, c1 = W - 54, X = function (km) { return c0 + (c1 - c0) * Math.min(1, km / dV); }, ja = X(.78e9), ne = X(4.5e9), hp = X(18e9);
  var chase = '<g class="v-chase"><path class="gold" stroke-width="10" d="M' + c0 + ',92H' + c1 + '"/>' + planet('earth', 40, 92, 48) +
    [.78e9, 1.43e9, 2.87e9, 4.5e9].map(function (k) { return '<circle cx="' + X(k).toFixed(1) + '" cy="92" r="3" fill="var(--bg)"/>'; }).join('') +
    '<path d="M' + ja.toFixed(1) + ',78V72H' + ne.toFixed(1) + 'V78" fill="none" stroke="var(--muted)"/><text class="vl" x="' + ((ja + ne) / 2).toFixed(1) + '" y="64" text-anchor="middle">Jupiter to Neptune</text>' +
    '<line x1="' + hp.toFixed(1) + '" y1="58" x2="' + hp.toFixed(1) + '" y2="' + (W < 500 ? 106 : 126) + '" stroke="var(--muted)" stroke-dasharray="3 4"/><text class="vl" x="' + hp.toFixed(1) + '" y="50" text-anchor="middle">Leaves the Sun’s bubble</text>' +
    rider(c1, 92, 'var(--m-foot)', 'var(--m-foot)', 'voyager', 24) + (W < 500 ? '<text class="vl" x="' + c1 + '" y="122" text-anchor="end">Voyager 1,<tspan x="' + c1 + '" dy="15">' + bigDist(dV) + '</tspan></text>'
      : '<text class="vl" x="' + c1 + '" y="136" text-anchor="end">Voyager 1, ' + bigDist(dV) + '</text>') +
    '<line x1="' + (c0 + 2) + '" y1="92" x2="156" y2="148" stroke="var(--accent)" stroke-width="1.2"/><circle cx="' + (c0 + 2) + '" cy="92" r="3" fill="var(--accent)"/>' +
    rider(172, 154, 'var(--accent)', 'var(--accent)', 'pin', 22) + '<text class="vb" x="198" y="159">You: ' + dist(kmT) + '</text></g>';
  return '<svg class="far-art mid ' + cls + (out ? ' out' : '') + '" viewBox="0 0 ' + W + ' 180" style="max-width:' + W + 'px" role="img" aria-label="' + (out ? marsPct(share) + '% of the way to Voyager 1' : 'Voyager covers your distance in ' + raceTime(raceH)) + '">' + race + chase + '</svg>';
  }
  // The narrow drawing is as wide as the card (up to 640), so it shows at its own size on a phone.
  var wn = Math.round(Math.max(320, Math.min(640, $('farView').clientWidth - 8)));
  $('voyager').innerHTML = art(wn, 'far-n') + art(840, 'far-w') +
    '<div class="far-stat v-stats"><div' + (out ? ' hidden' : '') + '>' + stat('', raceTime(raceH * g), 'for Voyager to go as far as you', 'You took ' + (span === 1 ? 'a day' : fmt(span) + ' days') + '. Voyager is ' + fmt(faster) + '× faster than your average pace') + '</div>' +
    '<div' + (out ? '' : ' hidden') + '>' + stat('', marsPct(share) + '%', 'of the way to Voyager 1', 'It’s a light-day away and gets ' + bigDist(VOY_PER_DAY) + ' further every day' + (ratio >= 1.5 ? ': ' + fmt(ratio) + '× your distance here' : '')) + '</div></div>' +
    '<div class="v-foot"><button type="button" class="v-zoom" id="vZoom" aria-pressed="' + out + '">' + icon(out ? 'zoomIn' : 'zoomOut') + '<span>' + (out ? 'Back to the race' : 'Zoom out') + '</span></button></div>';
}
function voyagerZoom(on) {
  FAR.zoom = on;
  var host = $('voyager'), b = $('vZoom'), st = host.querySelectorAll('.v-stats > div');
  host.querySelectorAll('svg.far-art').forEach(function (svg) { svg.classList.toggle('out', on); });
  b.setAttribute('aria-pressed', String(on));
  b.innerHTML = icon(on ? 'zoomIn' : 'zoomOut') + '<span>' + (on ? 'Back to the race' : 'Zoom out') + '</span>';
  st[0].hidden = on; st[1].hidden = !on;
}

// ---------- the scores carousel ----------
// The scores take turns every 5 seconds. Touching the card (swipe, dots, arrows, zoom, info) stops that,
// until the period or filters change. It also waits while the card is hovered or Insights isn't showing.
// Who each score is named after, and when they did it: the first line of each score's note.
var FAR_WHO = [
  'Marco Polo set out from Venice in 1271 and reached Kublai Khan’s court in China in 1275, over land along the Silk Road.',
  'Eddy Merckx won the Tour de France five times, four of them in a row from 1969 to 1972, and again in 1974.',
  'Ferdinand Magellan set out in 1519 on the first voyage around the world, finished in 1522.',
  'Neil Armstrong was the first person to walk on the Moon, on 20 July 1969.',
  'Elon Musk is planning to go to Mars… somewhere in the future.',
  'Voyager 1 was launched by NASA on 5 September 1977 and reached interstellar space in 2012.'
];
var FAR = { i: 0, auto: true, key: -1, timer: 0, zoom: false, notes: [], km: 0, g: 1, anim: 0 };
var farSlides = Array.prototype.slice.call(document.querySelectorAll('#farTrack .far-slide'));
// The scores shown, by slide: Marco Polo, Merckx, Magellan, Armstrong. Musk (4) and Voyager (5) are kept,
// drawn and ready, but left out; add them here to bring them back (and a card for each, data-far-solo).
var FAR_ON = [0, 1, 2, 3];
farSlides.forEach(function (s, k) { s.hidden = FAR_ON.indexOf(k) < 0; });
// On a wide screen (insLayout) each score is its own card, side by side, instead of taking turns.
var FAR_SOLOS = Array.prototype.slice.call(document.querySelectorAll('.far-solo'));
$('farDots').innerHTML = FAR_ON.map(function (k, p) { return '<button type="button" data-far="' + p + '" aria-label="' + farSlides[k].dataset.title + '"></button>'; }).join('');
function farPos() { return Math.max(0, FAR_ON.indexOf(FAR.i)); }
// The play button on a score card (or the carousel) plays its drawing again.
document.querySelector('#insightsPage .cards').addEventListener('click', function (ev) {
  var b = ev.target.closest('[data-far-replay]');
  if (!b) return;
  var solo = b.closest('.far-solo');
  if (solo) farPlay(FAR_ON[+solo.dataset.farSolo]); else { FAR.auto = false; clearTimeout(FAR.timer); farPlay(); }
});
function farWide() { return INS.n > 1; }
// The scores' slides go into their own cards, or back into the carousel.
function farMode(wide) {
  FAR_ON.forEach(function (k, p) {
    var sl = farSlides[k];
    if (wide) { FAR_SOLOS[p].appendChild(sl); sl.inert = false; sl.removeAttribute('aria-hidden'); sl.removeAttribute('aria-roledescription'); sl.removeAttribute('aria-label'); }
    else { $('farTrack').insertBefore(sl, farSlides[4]); sl.setAttribute('aria-roledescription', 'slide'); }
  });
  farShow();
  if (!wide) farGo(farPos(), false, true);
}
function farShow() {
  var has = !!(D && sel.length), wide = farWide();
  $('farCard').hidden = !has || wide;
  FAR_SOLOS.forEach(function (c) { c.hidden = !has || !wide; });
}
// Each score card's (i): who it's named after, and how it's worked out.
function farSoloNotes() {
  FAR_ON.forEach(function (k, p) { FAR_SOLOS[p].querySelector('.info-text').innerHTML = '<span class="far-who">' + FAR_WHO[k] + '</span>' + (FAR.notes[k] || ''); });
}
// k: the position among the scores shown.
function farGo(k, user, still) {
  if (farWide()) { farSoloNotes(); if (!still) farPlay(); return; }
  var n = FAR_ON.length, pos;
  if (FAR.anim && !still) { cancelAnimationFrame(FAR.anim); FAR.anim = 0; FAR_DRAW[FAR.i](1); }
  pos = ((k % n) + n) % n;
  FAR.i = FAR_ON[pos];
  $('farTrack').style.transform = 'translateX(' + (-100 * pos) + '%)';
  // The card is as tall as the score showing, so a short drawing doesn't leave a gap above the next card.
  var h = farSlides[FAR.i].offsetHeight;
  if (h) $('farView').style.height = h + 'px';
  farSlides.forEach(function (s, j) { var on = j === FAR.i, p = FAR_ON.indexOf(j); s.inert = !on; s.setAttribute('aria-hidden', on ? 'false' : 'true'); if (p >= 0) s.setAttribute('aria-label', (p + 1) + ' of ' + n); });
  $('farDots').querySelectorAll('button').forEach(function (b, j) { b.setAttribute('aria-current', j === pos ? 'true' : 'false'); });
  $('farTitle').textContent = farSlides[FAR.i].dataset.title;
  $('farTitle').setAttribute('aria-live', user ? 'polite' : 'off');
  $('farNote').innerHTML = '<span class="far-who">' + FAR_WHO[FAR.i] + '</span>' + (FAR.notes[FAR.i] || '');
  farSchedule();
  if (!still) farPlay();
}
function farStop() { FAR.auto = false; clearTimeout(FAR.timer); }
function farSchedule() {
  clearTimeout(FAR.timer);
  if (!FAR.auto || farWide()) return;
  FAR.timer = setTimeout(function () {
    var card = $('farCard'), waiting = tab !== 'insights' || document.hidden || !sel.length || card.hidden || card.matches(':hover');
    if (waiting) farSchedule(); else farGo(farPos() + 1);
  }, 5000);
}
// New dates or filters start the turns again.
function farRefresh() {
  if (applyCount !== FAR.key) { FAR.key = applyCount; FAR.auto = true; }
  farGo(farPos());
}
(function () {
  var card = $('farCard'), view = $('farView'), sx = null, sy = 0;
  card.addEventListener('pointerdown', farStop);
  card.addEventListener('keydown', function (ev) {
    farStop();
    if (ev.target.closest('input, textarea')) return;
    if (ev.key === 'ArrowRight') farGo(farPos() + 1, true);
    else if (ev.key === 'ArrowLeft') farGo(farPos() - 1, true);
  });
  card.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-far]');
    if (b) { var v = b.dataset.far; farGo(v === 'next' ? farPos() + 1 : v === 'prev' ? farPos() - 1 : +v, true); }
    else if (ev.target.closest('#vZoom')) voyagerZoom(!FAR.zoom);
  });
  view.addEventListener('pointerdown', function (ev) { sx = ev.clientX; sy = ev.clientY; });
  view.addEventListener('pointerup', function (ev) {
    if (sx == null) return;
    var dx = ev.clientX - sx, dy = ev.clientY - sy; sx = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) farGo(farPos() + (dx < 0 ? 1 : -1), true);
  });
  view.addEventListener('pointercancel', function () { sx = null; });
  // The drawings follow the card's width (the carousel's, or each score card's), so they are drawn again when it changes.
  var ws = [];
  if (window.ResizeObserver) {
    var wro = new ResizeObserver(function (es) {
      var ch = false;
      es.forEach(function (e) { var k = [view].concat(FAR_SOLOS).indexOf(e.target), w = e.target.clientWidth; if (w && Math.abs(w - (ws[k] || 0)) > 1) { ws[k] = w; ch = true; } });
      if (ch && D && sel.length) renderFar(true);
    });
    [view].concat(FAR_SOLOS).forEach(function (el) { wro.observe(el); });
  }
  // The card follows the height of the score showing when that changes by itself (the font arriving, the zoom).
  if (window.ResizeObserver) {
    var ro = new ResizeObserver(function () { var h = farSlides[FAR.i].offsetHeight; if (h) view.style.height = h + 'px'; });
    farSlides.forEach(function (s) { ro.observe(s); });
  }
})();
// Magellan: a ring round the Earth from the top, clockwise; the caravel is where this lap has got to.
function renderMagellan(g) {
  var kmT = FAR.km * g, laps = kmT / EARTH_KM, done = Math.floor(laps), dl = farDrawKm(FAR.km, EARTH_KM, g) / EARTH_KM, lap = dl - Math.floor(dl), r = 70.5, cx = 82, cy = 82, th = lap * 2 * Math.PI, ks = farScale(farWidth('magellan'));
  var sx = cx + r * Math.sin(th), sy = cy - r * Math.cos(th), arc = lap > .002 ? '<path class="sea" d="M' + cx + ',' + (cy - r) + ' A' + r + ',' + r + ' 0 ' + (lap > .5 ? 1 : 0) + ',1 ' + sx.toFixed(1) + ',' + sy.toFixed(1) + '"/>' : '';
  $('magellan').innerHTML = '<svg class="far-art ring" viewBox="0 0 164 164" style="width:' + (164 * ks).toFixed(1) + 'px" role="img" aria-label="' + farPct(laps - done) + '% of the way round on lap ' + fmt(done + 1) + '">' +
    planet('earth', cx, cy, 128) + '<circle class="trk" cx="' + cx + '" cy="' + cy + '" r="' + r + '"/>' + arc +
    rider(sx, sy, 'var(--m-road)', '', 'caravel', 24, 0, -1) + '</svg>' +
    '<div class="far-stat">' + (laps < 1
      ? stat('', farPct(laps) + '%', 'around the world', dist(EARTH_KM - kmT) + ' to go to make it all the way round')
      : stat('', fmt(laps, laps < 10 ? 2 : 1), '× around the world', (done === 1 ? 'Once round' : done === 2 ? 'Twice round' : fmt(done) + ' times round') + ', and ' + dist(EARTH_KM - (laps - done) * EARTH_KM) + ' from finishing lap ' + fmt(done + 1))) + '</div>';
}
// Armstrong: one leg is the Earth to the Moon. Odd legs head out along the top of the loop, even legs come home underneath.
function renderArmstrong(g) {
  var legs = FAR.km * g / MOON_KM, leg = Math.floor(legs), part = legs - leg, trips = Math.floor(leg / 2), back = leg % 2 === 1, left = dist(MOON_KM - part * MOON_KM);
  var dl = farDrawKm(FAR.km, 2 * MOON_KM, g) / MOON_KM, dleg = Math.floor(dl), dpart = dl - dleg, dback = dleg % 2 === 1;
  var f = (dback ? .5 : 0) + dpart / 2, sub, note, value;
  if (legs < 1) { value = farPct(legs) + '%'; sub = 'of the way to the Moon'; note = left + ' still to go'; }
  else {
    var there = trips ? 'There and back ' + (trips === 1 ? 'once' : trips === 2 ? 'twice' : fmt(trips) + ' times') : '';
    value = fmt(legs / 2, legs < 20 ? 2 : 1); sub = '× to the Moon and back';
    note = back ? (trips ? there + ', then out again and on the way home: ' : 'Made it to the Moon! On the way home, with ') + left + ' to go' : there + '. On the way out again, with ' + left + ' to the Moon';
  }
  $('armstrong').innerHTML = eightArt('armstrong', f, 'moon', 35, 32, 'space', 'capsule', dback ? farPct(dpart) + '% of the way home from the Moon' : farPct(dpart) + '% of the way to the Moon') +
    '<div class="far-stat">' + stat('', value, sub, note) + '</div>';
}
// Each score drawn with g of the distance (1 is all of it), in the carousel's order.
var FAR_DRAW = [renderPolo, renderMerckx, renderMagellan, renderArmstrong, renderMusk, renderVoyager];
// still: drawn again for a new width, so the score showing isn't played again.
function renderFar(still) {
  var kmT = 0, j;
  for (j = 0; j < sel.length; j++) kmT += D.km[sel[j]];
  FAR.km = kmT;
  FAR.notes[2] = 'How many times your trips here would take you around the world, ' + dist(EARTH_KM) + ' at the equator.';
  FAR.notes[3] = 'How far your trips here would take you towards the Moon, on average ' + dist(MOON_KM) + ' away, and back.';
  FAR_DRAW.forEach(function (draw) { draw(1); });
  if (still) { if (FAR.anim) (FAR.ks || [FAR.i]).forEach(function (k) { FAR_DRAW[k](FAR.g); }); farGo(farPos(), false, true); }
  else farRefresh();
}
// ---------- the scores playing ----------
// When a score comes into view (Insights opens, the carousel turns, or the dates or filters change), its distance
// counts up from nothing over 1.6 s, slowing as it ends: the line grows, the rider rides it and the number climbs.
// The card keeps the height of the finished score. Not with reduced motion.
var FAR_PLAY_MS = 1600;
// The note under the number doesn't count: it keeps its finished text, hidden so its space is there all along,
// and fades in once the score has played.
// On a wide screen every score card plays at once; only (one score, replayed with its play button).
function farPlay(only) {
  cancelAnimationFrame(FAR.anim); FAR.anim = 0;
  var wide = farWide(), ks = only != null ? [only] : wide ? FAR_ON.slice() : [FAR.i], t0 = 0, notes = {};
  if (!sel.length || tab !== 'insights' || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
  ks.forEach(function (k) {
    FAR_DRAW[k](1);
    notes[k] = Array.prototype.map.call(farSlides[k].querySelectorAll('.far-stat .note'), function (n) { return n.innerHTML; });
  });
  function frame(g) {
    ks.forEach(function (k) {
      FAR_DRAW[k](g);
      farSlides[k].querySelectorAll('.far-stat .note').forEach(function (n, j) { if (notes[k][j] != null) n.innerHTML = notes[k][j]; n.classList.add('hold'); });
    });
  }
  function step(now) {
    if (!t0) t0 = now;
    var t = Math.min(1, (now - t0) / FAR_PLAY_MS);
    FAR.g = 1 - Math.pow(1 - t, 3);
    if (wide !== farWide() || !wide && FAR.i !== ks[0]) { FAR.anim = 0; ks.forEach(function (k) { FAR_DRAW[k](1); }); return; }
    FAR.ks = ks;
    if (t < 1) { frame(FAR.g); FAR.anim = requestAnimationFrame(step); return; }
    FAR.anim = 0; frame(1);
    ks.forEach(function (k) {
      void farSlides[k].offsetWidth;
      farSlides[k].querySelectorAll('.far-stat .note.hold').forEach(function (n) { n.classList.remove('hold'); });
    });
  }
  FAR.g = 0; frame(0);
  FAR.anim = requestAnimationFrame(step);
}

var SPLIT = {
  km: { val: function (i) { return D.km[i]; }, fmt: dist },
  h: { val: hours, fmt: hoursLabel },
  n: { val: function () { return 1; }, fmt: function (v) { return tripsText(v); } },
  co2: { val: function (i) { return tripKg(i); }, fmt: function (v) { return co2s(v); } }
};
function renderSplit() {
  var M_ = SPLIT[PREFS.splitM] || SPLIT.km, by = {}, total = 0;
  setPressed('#splitSeg button', function (b) { return b.dataset.m === PREFS.splitM; });
  for (var j = 0; j < sel.length; j++) { var i = sel[j], m = modeOf(i), v = M_.val(i); by[m] = (by[m] || 0) + v; total += v; }
  var ms = Object.keys(by).sort(function (a, b) { return by[b] - by[a]; }), max = by[ms[0]] || 1;
  $('splitBars').innerHTML = ms.map(function (m) {
    var share = total ? by[m] / total * 100 : 0;
    return '<div class="bar-row">' + badge(m, true) + '<div><div class="name"><span>' + (LABEL[m] || m) + '</span><span>' + (share < 1 && share > 0 ? '<1' : Math.round(share)) + '%</span></div>' +
      '<div class="track"><i style="width:' + (by[m] / max * 100).toFixed(1) + '%;background:' + modeColor(m) + '"></i></div></div><div class="val">' + M_.fmt(by[m]) + '</div></div>';
  }).join('');
}
$('splitSeg').addEventListener('click', function (ev) { var b = ev.target.closest('button[data-m]'); if (b) { PREFS.splitM = b.dataset.m; savePrefs(); renderSplit(); } });

// Ten steps of the accent colour, from faint (1) to full (10); 0 is empty.
var HEAT_STEPS = 10, HEAT_LEVELS = Array.from({ length: HEAT_STEPS }, function (_, k) { return k + 1; });
// v2.0: the rhythm grids are a dot screen: the busier the hour, the bigger its dot, up to dots
// that run into their neighbours; the busiest hours get a pink dot printed over them.
function rhythmDot(level) {
  var sz = level ? 0.36 + 1.24 * (level - 1) / (HEAT_STEPS - 1) : 0.14;
  return '<i style="--s:' + sz.toFixed(2) + '"' + (level === HEAT_STEPS ? ' class="top"' : '') + '></i>';
}
function rhythmScale(a, b) {
  return '<div class="rhythm-scale">' + a + HEAT_LEVELS.map(function (l) { return '<span class="rd">' + rhythmDot(l) + '</span>'; }).join('') + b + '</div>';
}
function heatColor(level) { return level ? 'color-mix(in srgb, var(--accent) ' + Math.round(14 + 86 * (level - 1) / (HEAT_STEPS - 1)) + '%, var(--grid))' : 'var(--grid)'; }
// Levels by decile of the non-empty values, so a few very busy cells don't wash out the rest.
function heatLevels(vals) {
  vals = vals.filter(function (v) { return v; }).sort(function (a, b) { return a - b; });
  var cuts = HEAT_LEVELS.slice(0, -1).map(function (l) { return vals[Math.floor((vals.length - 1) * l / HEAT_STEPS)] || 0; });
  return function (v) { if (!v) return 0; var l = 1; cuts.forEach(function (x) { if (v > x) l++; }); return Math.min(HEAT_STEPS, l); };
}
function renderRhythm() {
  var c = [], j, k, max = 0;
  for (k = 0; k < 7; k++) c.push(new Array(24).fill(0));
  for (j = 0; j < sel.length; j++) { var i = sel[j]; c[D.dow[i]][D.hour[i]]++; }
  var level = heatLevels([].concat.apply([], c));
  var h = '<div></div>';
  for (k = 0; k < 24; k++) h += '<div class="h">' + (k % 6 === 0 ? fmtHour(k, true) : '') + '</div>';
  DOW_ORDER.forEach(function (d) {
    h += '<div class="d">' + DOW[d] + '</div>';
    for (k = 0; k < 24; k++) h += '<div class="c" data-d="' + d + '" data-h="' + k + '" data-n="' + c[d][k] + '">' + rhythmDot(level(c[d][k])) + '</div>';
  });
  $('rhythm').innerHTML = '<div class="rhythm" role="img" aria-label="Trips by day of the week and hour">' + h + '</div>' +
    rhythmScale('Fewer', 'More trips');
}
function rhythmTip(ev) {
  var c = ev.target.closest('.c[data-d]');
  if (!c) { hideTip(); return; }
  var d = +c.dataset.d, h = +c.dataset.h, n = +c.dataset.n;
  showTip(ev, '<b>' + DOW_LONG[d] + 's, ' + fmtHour(h) + '–' + fmtHour(h + 1) + '</b><div class="row"><span>Trips started</span><span class="num">' + fmt(n) + '</span></div>');
}
$('rhythm').addEventListener('mousemove', rhythmTip);
$('rhythm').addEventListener('mouseleave', hideTip);
$('rhythm').addEventListener('click', rhythmTip);

// ---------- over time ----------
var TIME = {
  km: { title: 'Distance over time', val: function (i) { return distVal(D.km[i]); }, tick: function (v) { return fmt(v) + ' ' + distUnit(); }, show: function (v) { return fmt(v, v < 10 && v > 0 ? 1 : 0) + ' ' + distUnit(); } },
  h: { title: 'Time travelling over time', val: hours, tick: function (v) { return fmt(v, v < 10 && v % 1 ? 1 : 0) + ' h'; }, show: hoursLabel },
  n: { title: 'Trips over time', val: function () { return 1; }, tick: function (v) { return fmt(v); }, show: function (v) { return fmt(v); } },
  co2: { title: 'CO₂ over time', val: tripKg, tick: function (v) { return v >= 1000 ? fmt(v / 1000, v % 1000 ? 1 : 0) + ' t' : fmt(v) + ' kg'; }, show: co2s }
};
function svgEl(tag, attrs) {
  var e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (var k in attrs) e.setAttribute(k, attrs[k]);
  return e;
}
function niceMax(v) {
  if (v <= 0) return 1;
  var p = Math.pow(10, Math.floor(Math.log10(v))), f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}
var timeData = null;
// Slot width in px for the units that scroll; years always fit the card.
var TIME_UNITS = { year: 0, month: 14, week: 14, day: 26 };
function weekStart(k) { return k * 7 - 3; }
function renderTime() {
  var mt = TIME[PREFS.timeM] || TIME.km;
  setPressed('#timeSeg button', function (b) { return b.dataset.m === PREFS.timeM; });
  $('timeTitle').textContent = mt.title;
  // Days are offered for ranges up to two months; a longer range shows weeks instead.
  var short = sel.length > 0 && D.day[sel[sel.length - 1]] - D.day[sel[0]] <= 62;
  var unit = PREFS.timeU in TIME_UNITS ? PREFS.timeU : 'year';
  if (unit === 'day' && !short) unit = 'week';
  $('timeUnitSeg').querySelector('[data-u="day"]').hidden = !short;
  setPressed('#timeUnitSeg button', function (b) { return b.dataset.u === unit; });
  // Weeks start on Monday; day 0 (1 Jan 1970) was a Thursday.
  function key(i) { return unit === 'day' ? D.day[i] : unit === 'week' ? Math.floor((D.day[i] + 3) / 7) : unit === 'month' ? D.year[i] * 12 + D.month[i] : D.year[i]; }
  var buckets = {}, present = {};
  for (var j = 0; j < sel.length; j++) {
    var i = sel[j], g = groupOf(modeOf(i)).key, k = key(i), b = buckets[k] || (buckets[k] = {});
    b[g] = (b[g] || 0) + mt.val(i); present[g] = 1;
  }
  var G = GROUPS.filter(function (g) { return present[g.key]; });
  var keys = Object.keys(buckets).map(Number).sort(function (a, b) { return a - b; });
  if (keys.length) { var all = []; for (var q = keys[0]; q <= keys[keys.length - 1]; q++) all.push(q); keys = all; }
  timeData = { keys: keys, buckets: buckets, G: G, unit: unit, mt: mt };
  $('timeLegend').innerHTML = G.length > 1 ? G.map(function (g) { return '<span><i style="background:' + g.color + '"></i>' + g.label + '</span>'; }).join('') : '';
  drawTime();
}
function bucketName(k, unit) {
  if (unit === 'day') return longDate(k);
  if (unit === 'week') return 'Week of ' + fmtRange(weekStart(k), weekStart(k) + 6);
  if (unit === 'month') return MONTHS_LONG[k % 12] + ' ' + Math.floor(k / 12);
  return String(k);
}
function drawTime() {
  var T = timeData, host = $('timeChart');
  if (!T) return;
  var keys = T.keys, G = T.G, mt = T.mt, unit = T.unit, old = host.querySelector('.time-scroll');
  // Keep the scroll position when only the measure or the size changes; otherwise show the latest.
  var keep = old && host.dataset.view === unit + ':' + keys[0] + ':' + keys.length ? old.scrollLeft : -1;
  host.textContent = '';
  var scroll = TIME_UNITS[unit] > 0;
  host.classList.toggle('scroll', scroll);
  host.dataset.view = unit + ':' + keys[0] + ':' + keys.length;
  var W = Math.max(260, host.clientWidth), H = 220, R = 4, Tp = 8, B = 24, max = 0;
  keys.forEach(function (k) { var b = T.buckets[k]; if (b) { var s = 0; G.forEach(function (g) { s += b[g.key] || 0; }); max = Math.max(max, s); } });
  var top = niceMax(max), nt = /^2(0*)$/.test(String(top)) ? 4 : 5, widest = 0, t;
  for (t = 0; t <= nt; t++) widest = Math.max(widest, mt.tick(top * t / nt).length);
  var Lm = Math.max(30, Math.ceil(widest * 6.6) + 10), ph = H - Tp - B;
  // Scrolling units get a fixed slot width (wider if they would not fill the card) and a separate y axis.
  var pw = scroll ? Math.max(W - Lm - R, keys.length * TIME_UNITS[unit]) : W - Lm - R, slot = pw / keys.length;
  var X0 = scroll ? 0 : Lm, SW = scroll ? pw + R : W;
  var bw = Math.max(1.5, Math.min(22, slot * 0.72));
  var label = mt.title + ' per ' + unit + ', stacked by transport group';
  var svg = svgEl('svg', { width: SW, height: H, viewBox: '0 0 ' + SW + ' ' + H, role: 'img', 'aria-label': label });
  var axis = scroll ? svgEl('svg', { width: Lm, height: H, viewBox: '0 0 ' + Lm + ' ' + H, 'aria-hidden': 'true' }) : svg;
  for (t = 0; t <= nt; t++) {
    var v = top * t / nt, y = Tp + ph - ph * t / nt;
    svg.appendChild(svgEl('line', { x1: X0, x2: SW - R, y1: y, y2: y, stroke: 'var(--grid)', 'stroke-width': 1 }));
    var tx = svgEl('text', { x: Lm - 6, y: y + 4, 'text-anchor': 'end' }); tx.textContent = mt.tick(v); axis.appendChild(tx);
  }
  // x labels: years each fit; months show the year in January; weeks are labelled at the first week of each month.
  var every = Math.max(1, Math.ceil(44 / slot));
  keys.forEach(function (k, idx) {
    var cx = X0 + slot * idx + slot / 2, b = T.buckets[k] || {}, text = null, ws, wd;
    if (unit === 'year') { if (idx % every === 0) text = k; }
    else if (unit === 'day') { if (idx % every === 0) { ws = dayToDate(k); text = ws.getUTCDate() <= every || idx === 0 ? fmtDM(ws.getUTCDate(), ws.getUTCMonth()) : String(ws.getUTCDate()); } }
    else if (unit === 'month') { if (k % 12 % (slot >= 30 ? 1 : slot * 3 >= 30 ? 3 : 6) === 0) text = k % 12 === 0 ? Math.floor(k / 12) : MONTHS[k % 12]; }
    else {
      ws = dayToDate(weekStart(k)); wd = dayToDate(weekStart(k) - 7);
      if (idx === 0 || ws.getUTCMonth() !== wd.getUTCMonth()) text = ws.getUTCMonth() === 0 || idx === 0 ? ws.getUTCFullYear() : MONTHS[ws.getUTCMonth()];
    }
    if (text !== null) {
      var lb = svgEl('text', { x: unit === 'week' ? X0 + slot * idx : cx, y: H - 6, 'text-anchor': unit === 'week' ? 'start' : 'middle' });
      lb.textContent = text;
      svg.appendChild(lb);
    }
    var y0 = Tp + ph, segs = G.filter(function (g) { return b[g.key] > 0; });
    segs.forEach(function (g, si) {
      var hgt = b[g.key] / top * ph, isTop = si === segs.length - 1, gap = si > 0 ? 2 : 0, hh = Math.max(0, hgt - gap);
      if (hh <= 0) { y0 -= hgt; return; }
      var x = cx - bw / 2, yy = y0 - hgt, r = isTop ? Math.min(4, hh, bw / 2) : 0;
      var dPath = 'M' + x + ',' + (yy + hh) + 'V' + (yy + r) + (r ? 'Q' + x + ',' + yy + ' ' + (x + r) + ',' + yy : '') +
        'H' + (x + bw - r) + (r ? 'Q' + (x + bw) + ',' + yy + ' ' + (x + bw) + ',' + (yy + r) : '') + 'V' + (yy + hh) + 'Z';
      svg.appendChild(svgEl('path', { d: dPath, fill: g.color }));
      y0 -= hgt;
    });
    var hit = svgEl('rect', { x: X0 + slot * idx, y: Tp, width: slot, height: ph, fill: 'transparent', 'data-k': k });
    svg.insertBefore(hit, svg.firstChild);
  });
  if (!scroll) { host.appendChild(svg); return; }
  var sc = document.createElement('div');
  sc.className = 'time-scroll';
  sc.appendChild(svg);
  sc.addEventListener('scroll', hideTip, { passive: true });
  host.appendChild(axis);
  host.appendChild(sc);
  sc.scrollLeft = keep >= 0 ? keep : sc.scrollWidth;
}
function timeTip(ev) {
  var r = ev.target.closest('rect[data-k]');
  $('timeChart').querySelectorAll('rect[data-k]').forEach(function (x) { x.setAttribute('fill', x === r ? 'var(--grid)' : 'transparent'); });
  if (!r) { hideTip(); return; }
  var T = timeData, k = +r.dataset.k, b = T.buckets[k] || {}, total = 0;
  var rows = T.G.map(function (g) { total += b[g.key] || 0; return '<div class="row"><span><i style="background:' + g.color + '"></i>' + g.label + '</span><span class="num">' + T.mt.show(b[g.key] || 0) + '</span></div>'; }).join('');
  showTip(ev, '<b>' + bucketName(k, T.unit) + '</b>' + (T.G.length > 1 ? rows : '') + '<div class="row u-mt-2"><span>Total</span><span class="num">' + T.mt.show(total) + '</span></div>');
}
$('timeChart').addEventListener('mousemove', timeTip);
$('timeChart').addEventListener('mouseleave', function () { hideTip(); $('timeChart').querySelectorAll('rect[data-k]').forEach(function (x) { x.setAttribute('fill', 'transparent'); }); });
$('timeChart').addEventListener('click', timeTip);
$('timeSeg').addEventListener('click', function (ev) { var b = ev.target.closest('button[data-m]'); if (b) { PREFS.timeM = b.dataset.m; savePrefs(); renderTime(); } });
$('timeUnitSeg').addEventListener('click', function (ev) { var b = ev.target.closest('button[data-u]'); if (b) { PREFS.timeU = b.dataset.u; savePrefs(); renderTime(); } });
$('insightsPage').addEventListener('scroll', hideTip, { passive: true });
var rsT = 0;
// Over time and the heart rate chart follow their card's width: a window resize, a panel opening, the columns changing.
if (window.ResizeObserver) (function () {
  var w = {}, t = 0;
  var ro = new ResizeObserver(function (es) {
    var ch = false;
    es.forEach(function (e) { var id = e.target.id, x = Math.round(e.contentRect.width); if (x && x !== w[id]) { ch = ch || w[id] !== undefined; w[id] = x; } });
    if (!ch) return;
    clearTimeout(t);
    t = setTimeout(function () { if (tab !== 'insights') return; if (timeData) drawTime(); if (hrData && !$('hrCard').hidden && !$('hrView').hidden) drawHrFit(); }, 60);
  });
  ro.observe($('timeChart')); ro.observe($('hrView'));
})();
window.addEventListener('resize', function () { clearTimeout(rsT); rsT = setTimeout(function () { if (tab === 'insights') { drawTime(); if (hrData && !$('hrCard').hidden && !$('hrView').hidden) drawHrFit(); } }, 120); });

// ---------- routes, places, records, countries ----------
// Top routes: trips between the same two places, either way. A place is where a trip starts or
// ends (the 300 m spots of tagPlaces). A place with a name of its own (home, an edits place, one
// Google named, an airport) counts as one place however many spots it covers; an unnamed one is
// itself, so "Home ↔ Amsterdam" is never every trip from home into town. Unnamed ends are told apart
// as in Top places (spotHint), and each end opens its place page.
var ROUTE_TOP = [];
function routeNamed(p) { var q = D.places[p]; return !!(p === D.home || q.ap || q.name || mrPlaceName(q)); }
function routeKeyOf(p) { return routeNamed(p) ? 'n:' + placeLabel(p) : 'p:' + p; }
function routeEnd(p) {
  var q = D.places[p], lbl = placeLabel(p), hint = routeNamed(p) ? '' : spotHint(q);
  if (/^Near /.test(hint)) hint = '';
  var v = routeStay(p), label = esc(lbl) + (hint ? ' <small class="route-hint">· ' + esc(hint) + '</small>' : '');
  return v >= 0 ? '<span class="route-end" data-spot="' + esc(spotKey(v)) + '" title="Open this place">' + label + '</span>' : '<span class="route-end">' + label + '</span>';
}
// A stay at place p, to open its page from (the first found), or -1.
function routeStay(p) {
  if (!D.routeStay || D.routeStay.n !== D.vs.length) {
    var m = {};
    for (var v = 0; v < D.vs.length; v++) if (D.pv[v] >= 0 && m[D.pv[v]] == null) m[D.pv[v]] = v;
    D.routeStay = { n: D.vs.length, m: m };
  }
  var x = D.routeStay.m[p];
  return x == null ? -1 : x;
}
function renderRoutes() {
  var by = {}, list = [];
  needPlaces(); findHome();
  for (var j = 0; j < sel.length; j++) {
    var i = sel[j], a = D.pa[i], b = D.pb[i];
    if (a < 0 || b < 0 || a === b) continue;
    var ka = routeKeyOf(a), kb = routeKeyOf(b);
    if (ka === kb) continue;
    // Either direction counts as the same route.
    if (ka > kb) { var t = a; a = b; b = t; t = ka; ka = kb; kb = t; }
    var key = ka + '|' + kb, r = by[key];
    if (!r) { r = by[key] = { a: a, b: b, n: 0, km: 0, modes: {}, last: i, trips: [] }; list.push(r); }
    var m = modeOf(i);
    r.n++; r.km += D.km[i]; r.modes[m] = (r.modes[m] || 0) + 1;
    r.last = i; r.trips.push(i);
  }
  list.sort(function (x, y) { return y.n - x.n || y.km - x.km; });
  if (!list.length) { $('topRoutes').innerHTML = '<p class="empty">No trips between two different places.</p>'; return; }
  ROUTE_TOP = list.slice(0, 8);
  $('topRoutes').innerHTML = ROUTE_TOP.map(function (r, k) {
    var ms = Object.keys(r.modes).sort(function (x, y) { return r.modes[y] - r.modes[x]; });
    // v2.0: each route is also drawn as a line on a transit map, as long as its share of trips
    return '<button type="button" class="hit-row" data-route="' + k + '" aria-label="Open this route, ' + fmt(r.n) + ' trips" style="--c:' + modeColor(ms[0]) + ';--w:' + Math.max(12, r.n / list[0].n * 100).toFixed(1) + '%">' + badge(ms[0], true) +
      '<span class="t"><b>' + routeEnd(r.a) + ' ↔ ' + routeEnd(r.b) + '</b><small>' + ms.slice(0, 3).map(function (m) { return LABEL[m] || m; }).join(', ') + ' · ' + dist(r.km / r.n) + ' each way</small></span>' +
      '<span class="r num">' + fmt(r.n) + '<small>trips</small></span></button>';
  }).join('');
}
// Where you spent time: each spot (as on the map's pins and place pages) by total time there. A spot
// you or Google named, or home, is its own row; one without a name says which town it is in and
// where in it, so two unnamed spots in one town never add up to the whole town.
// Without stays, where trips ended, by place (300 m).
function spotHint(s) {
  var c = nearestCity(s.lat, s.lng);
  if (!c) return '';
  if (c.d > 8 || c.lat == null) return 'Near ' + c.name;
  if (c.d < 0.4) return 'In the centre';
  var dy = s.lat - c.lat, dx = (s.lng - c.lng) * Math.cos(c.lat * Math.PI / 180), a = (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;
  return dist(c.d) + ' ' + ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(a / 45) % 8] + ' of the centre';
}
function renderPlaces() {
  var useStays = selV.length > 0, list, j, p;
  needPlaces(); findHome();
  // Time or Visits: rank the spots by total time there or by how many times you stayed.
  var byN = PREFS.placesM === 'n', routes = PREFS.placesV === 'routes';
  // One card for where you go: the places, or the routes between them (renderRoutes).
  setPressed('#placesView button', function (b) { return b.dataset.v === (routes ? 'routes' : 'places'); });
  $('topPlaces').hidden = routes; $('topRoutes').hidden = !routes;
  if (routes) {
    $('placesSeg').hidden = true;
    $('placesTitle').textContent = 'Top routes';
    $('placesNote').textContent = 'Trips between the same two places, either way. Tap one for its trips.';
    return;
  }
  $('placesSeg').hidden = !useStays;
  setPressed('#placesSeg button', function (b) { return b.dataset.m === (byN ? 'n' : 'h'); });
  $('placesTitle').textContent = useStays ? 'Where you spent time' : 'Where you went';
  $('placesNote').textContent = useStays ? 'The places you stayed, by ' + (byN ? 'number of visits (separate stays there)' : 'total time there') + ': each place on its own, as on the map’s pins. Ones without a name say where in the town they are; name them from their page. Tap one for its visits and a Google Maps link.' : 'Places your trips ended, by number of trips. Tap one to see it on the map.';
  if (useStays) {
    var vs = [];
    for (j = 0; j < selV.length; j++) if (D.pv[selV[j]] >= 0) vs.push(selV[j]);
    list = spotsOf(vs);
    if (byN) list.sort(function (a, b) { return b.n - a.n || b.h - a.h; });
    if (!list.length) { $('topPlaces').innerHTML = '<p class="empty">No places in this selection.</p>'; return; }
    $('topPlaces').innerHTML = list.slice(0, 10).map(function (s) {
      var cc = countryAt(s.lat, s.lng), r = mrRuleOf(s), nm = spotName(s), plain = nm.indexOf(SPOT_TOWN) === 0;
      var kind = r && MR_KIND[r.role], st = !r && spotStop(s);
      var sub = [plain ? spotHint(s) : '', kind && nm !== MR_KIND[r.role][0] ? MR_KIND[r.role][0] : st ? st.kind : '', byN ? hoursLabel(s.h).replace(/ \d+ min$/, '') : '', '\u0001' + ccName(cc), byN ? '' : fmt(s.n) + ' stay' + (s.n > 1 ? 's' : '')].filter(Boolean);
      return '<button type="button" class="hit-row" data-spot="' + esc(s.key) + '">' + lookBadge(spotLook(s), true) +
        '<span class="t"><b>' + esc(nm) + '</b><small>' + esc(sub.join(' · ')).replace('\u0001', flag(cc) ? flag(cc) + ' ' : '') + '</small></span>' +
        '<span class="r num">' + (byN ? fmt(s.n) + '<small>visit' + (s.n > 1 ? 's' : '') + '</small>' : hoursLabel(s.h).replace(/ \d+ min$/, '')) + '</span></button>';
    }).join('');
    return;
  }
  var by = {};
  for (j = 0; j < sel.length; j++) {
    p = D.pb[sel[j]];
    if (p >= 0) (by[p] || (by[p] = { p: p, n: 0 })).n++;
  }
  list = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return b.n - a.n; });
  if (!list.length) { $('topPlaces').innerHTML = '<p class="empty">No places in this selection.</p>'; return; }
  $('topPlaces').innerHTML = list.slice(0, 8).map(function (o) {
    var q = D.places[o.p], cc = countryAt(q.lat, q.lng), home = o.p === D.home;
    return '<button type="button" class="hit-row" data-place="' + o.p + '">' + lookBadge(mrLook(mrRuleOf(q), home), true) +
      '<span class="t"><b>' + esc(placeLabel(o.p)) + '</b><small>' + (flag(cc) ? flag(cc) + ' ' : '') + esc(ccName(cc)) + '</small></span>' +
      '<span class="r num">' + fmt(o.n) + '<small>trips</small></span></button>';
  }).join('');
}
$('placesView').addEventListener('click', function (ev) { var b = ev.target.closest('button[data-v]'); if (b) { PREFS.placesV = b.dataset.v; savePrefs(); renderPlaces(); } });
$('placesSeg').addEventListener('click', function (ev) { var b = ev.target.closest('button[data-m]'); if (b) { PREFS.placesM = b.dataset.m; savePrefs(); renderPlaces(); } });
// Time by kind of place: the kinds you gave places in your edits (home, work, restaurant…), by time
// stayed in the filters. Shown once at least MIN_KINDS places have a kind.
var MIN_KINDS = 5;
// Other places flips through places that aren't one of the kinds (nor the plain pin of a place
// without one), 2 s each: see .kind-flip.
var KIND_FLIP = ['castle', 'windmill', 'lighthouse', 'museum', 'mountains', 'city'];
function renderKinds() {
  var rules = mrActive('places').filter(function (r) { return r.role && Array.isArray(r.at); }), el = $('kindCard'), stops = stopSpots();
  el.hidden = rules.length + stops < MIN_KINDS;
  if (el.hidden) return;
  var by = {}, other = 0, all = 0, n = {}, pf = mrPlaceFinder();
  for (var j = 0; j < selV.length; j++) {
    var v = selV[j], h = (D.ve[v] - D.vs[v]) / 36e5, r = pf.stay(v), st = !r && D.pv[v] >= 0 && spotStopKey(spotKey(v));
    all += h;
    if (r && r.role) { by[r.role] = (by[r.role] || 0) + h; (n[r.role] || (n[r.role] = {}))[r.id] = 1; }
    // Stops from the station packs count as Transport stops, airports as Airports.
    else if (st) { by[st.role] = (by[st.role] || 0) + h; (n[st.role] || (n[st.role] = {}))[spotKey(v)] = 1; }
    else other += h;
  }
  var keys = Object.keys(by).sort(function (a, b) { return by[b] - by[a]; }), mx = Math.max.apply(null, keys.map(function (k) { return by[k]; }).concat([other, 1]));
  $('kindNote').textContent = 'Time you stayed at the places you gave a kind (' + fmt(rules.length) + ' places)' + (stops ? ' and at the ' + fmt(stops) + ' stations, stops and airports named automatically' : '') + ', in these filters. Give more places a kind from their page on the map.';
  $('kindRows').innerHTML = keys.length ? keys.map(function (k) {
    var kd = MR_KIND[k] || [mrKindName(k), 'pin'], np = Object.keys(n[k]).length;
    return '<div class="bar-row kind-row"><span class="kind-l">' + badgeHtml('var(--rule)', kd[1], true) + '<span><b>' + esc(kd[0]) + '</b><small class="fine">' + fmt(np) + ' place' + (np === 1 ? '' : 's') + ' · ' + Math.round(by[k] / all * 100) + '%</small></span></span>' +
      '<div><div class="track"><i style="width:' + (by[k] / mx * 100).toFixed(1) + '%;background:var(--rule)"></i></div></div><div class="val">' + hoursLabel(by[k]).replace(/ \d+ min$/, '') + '</div></div>';
  }).join('') +
    // Other places: the time at places without a kind, its badge flipping through kinds of place.
    '<div class="bar-row kind-row"><span class="kind-l">' + badgeHtml('var(--m-other)', null, true, KIND_FLIP.map(icon).join('')).replace('class="mode-badge sm', 'class="mode-badge sm kind-flip') + '<span><b>Other places</b><small class="fine">No kind set · ' + Math.round(other / Math.max(all, 1e-9) * 100) + '%</small></span></span>' +
      '<div><div class="track"><i style="width:' + (other / mx * 100).toFixed(1) + '%;background:var(--m-other)"></i></div></div><div class="val">' + hoursLabel(other).replace(/ \d+ min$/, '') + '</div></div>'
    : '<p class="empty">No stays at those places in these filters.</p>';
}
// Explorer squares in the trips shown: how many, the biggest cluster and square, and new ones per year.
function renderSquares() {
  var E = explorer(), years = {};
  $('sqCard').hidden = !E.sq.size;
  if (!E.sq.size) return;
  E.sq.forEach(function (o) { var y = D.year[o.i]; years[y] = (years[y] || 0) + 1; });
  $('sqStats').innerHTML = stat('Squares', fmt(E.sq.size), '', 'about ' + dist(1.5) + ' across') +
    stat('Biggest cluster', fmt(E.cluster.size), '', 'squares with all four neighbours visited') +
    stat('Max square', E.max + '×' + E.max, '', fmt(E.max * E.max) + ' squares, all visited');
  var ys = Object.keys(years).map(Number).sort(), mx = Math.max.apply(null, ys.map(function (y) { return years[y]; }));
  $('sqYears').innerHTML = ys.length > 1 ? '<p class="fine">New squares each year</p>' + ys.map(function (y) {
    return '<div class="bar-row"><span class="num u-t-label">' + y + '</span><div><div class="track"><i style="width:' + (years[y] / mx * 100).toFixed(1) + '%;background:var(--accent)"></i></div></div><div class="val">+' + fmt(years[y]) + '</div></div>';
  }).join('') : '';
}
// Each bike, pair of shoes and other gear (car, boat, skis…) in the trips shown: distance, activities and when it was used.
function renderGear() {
  var by = {}, j, i;
  for (j = 0; j < sel.length; j++) {
    i = sel[j];
    var g = D.gear[i];
    if (!g) continue;
    var x = by[g] || (by[g] = { g: g, km: 0, n: 0, guess: 0, d0: D.day[i], d1: D.day[i] });
    x.km += D.km[i]; x.n++; x.d1 = D.day[i];
    if (D.mrGear && D.mrGear[i] && D.mrGear[i].def) x.guess++;
  }
  var list = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return b.km - a.km; });
  $('gearCard').hidden = !list.length;
  if (!list.length) return;
  var max = list[0].km;
  $('gearList').innerHTML = list.map(function (x) {
    var G = M.gear[x.g], d = distParts(x.km);
    return '<button type="button" class="hit-row gear-row" data-gear="' + x.g + '">' + badgeHtml(modeColor(G.mode), gearIcon(x.g), true) +
      '<span class="t"><b>' + esc(G.name) + '</b><small>' + gearKind(x.g) + ' · ' + fmt(x.n) + (BIKE_KIND[G.kind] || G.kind === 'shoe' ? ' activit' + (x.n === 1 ? 'y' : 'ies') : ' trip' + (x.n === 1 ? '' : 's')) + (x.guess ? ' (' + fmt(x.guess) + ' guessed)' : '') + ' · ' + (x.d0 === x.d1 ? niceDate(x.d0) : niceDate(x.d0) + ' – ' + niceDate(x.d1)) + '</small>' +
      '<i class="gear-bar"><i style="width:' + (x.km / max * 100).toFixed(1) + '%;background:' + modeColor(G.mode) + '"></i></i></span>' +
      '<span class="r num">' + d.v + '<small>' + d.u + '</small></span></button>';
  }).join('');
}
// ---------- workouts (Strava activities with no GPS) ----------
// A swim in a pool, basketball, weights: Strava has no track for them, so each is placed on the stay
// you were at while it lasted (the one overlapping it most), else the closest stay within 2 hours.
var WK = { raw: null, d: null, list: [], byV: {} };
var WK_GAP = 2 * 36e5;
function placeWorkouts() {
  var raw = RAW && RAW.workouts;
  if (!raw || !raw.length || !D) return [];
  if (WK.raw === raw && WK.d === D) return WK.list;
  var ord = D.vorder, nv = ord ? ord.length : 0, here = -new Date().getTimezoneOffset(), out = [], byV = {};
  raw.forEach(function (w) {
    var t0 = w.t, t1 = w.t + w.dur * 1000, lo = 0, hi = nv, k, v, best = -1, bo = 0, bg = Infinity;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (D.vs[ord[mid]] <= t1 + WK_GAP) lo = mid + 1; else hi = mid; }
    for (k = lo - 1; k >= 0 && k > lo - 12; k--) {
      v = ord[k];
      if (D.ve[v] < t0 - WK_GAP) break;
      var o = Math.min(D.ve[v], t1) - Math.max(D.vs[v], t0);
      if (o > 0) { if (o > bo) { bo = o; best = v; } }
      else if (!bo) { var g = Math.max(D.vs[v] - t1, t0 - D.ve[v]); if (g < bg) { bg = g; best = v; } }
    }
    var off = best >= 0 ? D.voff[best] : here, day = Math.floor((t0 + off * 60000) / 864e5), st = stravaSport(w.type), x = dayToDate(day);
    var e = { w: w, v: best, day: day, off: off, label: st.sport ? SPORTS[st.sport][1] : w.type, year: x.getUTCFullYear(), month: x.getUTCMonth(), dow: x.getUTCDay() };
    out.push(e);
    if (best >= 0) (byV[best] || (byV[best] = [])).push(e);
  });
  WK = { raw: raw, d: D, list: out, byV: byV };
  return out;
}
// The workouts that pass the filters (years, months, days, date range, countries of their stay).
function workoutsSel() {
  if (F.src === 'timeline' || tripsOnly()) return [];
  var allCC = F.countries.size === M.countries.length;
  return placeWorkouts().filter(function (e) {
    return F.years.has(e.year) && F.months.has(e.month) && F.dows.has(e.dow) && dayOk(e.day) && (allCC || e.v >= 0 && F.countries.has(D.vcc[e.v]));
  });
}
// Training: heart rate and workouts without GPS share a card, with a switch when there are both.
var TR = { wk: 0 };
function renderTraining() {
  var hr = !!(hrData && hrData.n), wk = TR.wk > 0, card = $('hrCard');
  card.hidden = !hr && !wk;
  if (card.hidden) return;
  var v = hr && wk ? (PREFS.trV === 'wk' ? 'wk' : 'hr') : hr ? 'hr' : 'wk';
  $('trSeg').hidden = !(hr && wk);
  setPressed('#trSeg button', function (b) { return b.dataset.v === v; });
  $('trTitle').textContent = hr && wk ? 'Training' : hr ? 'Heart rate' : 'Workouts without GPS';
  $('hrView').hidden = v !== 'hr'; $('wkList').hidden = v !== 'wk';
  $('hrNote').hidden = v !== 'hr'; $('wkNote').hidden = v !== 'wk';
  $('hrSportSeg').hidden = v !== 'hr' || hrData.groups.length < 2;
  card.dataset.span = v === 'hr' ? '2' : '1';
  if (v === 'hr') drawHrFit();
}
$('trSeg').addEventListener('click', function (ev) { var b = ev.target.closest('button[data-v]'); if (b) { PREFS.trV = b.dataset.v; savePrefs(); renderTraining(); insLayoutSoon(); } });
function renderWorkouts() {
  var list = workoutsSel(), by = {}, order = [];
  TR.wk = list.length;
  if (!list.length) return;
  list.forEach(function (e) {
    var x = by[e.label] || (by[e.label] = { label: e.label, n: 0, s: 0, at: {}, none: 0 });
    x.n++; x.s += e.w.dur;
    if (e.v >= 0) { var k = spotKey(e.v), a = x.at[k] || (x.at[k] = { n: 0, v: e.v }); a.n++; } else x.none++;
  });
  order = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return b.n - a.n; });
  $('wkList').innerHTML = order.map(function (x) {
    var top = Object.keys(x.at).map(function (k) { return x.at[k]; }).sort(function (a, b) { return b.n - a.n; })[0];
    var where = top ? 'most at ' + esc(spotName(spotsOf([top.v])[0])) + (top.n < x.n ? ' (' + fmt(top.n) + ')' : '') : 'no stay to place ' + (x.n === 1 ? 'it' : 'them') + ' on';
    return '<div class="hit-row"><span class="t"><b>' + esc(x.label) + '</b><small>' + hoursLabel(x.s / 3600) + ' · ' + where + '</small></span><span class="r num">' + fmt(x.n) + '<small>×</small></span></div>';
  }).join('');
}
// ---------- heart rate ----------
// Fitness from heart rate: for each sport, the speed you usually go at (the median while moving,
// rounded), and each month the median heart rate of the moments within 8% of that speed, after an
// activity's first 5 minutes. The same speed at a lower heart rate means fitter.
var HR_SKIP = 300, HR_NEAR = 0.08, HR_MIN_N = 24, hrData = null;
function hrSportOf(i) {
  var k = D.sport ? D.sport[i] : 0, m = modeOf(i);
  // A motor does part of the work on an e-bike, so its heart rate says little about fitness.
  if (k) return /^e(bike|mtb)$/.test(SPORTS[k][0]) ? null : { key: SPORTS[k][0], label: SPORTS[k][1] };
  return m === 'CYCLING' || m === 'RUNNING' || m === 'WALKING' ? { key: m, label: LABEL[m] } : null;
}
function median(a) { a = a.slice().sort(function (x, y) { return x - y; }); return a.length ? a[a.length >> 1] : 0; }
function hrFitness() {
  var groups = {}, j, i, zt = [0, 0, 0, 0, 0], nHr = 0;
  for (j = 0; j < sel.length; j++) {
    i = sel[j];
    var h = tripHr(i);
    if (!h) continue;
    nHr++;
    hrZoneTimes(h).forEach(function (t, z) { zt[z] += t; });
    var sp = hrSportOf(i), s = sp && tripSpeeds(i);
    if (!s || s.length < 4) continue;
    var g = groups[sp.key] || (groups[sp.key] = { key: sp.key, label: sp.label, v: [], b: [], m: [], i: [] });
    var T = s.map(function (q) { return q[0]; }), V = s.map(function (q) { return q[1]; }), mk = D.year[i] * 12 + D.month[i];
    for (var k = 0; k < h.t.length; k++) {
      if (h.t[k] < HR_SKIP) continue;
      var v = seriesAt(T, V, h.t[k]);
      if (v > 2) { g.v.push(v); g.b.push(h.v[k]); g.m.push(mk); g.i.push(i); }
    }
  }
  var list = Object.keys(groups).map(function (k) { return groups[k]; }).filter(function (g) { return g.v.length >= HR_MIN_N; });
  list.forEach(function (g) {
    // The usual speed, rounded in the units shown: to whole km/h (mph) from 15 up, to halves below.
    var med = distVal(median(g.v)), r = med >= 15 ? Math.round(med) : Math.round(med * 2) / 2;
    g.refShow = r; g.ref = r / distVal(1);
    var by = {};
    for (var k = 0; k < g.v.length; k++) {
      if (Math.abs(g.v[k] - g.ref) > g.ref * HR_NEAR) continue;
      var o = by[g.m[k]] || (by[g.m[k]] = { b: [], acts: {} });
      o.b.push(g.b[k]); o.acts[g.i[k]] = 1;
    }
    g.months = Object.keys(by).map(Number).sort(function (a, b) { return a - b; }).filter(function (m) { return by[m].b.length >= HR_MIN_N; })
      .map(function (m) { return { m: m, bpm: median(by[m].b), n: Object.keys(by[m].acts).length }; });
    g.size = g.v.length;
  });
  list = list.filter(function (g) { return g.months.length; }).sort(function (a, b) { return b.size - a.size; });
  return { groups: list, zt: zt, n: nHr };
}
function renderHeart() {
  hrData = hrFitness();
  if (!hrData.n) return;
  var G = hrData.groups;
  if (!G.some(function (g) { return g.key === PREFS.hrSport; }) && G.length) PREFS.hrSport = G[0].key;
  $('hrSportSeg').innerHTML = G.length > 1 ? G.map(function (g) { return '<button type="button" data-k="' + g.key + '" aria-pressed="' + (g.key === PREFS.hrSport) + '">' + esc(g.label) + '</button>'; }).join('') : '';
  $('hrSportSeg').hidden = G.length < 2;
  drawHrFit();
  // Time in each zone over every activity with heart rate.
  var zt = hrData.zt, tot = zt.reduce(function (a, b) { return a + b; }, 0) || 1;
  $('hrZoneTotals').innerHTML = '<div class="hz-bar" role="img" aria-label="Time in each heart rate zone">' + zt.map(function (t, z) { return t ? '<i style="width:' + (t / tot * 100).toFixed(2) + '%;background:' + HR_COLORS[z] + '"></i>' : ''; }).join('') + '</div>' +
    '<div class="hz-rows u-mt-5">' + HR_ZONES.map(function (Z, z) {
      return '<div class="hz-row' + (zt[z] ? '' : ' none') + '"><i style="background:' + HR_COLORS[z] + '"></i><span class="hz-n">' + Z.n + ' ' + Z.name + '</span><span class="fine">' + hrZoneRange(z) + ' bpm</span>' +
        '<span class="num">' + (zt[z] ? hoursLabel(zt[z] / 3600).replace(/ \d+ min$/, '') : '–') + '</span><span class="num hz-p">' + Math.round(zt[z] / tot * 100) + '%</span></div>';
    }).join('') + '</div>' +
    '<p class="fine u-mt-5">' + fmt(hrData.n) + ' activit' + (hrData.n === 1 ? 'y' : 'ies') + ' with heart rate, ' + hoursLabel(tot / 3600).replace(/ \d+ min$/, '') + ' in all. Maximum heart rate ' + hrMax() + ' bpm' + (PREFS.maxHr >= 100 ? ', as set in Menu › Preferences.' : ', the highest they reached; set your own in Menu › Preferences.') + '</p>';
}
function drawHrFit() {
  var host = $('hrFitChart'), G = hrData && hrData.groups, g = G && G.filter(function (x) { return x.key === PREFS.hrSport; })[0];
  host.textContent = '';
  if (!g) {
    $('hrFitTitle').textContent = 'Fitness';
    host.innerHTML = '<p class="hr-empty">No rides, runs or walks with both heart rate and GPS speed here.</p>';
    $('hrFitNote').textContent = '';
    return;
  }
  var unit = PREFS.unit === 'mi' ? 'mph' : 'km/h', M = g.months;
  $('hrFitTitle').textContent = 'Fitness: heart rate at ' + fmt(g.refShow, g.refShow % 1 ? 1 : 0) + ' ' + unit + ' (' + g.label.toLowerCase() + ')';
  var W = Math.max(240, host.clientWidth), H = 196, L0 = 34, R0 = 8, T0 = 8, B0 = 30, w = W - L0 - R0, h = H - T0 - B0;
  var m0 = M[0].m, m1 = Math.max(M[M.length - 1].m, m0 + 1), lo = Infinity, hi = -Infinity;
  M.forEach(function (o) { lo = Math.min(lo, o.bpm); hi = Math.max(hi, o.bpm); });
  var st = Math.max(5, Math.round(niceStep(Math.max(10, hi - lo), 4))); lo = Math.floor((lo - 2) / st) * st; hi = Math.max(lo + st, Math.ceil((hi + 2) / st) * st);
  var x = function (m) { return L0 + w * (m - m0) / (m1 - m0); }, y = function (b) { return T0 + h * (1 - (b - lo) / (hi - lo)); };
  var svg = svgEl('svg', { width: W, height: H, viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': $('hrFitTitle').textContent + ', by month' });
  for (var v = lo; v <= hi + 1e-9; v += st) {
    svg.appendChild(svgEl('line', { x1: L0, x2: W - R0, y1: y(v), y2: y(v), stroke: 'var(--grid)', 'stroke-width': 1 }));
    var tx = svgEl('text', { x: L0 - 6, y: y(v) + 4, 'text-anchor': 'end' }); tx.textContent = fmt(v); svg.appendChild(tx);
  }
  // Month labels, as many as fit; January shows its year.
  var every = Math.max(1, Math.ceil(44 / (w / Math.max(1, m1 - m0))));
  for (var m = m0; m <= m1; m++) {
    // A month too close to a January makes room for its year.
    var jan = Math.round(m / 12) * 12;
    if (m % 12 && ((m - m0) % every || (Math.abs(m - jan) < every && jan >= m0 && jan <= m1))) continue;
    var t = svgEl('text', { x: x(m), y: H - 6, 'text-anchor': 'middle' }); t.textContent = m % 12 ? MONTHS[m % 12] : String(Math.floor(m / 12)); svg.appendChild(t);
  }
  // The trend: a straight line fitted through the months, weighted by activities.
  var sw = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
  M.forEach(function (o) { var wt = Math.sqrt(o.n); sw += wt; sx += wt * o.m; sy += wt * o.bpm; sxx += wt * o.m * o.m; sxy += wt * o.m * o.bpm; });
  var den = sw * sxx - sx * sx, slope = M.length > 1 && den ? (sw * sxy - sx * sy) / den : 0, icpt = (sy - slope * sx) / sw;
  if (M.length > 1) svg.appendChild(svgEl('line', { x1: x(M[0].m), x2: x(M[M.length - 1].m), y1: y(icpt + slope * M[0].m), y2: y(icpt + slope * M[M.length - 1].m), stroke: 'var(--muted)', 'stroke-width': 1.5, 'stroke-dasharray': '4 4' }));
  // Months next to each other are joined; a month without enough riding leaves a gap.
  var path = '';
  M.forEach(function (o, k) { path += (k && M[k - 1].m === o.m - 1 ? 'L' : 'M') + x(o.m).toFixed(1) + ' ' + y(o.bpm).toFixed(1); });
  svg.appendChild(svgEl('path', { d: path, fill: 'none', stroke: HR_COLORS[4], 'stroke-width': 2, 'stroke-linejoin': 'round' }));
  M.forEach(function (o) {
    var c = svgEl('circle', { cx: x(o.m), cy: y(o.bpm), r: 4, fill: 'var(--panel)', stroke: HR_COLORS[4], 'stroke-width': 2, class: 'hf-dot' });
    var ti = svgEl('title', {}); ti.textContent = MONTHS_LONG[o.m % 12] + ' ' + Math.floor(o.m / 12) + ': ' + o.bpm + ' bpm at about ' + fmt(g.refShow, g.refShow % 1 ? 1 : 0) + ' ' + unit + ', from ' + o.n + ' activit' + (o.n === 1 ? 'y' : 'ies');
    c.appendChild(ti); svg.appendChild(c);
  });
  host.appendChild(svg);
  var first = M[0], last = M[M.length - 1], ch = Math.round(slope * (last.m - first.m));
  $('hrFitNote').textContent = M.length < 2 ? 'Only one month here with enough ' + g.label.toLowerCase() + ' at this speed. Pick a longer period to see the trend.' :
    Math.abs(ch) < 2 ? 'About the same since ' + MONTHS_LONG[first.m % 12] + ' ' + Math.floor(first.m / 12) + '.' :
    (ch < 0 ? 'Down ' + -ch + ' bpm' : 'Up ' + ch + ' bpm') + ' at the same speed since ' + MONTHS_LONG[first.m % 12] + ' ' + Math.floor(first.m / 12) + (ch < 0 ? ': fitter.' : '. Lower means fitter; heat and tiredness push it up too.');
}
$('hrSportSeg').addEventListener('click', function (ev) {
  var b = ev.target.closest('button[data-k]');
  if (!b) return;
  PREFS.hrSport = b.dataset.k; savePrefs();
  setPressed('#hrSportSeg button', function (x) { return x.dataset.k === PREFS.hrSport; });
  drawHrFit();
});
// Long-distance trips that carry on after a short stop count as one journey in the records: a train,
// a bus or a car, each leg at least JOIN_MIN_KM, the next one leaving within 2 hours of the last one's end and from
// within 1 km of where it ended (a train from Amsterdam to London with a stop in Brussels is one trip).
// Each journey: its legs (trip numbers).
var JOIN_KM = 1, JOIN_MIN_KM = 15, JOIN_MS = 2 * 36e5;
function joinable(i) { var m = modeOf(i); return (m === 'TRAIN' || m === 'BUS' || m === 'CAR') && D.km[i] >= JOIN_MIN_KM; }
function journeys(list) {
  var order = list.slice().sort(function (a, b) { return D.start[a] - D.start[b]; }), out = [], cur = null;
  order.forEach(function (i) {
    var p = cur && cur[cur.length - 1];
    if (p != null && joinable(p) && joinable(i) && D.mode[p] === D.mode[i] && D.start[i] - D.end[p] >= 0 && D.start[i] - D.end[p] <= JOIN_MS &&
        haversine([D.to[2 * p], D.to[2 * p + 1]], [D.from[2 * i], D.from[2 * i + 1]]) <= JOIN_KM) cur.push(i);
    else out.push(cur = [i]);
  });
  return out;
}
function renderRecords() {
  var best = {}, j, i, byDay = {};
  function rec(key, i_, v, l) { if (v > 0 && (!best[key] || v > best[key].v)) best[key] = { i: i_, v: v, last: l == null ? i_ : l, legs: 1 }; }
  journeys(sel).forEach(function (legs) {
    var f = legs[0], l = legs[legs.length - 1], km = 0, h = 0;
    legs.forEach(function (x) { km += D.km[x]; h += hours(x); });
    var m = modeOf(f), g = groupOf(m).key;
    rec('far', f, km, l); rec('long', f, h, l);
    if (g === 'air') rec('air', f, km, l);
    if (g === 'road') rec('road', f, km, l);
    if (g === 'transit') rec('transit', f, km, l);
    if (g === 'foot') rec('foot', f, km, l);
    if (g === 'bike') rec('bike', f, km, l);
    [['far', km], ['long', h], [g, km]].forEach(function (k) { if (best[k[0]] && best[k[0]].i === f && best[k[0]].v === k[1]) best[k[0]].legs = legs.length; });
  });
  for (j = 0; j < sel.length; j++) {
    i = sel[j];
    var h1 = hours(i);
    if (groupOf(modeOf(i)).key !== 'air' && h1 >= 1 / 12) rec('fast', i, D.km[i] / h1);
    var dd = byDay[D.day[i]] || (byDay[D.day[i]] = { km: 0, n: 0 });
    dd.km += D.km[i]; dd.n++;
  }
  var bd = null, bn = null;
  for (var d in byDay) {
    if (!bd || byDay[d].km > byDay[bd].km) bd = d;
    if (!bn || byDay[d].n > byDay[bn].n) bn = d;
  }
  var items = [
    ['far', 'ruler', 'Longest trip', function (r) { return dist(r.v); }],
    ['long', 'clock', 'Longest time on the move', function (r) { return hoursLabel(r.v); }],
    ['air', 'FLYING', 'Longest flight', function (r) { return dist(r.v); }],
    ['road', 'CAR', 'Longest drive', function (r) { return dist(r.v); }],
    ['transit', 'TRAIN', 'Longest public transport trip', function (r) { return dist(r.v); }],
    ['foot', 'WALKING', 'Longest walk', function (r) { return dist(r.v); }],
    ['bike', 'CYCLING', 'Longest ride', function (r) { return dist(r.v); }],
    ['fast', 'bolt', 'Fastest on the ground', function (r) { return speed(r.v); }]
  ];
  var h = items.filter(function (x) { return best[x[0]]; }).map(function (x) {
    var r = best[x[0]];
    var m = modeOf(r.i), mc = modeColor(m);
    return '<button type="button" class="record" data-i="' + r.i + '"><span class="stub" style="background:' + mc + '">' + icon(m) + '</span><span class="k">' + x[2] + '</span><span class="v">' + x[3](r) + '</span><span class="s">' + esc(r.legs > 1 ? placeLabel(D.pa[r.i]) + ' → ' + placeLabel(D.pb[r.last]) : tripRoute(r.i)) + ' · ' + niceDate(D.day[r.i]) + (r.legs > 1 ? ' · ' + r.legs + ' legs' : '') + '</span></button>';
  }).join('');
  if (bd) h += '<button type="button" class="record" data-day="' + bd + '"><span class="stub day">' + icon('calendar') + '</span><span class="k">Furthest in a day</span><span class="v">' + dist(byDay[bd].km) + '</span><span class="s">' + longDate(+bd) + '</span></button>';
  if (bn) h += '<button type="button" class="record" data-day="' + bn + '"><span class="stub day">' + icon('calendar') + '</span><span class="k">Most trips in a day</span><span class="v">' + fmt(byDay[bn].n) + '</span><span class="s">' + longDate(+bn) + '</span></button>';
  $('records').innerHTML = h;
}
// Days between records: when you were last seen in a country and next seen in the same
// one, the days in between count there too (a month between two flights is a month there).
// Built once from all the data, so a filter's edges don't cut a stay short.
var ccGaps = null;
function evDay(ms, off) {
  if (off !== NO_OFF) return Math.floor((ms + off * 60000) / 864e5);
  var d = new Date(ms);
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
}
function countryGaps() {
  if (ccGaps && ccGaps.D === D) return ccGaps.list;
  var ev = [], i, k;
  for (i = 0; i < D.day.length; i++) ev.push([D.start[i], D.day[i], D.cs[i]], [D.end[i], evDay(D.end[i], D.off[i]), D.ce[i]]);
  for (i = 0; i < D.vs.length; i++) ev.push([D.vs[i], D.vday[i], D.vcc[i]], [D.ve[i], evDay(D.ve[i], D.voff[i]), D.vcc[i]]);
  ev.sort(function (a, b) { return a[0] - b[0]; });
  var list = [];   // [country index, first day, last day] of each gap
  for (k = 1; k < ev.length; k++) {
    var a = ev[k - 1], b = ev[k];
    if (a[2] === b[2] && D.ccList[a[2]] && b[1] > a[1] + 1) list.push([a[2], a[1] + 1, b[1] - 1]);
  }
  ccGaps = { D: D, list: list };
  return list;
}
// Calls add(country index, day) for each gap day up to day `last` that passes the same day
// filters as trips and stays. A year with no records at all isn't in the year filter, so
// 'all years' lets it through.
function gapDays(last, add) {
  var allCC = F.countries.size === M.countries.length, allY = F.years.size === M.years.length;
  countryGaps().forEach(function (g) {
    if (!allCC && !F.countries.has(g[0])) return;
    for (var d = g[1]; d <= Math.min(g[2], last); d++) {
      if (!dayOk(d)) continue;
      var x = dayToDate(d);
      if ((allY || F.years.has(x.getUTCFullYear())) && F.months.has(x.getUTCMonth()) && F.dows.has(x.getUTCDay())) add(g[0], d);
    }
  });
}
// Where an event falls on the local day line: day number plus the fraction of the day.
function evPos(ms, off) {
  if (off !== NO_OFF) return (ms + off * 60000) / 864e5;
  var d = new Date(ms);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()) / 864e5;
}
// Visits: the selected trips and stays in time order, cut wherever the country changes.
// A visit with others before and after it that lasted under a day is a short stop, and a
// layover when you both flew in and flew out: a true layover when you stayed by the
// airport (nothing over 5 km from where you landed or took off; big hubs and their terminals
// spread over a few km), and a layover with a visit
// when you went further, into town or to another airport.
var STOP_MS = 864e5, LAYOVER_KM = 5;
function countryVisits() {
  var ev = [], fly = MODES.indexOf('FLYING'), j, i, v;
  for (j = 0; j < sel.length; j++) {
    i = sel[j];
    var air = D.mode[i] === fly;
    ev.push({ t: D.start[i], cc: D.ccList[D.cs[i]], off: D.off[i], trip: 1, dep: air, ll: [D.from[2 * i], D.from[2 * i + 1]] }, { t: D.end[i], cc: D.ccList[D.ce[i]], off: D.off[i], trip: 1, arr: air, ll: [D.to[2 * i], D.to[2 * i + 1]] });
  }
  for (j = 0; !tripsOnly() && j < selV.length; j++) {
    v = selV[j];
    var vll = [D.vll[2 * v], D.vll[2 * v + 1]];
    ev.push({ t: D.vs[v], cc: D.ccList[D.vcc[v]], off: D.voff[v], ll: vll }, { t: D.ve[v], cc: D.ccList[D.vcc[v]], off: D.voff[v], ll: vll });
  }
  ev = ev.filter(function (e) { return e.cc; }).sort(function (a, b) { return a.t - b.t; });
  var out = [], cur = null;
  ev.forEach(function (e) {
    if (cur && cur.cc === e.cc) { cur.t1 = e.t; cur.p1 = evPos(e.t, e.off); cur.last = e; cur.ev.push(e); return; }
    cur = { cc: e.cc, t0: e.t, t1: e.t, p0: evPos(e.t, e.off), p1: evPos(e.t, e.off), first: e, last: e, ev: [e] };
    out.push(cur);
  });
  out.forEach(function (x, k) {
    // A trip's times carry the offset where it started, so an arrival is in the zone you came
    // from: place the visit by the offset of what followed in this country.
    if (x.first.arr && x.last !== x.first) { x.p0 = evPos(x.t0, x.last.off); x.p1 = evPos(x.t1, x.last.off); }
    x.off = x.first.arr ? x.last.off : x.first.off;
    x.ms = x.t1 - x.t0;
    x.short = k > 0 && k < out.length - 1 && x.ms < STOP_MS;
    // How you got there and left: the first and last trips in the visit. A stay can end at the
    // same second the next flight starts, so the last event isn't always the departure.
    // Anything in between (a walk through the terminal, a stay logged at the airport) doesn't
    // matter: it's a layover when a flight landed here and a later one took off from here.
    var tIn = null, tOut = null;
    x.ev.forEach(function (e) { if (e.arr && !tIn) tIn = e; if (e.dep && tIn) tOut = e; });
    x.layover = x.short && !!tIn && !!tOut;
    if (x.layover) {
      var a = tIn.ll, b = tOut.ll;
      x.away = x.ev.reduce(function (m, e) {
        var d = Math.min(haversine(e.ll, a), haversine(e.ll, b));
        return isFinite(d) ? Math.max(m, d) : m;
      }, 0);
      x.visit = x.away > LAYOVER_KM;
    }
    delete x.ev;
  });
  return out;
}
function stopText(c) {
  var n = c.stops.length, v = c.stops.filter(function (x) { return x.visit; }).length;
  if (c.kind === 'layover') return n > 1 ? fmt(n) + ' layovers' + (v ? ', ' + fmt(v) + ' with a visit' : '') : v ? 'Layover with a visit' : 'Layover';
  return n > 1 ? fmt(n) + ' short stops' : 'Short stop';
}
function stopKind(x) { return x.layover ? (x.visit ? 'layover with a visit' : 'layover') : 'short stop'; }
function renderCountries() {
  var by = {}, perDay = {};   // perDay[day][cc] = earliest time seen there that day
  function add(k, d, t) {
    var cc = D.ccList[k];
    if (!cc) return;
    var c = by[cc] || (by[cc] = { cc: cc, days: {}, first: d, last: d });
    c.days[d] = 1; if (d < c.first) c.first = d; if (d > c.last) c.last = d;
    var pd = perDay[d] || (perDay[d] = {});
    if (t == null) t = d * 864e5;
    if (!(cc in pd) || t < pd[cc]) pd[cc] = t;
  }
  for (var j = 0; j < sel.length; j++) { var i = sel[j]; add(D.cs[i], D.day[i], D.start[i]); add(D.ce[i], evDay(D.end[i], D.off[i]), D.end[i]); }
  var only = tripsOnly();
  for (var v = 0; !only && v < selV.length; v++) {
    var w = selV[v];
    add(D.vcc[w], D.vday[w], D.vs[w]);
    add(D.vcc[w], evDay(D.ve[w], D.voff[w]), D.ve[w]);   // and the day the stay ended
  }
  if (!only) gapDays(Infinity, function (k, d) { add(k, d); });
  var list = Object.keys(by).map(function (k) { var c = by[k]; c.n = Object.keys(c.days).length; c.stops = []; c.stays = 0; return c; }).sort(function (a, b) { return b.n - a.n; });
  var visits = countryVisits();
  visits.forEach(function (x) { var c = by[x.cc]; if (c) { if (x.short) c.stops.push(x); else c.stays++; } });
  // A country you only passed through: every visit there was a short stop.
  list.forEach(function (c, r) {
    c.color = ccColor(r);
    c.kind = c.stays || !c.stops.length ? '' : c.stops.every(function (x) { return x.layover; }) ? 'layover' : 'stop';
    c.stopMs = c.stops.reduce(function (a, x) { return a + x.ms; }, 0);
  });
  renderCcTimeline(list, perDay, visits);
}
// ---------- countries over time ----------
// A colour per country, by days there in this selection: the eight chart hues, then the
// same hues striped one way and the other, so neighbours stay apart past eight countries.
function ccColor(r) {
  var c = 'var(--cc' + (r % 8 + 1) + ')', t = Math.floor(r / 8);
  if (!t) return c;
  return 'repeating-linear-gradient(' + (t % 2 ? 45 : 135) + 'deg,' + c + ' 0 5px,color-mix(in srgb,' + c + ' 55%,black) 5px 8px)';
}
var CT = null;   // the strip's state: period, day runs, zoom
// Every record's day and country, from all the data, to look up where you were last seen
// before a stretch with no records and where next.
var ccSeen = null;
function ccSeenList() {
  if (ccSeen && ccSeen.D === D) return ccSeen.list;
  var ev = [], i;
  for (i = 0; i < D.day.length; i++) ev.push([D.start[i], D.day[i], D.ccList[D.cs[i]]], [D.end[i], evDay(D.end[i], D.off[i]), D.ccList[D.ce[i]]]);
  for (i = 0; i < D.vs.length; i++) ev.push([D.vs[i], D.vday[i], D.ccList[D.vcc[i]]], [D.ve[i], evDay(D.ve[i], D.voff[i]), D.ccList[D.vcc[i]]]);
  // By day (then time): local days can run backwards across time zones, and this list is searched by day.
  ev = ev.filter(function (e) { return e[2]; }).sort(function (a, b) { return a[1] - b[1] || a[0] - b[0]; });
  ccSeen = { D: D, list: ev };
  return ev;
}
// Stretches of the strip with no records: the country you were last seen in before and next
// seen in after. The same country fills the stretch; two countries share it half and half.
// They're drawn faded as a guess and don't add to the day counts. Left blank when a month,
// weekday, year or country filter is on, since those leave days out on purpose, or a transport or
// gear filter (tripsOnly), since then only those trips count.
function ccGuesses(lo, hi, runs, byCc, list) {
  if (F.months.size !== 12 || F.dows.size !== 7 || F.years.size !== M.years.length || F.countries.size !== M.countries.length || tripsOnly()) return [];
  var ev = ccSeenList(), out = [], k = 0, d = lo;
  function before(day) { var a = 0, b = ev.length - 1, r = -1; while (a <= b) { var m = (a + b) >> 1; if (ev[m][1] < day) { r = m; a = m + 1; } else b = m - 1; } return r; }
  function color(cc) {
    if (!byCc[cc]) { byCc[cc] = { cc: cc, n: 0, days: {}, first: lo, last: lo, stops: [], kind: '', guessOnly: true, color: ccColor(list.length) }; list.push(byCc[cc]); }
    return cc;
  }
  function fill(a, b) {
    var i = before(a), A = i >= 0 ? ev[i][2] : null, B = i + 1 < ev.length ? ev[i + 1][2] : null;
    if (!A || !B || ev[i + 1][1] <= b) return;   // nothing before or after, or a record inside
    var from = ev[i][1], to = ev[i + 1][1];
    if (A === B) { out.push({ d0: a, d1: b, parts: [color(A)], guess: { a: A, b: B, from: from, to: to } }); return; }
    var mid = Math.floor((from + to) / 2);   // the last day given to A
    if (mid >= a) out.push({ d0: a, d1: Math.min(b, mid), parts: [color(A)], guess: { a: A, b: B, from: from, to: to } });
    if (mid < b) out.push({ d0: Math.max(a, mid + 1), d1: b, parts: [color(B)], guess: { a: A, b: B, from: from, to: to } });
  }
  runs.forEach(function (r) { if (r.d0 > d) fill(d, r.d0 - 1); d = Math.max(d, r.d1 + 1); });
  if (d <= hi) fill(d, hi);
  return out;
}
function renderCcTimeline(list, perDay, visits) {
  var card = $('cctlCard'), off = F.modes.size !== M.modes.length || F.sports.size !== M.sports.length;
  // Only with every kind of transport: a filtered set of trips leaves holes in where you were.
  card.classList.toggle('off', off); $('cctlOff').hidden = !off;
  if (off) { card.hidden = false; CT = null; return; }
  if (list.length < 2) { card.hidden = true; CT = null; return; }
  list = list.slice();   // countries only guessed get added here, not to the Countries list
  card.hidden = false;
  var days = Object.keys(perDay).map(Number), lo, hi;
  if (F.dm === 'one') { lo = periodStart(F.one, F.unit); hi = periodEnd(F.one, F.unit); }
  else if (F.dm === 'range' || F.dm === 'week') { lo = F.from; hi = F.to; }
  else { lo = Math.min.apply(null, days); hi = Math.max.apply(null, days); }
  var byCc = {}, d;
  list.forEach(function (c) { byCc[c.cc] = c; });
  // Which countries on a day you were in for more than a short stop.
  var long = {};
  visits.forEach(function (x) { if (!x.short) for (var k = Math.floor(x.p0); k <= Math.floor(x.p1); k++) long[k + '|' + x.cc] = 1; });
  // Runs of days in the same single country. Split: a day in more than one country is a
  // run of its own, in the order you got there. Not split (zoomed out): the day goes to the
  // last country you got to that day that wasn't just a short stop.
  function runsOf(split) {
    var runs = [];
    for (d = lo; d <= hi; d++) {
      var pd = perDay[d];
      if (!pd) continue;
      var parts = Object.keys(pd).sort(function (a, b) { return pd[a] - pd[b]; }), last = runs[runs.length - 1];
      if (!split && parts.length > 1) {
        var main = parts.filter(function (cc) { return long[d + '|' + cc]; });
        parts = [main.length ? main[main.length - 1] : parts[parts.length - 1]];
      }
      if (parts.length === 1 && last && last.parts.length === 1 && last.parts[0] === parts[0] && last.d1 === d - 1) last.d1 = d;
      else runs.push({ d0: d, d1: d, parts: parts });
    }
    return runs;
  }
  var stops = visits.filter(function (x) { return x.short && byCc[x.cc] && x.p1 >= lo && x.p0 < hi + 1; });
  var runsS = runsOf(true), runsM = runsOf(false), guess = ccGuesses(lo, hi, runsM, byCc, list);
  function withGuess(runs) { return runs.concat(guess).sort(function (a, b) { return a.d0 - b.d0; }); }
  CT = { lo: lo, hi: hi, span: hi - lo + 1, runsS: withGuess(runsS), runsM: withGuess(runsM), runs: null, split: null, stops: stops, list: list, byCc: byCc, fit: true, ppd: 1, on: null, hl: CT && CT.hl && byCc[CT.hl] ? CT.hl : null };
  $('cctlInfo').textContent = '';
  // The country picker: All countries, then every country visited in this selection, with its flag.
  $('ccPickMenu').innerHTML = '<button type="button" role="option" data-all="1"><span class="f">' + icon('globe') + '</span><span class="t">All countries</span></button>' +
    list.filter(function (c) { return !c.guessOnly; }).map(function (c) {
      return '<button type="button" role="option" data-cc="' + c.cc + '"><span class="f">' + (flag(c.cc) || '·') + '</span><span class="t">' + esc(ccName(c.cc)) + '</span><small>' + fmt(c.n) + ' day' + (c.n > 1 ? 's' : '') + (c.kind ? ' · ' + stopText(c).toLowerCase() : '') + '</small></button>';
    }).join('');
  ccPickSync();
  cctlFit();
}
function cctlFitPpd() { return Math.max(1e-3, $('cctlScroll').clientWidth / CT.span); }
function cctlFit() { if (!CT) return; CT.fit = true; CT.ppd = cctlFitPpd(); cctlDraw(); $('cctlScroll').scrollLeft = 0; }
var CCTL_MAX = 90;   // px per day at the closest zoom
function cctlZoom(ppd, ax) {
  if (!CT) return;
  var sc = $('cctlScroll'), min = cctlFitPpd();
  if (ax == null) ax = sc.clientWidth / 2;
  var at = (sc.scrollLeft + ax) / CT.ppd;
  ppd = Math.max(min, Math.min(Math.max(CCTL_MAX, min), ppd));
  if (Math.abs(ppd - CT.ppd) < 1e-6) return;
  CT.ppd = ppd; CT.fit = ppd <= min * 1.0001;
  cctlDraw();
  sc.scrollLeft = at * ppd - ax;
  cctlAxis();
}
var CCTL_DAYS = 18;   // px per day from which the axis names every day
var CCTL_FLAGS = 3.5;   // px per day from which the axis shows day numbers (the Mondays), and flags appear on the strip
var CCTL_MONTHS = 1.1;   // px per day from which every month on the axis gets its name
var CCTL_SPLIT = 36;   // px per day from which a day in two countries is drawn split
function cctlDraw() {
  var ppd = CT.ppd, W = CT.span * ppd, h = [], split = ppd >= CCTL_SPLIT;
  if (split !== CT.split) { CT.split = split; CT.runs = split ? CT.runsS : CT.runsM; if (CT.on) CT.on = { cc: CT.on.cc, r: null }; }
  $('cctlTrack').style.width = W + 'px';
  // v2.0: the bars take two colours in turn, changing at every change of country (a colour per
  // country gets messy with many); the country picked (CT.hl) is printed in yellow everywhere.
  var alt = 0, prev = null;
  CT.runs.forEach(function (r, k) {
    var x = (r.d0 - CT.lo) * ppd, w = (r.d1 - r.d0 + 1) * ppd, pw = w / r.parts.length;
    r.parts.forEach(function (cc, p) {
      var c = CT.byCc[cc], n = r.d1 - r.d0 + 1, lab = '';
      if (prev !== null && cc !== prev) alt = 1 - alt;
      prev = cc;
      // No labels on the strip. Flags only once zoomed in far enough for the day labels (CCTL_FLAGS), where there is room.
      if (ppd >= CCTL_FLAGS && pw >= 24) lab = '<span class="f">' + flag(cc) + '</span>';
      h.push('<b data-r="' + k + '" data-p="' + p + '" data-cc="' + cc + '" class="a' + alt + (r.guess ? ' q' : '') + (pw >= 6 ? ' g' : '') + (CT.hl === cc ? ' hl' : '') + '" style="left:' + (x + p * pw).toFixed(2) + 'px;width:' + Math.max(pw, 1).toFixed(2) + 'px">' + lab + '</b>');
    });
  });
  $('cctlBars').innerHTML = h.join('');
  // Stops as pins at the time you were there. A true layover (you stayed at the airport) is a
  // circle under the strip; a stop where you got out (a layover with a visit, or a short stop
  // on the ground) is a downward pentagon above it.
  // Where pins would overlap, layovers and countries you only passed through go first, and
  // a short stop in a country that has its own blocks is left out until you zoom in.
  var placed = [], order = CT.stops.map(function (x, k) { return k; }).sort(function (a, b) {
    var pa = CT.stops[a].layover || CT.byCc[CT.stops[a].cc].kind ? 0 : 1, pb = CT.stops[b].layover || CT.byCc[CT.stops[b].cc].kind ? 0 : 1;
    return pa - pb || a - b;
  });
  var keep = {}, placedLow = [];
  function airside(x) { return x.layover && !x.visit; }
  order.forEach(function (k) {
    var x = CT.stops[k], px = ((x.p0 + x.p1) / 2 - CT.lo) * ppd, must = x.layover || CT.byCc[x.cc].kind, lane = airside(x) ? placedLow : placed;
    if (lane.some(function (q) { return Math.abs(q.x - px) < 20 && (!must || q.cc === x.cc); })) return;
    // A pin always sits exactly at its time. Pins of different countries that land close together overlap
    // (zoom in to tell them apart) rather than being moved to a time they did not happen.
    lane.push({ x: px, cc: x.cc }); keep[k] = px;
  });
  // A pin shows its flag only with room around it (or while its country is picked below); where pins
  // sit close together they're small marks that just say there was a stop.
  function pin(x, k) {
    var c = CT.byCc[x.cc], low = airside(x);
    return '<button type="button" data-s="' + k + '" data-cc="' + x.cc + '" class="' + (low ? 'dot' : 'pent') + (x.layover ? ' air' : '') + (ppd >= CCTL_FLAGS ? '' : ' mini') + (CT.hl === x.cc ? ' hl' : '') + '" style="left:' + (typeof keep[k] === 'number' ? keep[k] : ((x.p0 + x.p1) / 2 - CT.lo) * ppd).toFixed(1) + 'px" aria-label="' + esc(ccName(x.cc)) + ' ' + stopKind(x) + '">' + (low ? '' : '<i></i>') + (ppd >= CCTL_FLAGS ? '<span>' + (flag(x.cc) || '·') + '</span>' : '') + '</button>';
  }
  $('cctlPins').innerHTML = CT.stops.map(function (x, k) { return (k in keep) && !airside(x) ? pin(x, k) : ''; }).join('');
  $('cctlPinsLow').innerHTML = CT.stops.map(function (x, k) { return (k in keep) && airside(x) ? pin(x, k) : ''; }).join('');
  setPressed('#cctlCard .card-head .seg button', function (b) { return b.id === 'cctlFit' && CT.fit; });
  cctlFocus();
  $('cctlOut').disabled = CT.fit; $('cctlIn').disabled = ppd >= Math.max(CCTL_MAX, cctlFitPpd()) * 0.999;
  cctlAxis();
}
// Ticks and labels for what's on screen (and a screen either side), from days up to years.
function cctlAxis() {
  if (!CT) return;
  var sc = $('cctlScroll'), ppd = CT.ppd, vw = sc.clientWidth || 300;
  var a = Math.max(CT.lo, CT.lo + Math.floor((sc.scrollLeft - vw) / ppd)), b = Math.min(CT.hi + 1, CT.lo + Math.ceil((sc.scrollLeft + 2 * vw) / ppd));
  var ticks = [], d;
  for (d = a; d <= b; d++) {
    var x = dayToDate(d), dd = x.getUTCDate(), m = x.getUTCMonth(), y = x.getUTCFullYear(), t = null;
    if (ppd >= CCTL_DAYS) t = dd === 1 ? [true, MONTHS[m] + ' ' + y] : [false, String(dd)];
    else if (ppd >= 3.5) t = dd === 1 ? [true, m ? MONTHS[m] : MONTHS[m] + ' ' + y] : x.getUTCDay() === 1 ? [false, String(dd)] : null;
    else if (ppd >= CCTL_MONTHS) t = dd === 1 ? (m ? [false, MONTHS[m]] : [true, String(y)]) : null;
    else t = dd === 1 && !m ? [true, String(y)] : dd === 1 && ppd * 30 >= 6 ? [false, ''] : null;
    if (t) ticks.push({ x: (d - CT.lo) * ppd, major: t[0], text: t[1] });
  }
  // Labels left to right; a month or year label wins over a day label it would overlap.
  // The left edge always says which month (or year) you're looking at.
  var x0 = sc.scrollLeft, e = dayToDate(Math.min(CT.hi, CT.lo + Math.floor(x0 / ppd))), shown = [];
  var edge = { x: x0, major: true, text: ppd >= CCTL_MONTHS ? MONTHS[e.getUTCMonth()] + ' ' + e.getUTCFullYear() : String(e.getUTCFullYear()) };
  edge.w = edge.text.length * 7 + 10;
  ticks = ticks.filter(function (t) { return !(t.text && t.major && t.x >= x0 - 1 && t.x < x0 + edge.w); });
  shown.push(edge);
  ticks.forEach(function (t) {
    if (!t.text || (t.x >= x0 - 30 && t.x < x0)) return;
    t.w = t.text.length * 7 + 10;
    var p = shown[shown.length - 1];
    if (p && p.x + p.w > t.x) {
      if (t.major && !p.major) { shown.pop(); p = shown[shown.length - 1]; if (p && p.x + p.w > t.x) return; }
      else return;
    }
    shown.push(t);
  });
  $('cctlAxis').innerHTML = ticks.map(function (t) { return '<i class="' + (t.major ? 'major' : '') + '" style="left:' + t.x.toFixed(1) + 'px"></i>'; }).join('') +
    shown.map(function (t) { return '<span class="' + (t.major ? 'major' : '') + '" style="left:' + t.x.toFixed(1) + 'px">' + esc(t.text) + '</span>'; }).join('');
}
function cctlHl(cc, toggle) {
  if (toggle && CT.hl === cc) cc = null;
  CT.hl = cc;
  $('cctlCard').querySelectorAll('[data-cc]').forEach(function (e) { e.classList.toggle('hl', !!cc && e.dataset.cc === cc); });
  ccPickSync(); cctlFocus();
  return !!cc;
}
// With a country picked (or pointed at) the strip is plain light blue with only that country in yellow.
function cctlFocus() { var card = $('cctlCard'), peek = !!card.querySelector('.peek'); card.classList.toggle('focus', !!card.querySelector('.hl, .peek')); card.classList.toggle('pick', !!(CT && CT.hl)); if (!peek) $('cctlTip').hidden = true; }
// The picker button says which country is picked, and the list marks it.
function ccPickSync() {
  var cc = CT && CT.hl;
  $('ccPickLbl').innerHTML = cc ? (flag(cc) ? '<span class="f">' + flag(cc) + '</span> ' : '') + esc(ccName(cc)) : 'All countries';
  $('ccPickMenu').querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-selected', cc ? (b.dataset.cc === cc ? 'true' : 'false') : (b.dataset.all ? 'true' : 'false')); });
}
// Desktop: pointing at a stretch, a pin or a country in the list shows where that country is,
// until the pointer leaves; a click keeps it.
(function () {
  var card = $('cctlCard'), fine = window.matchMedia && matchMedia('(hover: hover)').matches, last = null;
  if (!fine) return;
  var gone = 0;
  function clear() { card.querySelectorAll('.peek').forEach(function (x) { x.classList.remove('peek'); }); cctlFocus(); }
  // Leaving a country's stays clears the highlight a moment later, so a pointer crossing a hairline gap does not make it flicker.
  function clearSoon() { if (!gone) gone = setTimeout(function () { gone = 0; clear(); }, 90); }
  function keep() { if (gone) { clearTimeout(gone); gone = 0; } }
  // The pointer decides: whatever is under it now (never what it was over before), so nothing is left stuck when
  // pins disappear, the strip scrolls or is redrawn under a pointer that does not move.
  function point(target, x, y) {
    var e = CT && target && target.closest ? target.closest('[data-cc]') : null;
    if (!e || !card.contains(e)) { clearSoon(); return; }
    keep();
    var cc = e.dataset.cc;
    if (!card.querySelector('.peek') || !e.classList.contains('peek')) card.querySelectorAll('[data-cc]').forEach(function (m) { m.classList.toggle('peek', m.dataset.cc === cc); });
    cctlFocus();
    // Pointing at a country other than the picked one: its flag follows the pointer.
    var tip = $('cctlTip'), on = cc && cc !== CT.hl && !e.closest('.cc-pick');
    tip.hidden = !on;
    if (on) { if (tip.dataset.cc !== cc) { tip.innerHTML = flag(cc); tip.dataset.cc = cc; } tip.style.left = x + 'px'; tip.style.top = (y - 14) + 'px'; }
  }
  card.addEventListener('mousemove', function (ev) { last = [ev.clientX, ev.clientY]; point(ev.target, ev.clientX, ev.clientY); });
  card.addEventListener('mouseleave', function () { last = null; keep(); clear(); });
  $('cctlScroll').addEventListener('scroll', function () { if (last) point(document.elementFromPoint(last[0], last[1]), last[0], last[1]); });
})();
function cctlRange(a, b) { return a === b ? niceDate(a) : niceDate(a) + ' – ' + niceDate(b); }
function cctlSay(r, p) {
  var run = CT.runs[r], cc = run.parts[p], c = CT.byCc[cc], n = run.d1 - run.d0 + 1, others = run.parts.filter(function (x) { return x !== cc; });
  CT.on = { cc: cc, r: r, p: p };
  if (!cctlHl(cc, true)) { $('cctlInfo').textContent = ''; return; }
  if (run.guess) {
    var g = run.guess;
    $('cctlInfo').innerHTML = 'Probably there · ' + cctlRange(run.d0, run.d1) +
      ' · no records between ' + niceDate(g.from) + ' in ' + flag(g.a) + ' ' + esc(ccName(g.a)) + ' and ' + niceDate(g.to) + ' in ' + flag(g.b) + ' ' + esc(ccName(g.b)) + ' <span class="fine u-inline">(not in the day counts)</span>';
    return;
  }
  $('cctlInfo').innerHTML = cctlRange(run.d0, run.d1) +
    (others.length ? ' · also ' + others.map(function (x) { return flag(x) + ' ' + esc(ccName(x)); }).join(', ') + ' that day' : ' · ' + fmt(n) + ' day' + (n > 1 ? 's' : '')) +
    ' <span class="fine u-inline">(' + fmt(c.n) + ' in total)</span>';
}
function cctlPinClick(ev) {
  var b = ev.target.closest('button[data-s]');
  if (!b || !CT) return;
  var k = +b.dataset.s, x = CT.stops[k], c = CT.byCc[x.cc];
  CT.on = { cc: x.cc, r: null, s: k };
  if (!cctlHl(x.cc, true)) { $('cctlInfo').textContent = ''; return; }
  $('cctlInfo').innerHTML = stopKind(x).charAt(0).toUpperCase() + stopKind(x).slice(1) + ' of ' + duration(x.ms) + (x.layover ? (x.visit ? ', up to ' + dist(x.away) + ' from the airport' : ', at the airport') : '') + ' · ' + clock(x.t0, x.off, true) + ' – ' + clock(x.t1, x.off, Math.floor(x.p1) !== Math.floor(x.p0));
}
$('cctlPins').addEventListener('click', cctlPinClick);
$('cctlPinsLow').addEventListener('click', cctlPinClick);
$('cctlBars').addEventListener('click', function (ev) { var b = ev.target.closest('b[data-r]'); if (b && CT) cctlSay(+b.dataset.r, +b.dataset.p); });
(function () {
  var btn = $('ccPickBtn'), menu = $('ccPickMenu');
  function show(open) {
    menu.hidden = !open; btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) { menu.scrollIntoView({ block: 'center' }); var s = menu.querySelector('[aria-selected="true"]') || menu.firstElementChild; if (s) { s.scrollIntoView({ block: 'nearest' }); s.focus({ preventScroll: true }); } }
  }
  btn.addEventListener('click', function (e) { e.stopPropagation(); if (CT) show(menu.hidden); });
  document.addEventListener('click', function (e) { if (!menu.hidden && !$('ccPick').contains(e.target)) show(false); });
  $('ccPick').addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !menu.hidden) { show(false); btn.focus(); }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !menu.hidden) {
      var items = [].slice.call(menu.querySelectorAll('button')), n = items.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1);
      if (items[n]) items[n].focus(); e.preventDefault();
    }
  });
  menu.addEventListener('click', function (ev) {
    var b = ev.target.closest('button');
    if (!b || !CT) return;
    show(false); btn.focus();
    menu.querySelectorAll('.peek').forEach(function (x) { x.classList.remove('peek'); });
    if (b.dataset.all) { CT.on = null; cctlHl(null); $('cctlInfo').textContent = ''; return; }
    var cc = b.dataset.cc, c = CT.byCc[cc], sc = $('cctlScroll');
    CT.on = { cc: cc, r: null };
    cctlHl(cc, false);
    $('cctlInfo').innerHTML = fmt(c.n) + ' day' + (c.n > 1 ? 's' : '') + (c.first === c.last ? ' · ' + niceDate(c.first) : ' · first visit ' + niceDate(c.first) + ' · last visit ' + niceDate(c.last));
    var x = (c.first - CT.lo) * CT.ppd;
    if (x < sc.scrollLeft || x > sc.scrollLeft + sc.clientWidth - 20) sc.scrollLeft = x - 20;
  });
})();
$('cctlIn').addEventListener('click', function () { if (CT) cctlZoom(CT.ppd * 2); });
$('cctlOut').addEventListener('click', function () { if (CT) cctlZoom(CT.ppd / 2); });
$('cctlFit').addEventListener('click', cctlFit);
$('cctlAllModes').addEventListener('click', function () {
  F.modes = new Set(M.modes); F.sports = new Set(M.sports);
  syncFilterUI(); changed();
});
(function () {
  var sc = $('cctlScroll'), raf = 0, pinch = null;
  sc.addEventListener('scroll', function () { if (!raf) raf = requestAnimationFrame(function () { raf = 0; cctlAxis(); }); }, { passive: true });
  // Ctrl+wheel, which is also what a trackpad pinch sends, zooms around the pointer.
  sc.addEventListener('wheel', function (ev) {
    if (!CT || !ev.ctrlKey) return;
    ev.preventDefault();
    cctlZoom(CT.ppd * Math.exp(-ev.deltaY * 0.01), ev.clientX - sc.getBoundingClientRect().left);
  }, { passive: false });
  function two(ev) { var a = ev.touches[0], b = ev.touches[1]; return { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1, x: (a.clientX + b.clientX) / 2 - sc.getBoundingClientRect().left }; }
  sc.addEventListener('touchstart', function (ev) { if (CT && ev.touches.length === 2) { var t = two(ev); pinch = { d: t.d, ppd: CT.ppd }; } }, { passive: true });
  sc.addEventListener('touchmove', function (ev) {
    if (!pinch || ev.touches.length !== 2) return;
    ev.preventDefault();
    var t = two(ev);
    cctlZoom(pinch.ppd * t.d / pinch.d, t.x);
  }, { passive: false });
  sc.addEventListener('touchend', function (ev) { if (ev.touches.length < 2) pinch = null; });
  // The Insights tab may be drawn while hidden, so fit again once the strip has a width.
  if (window.ResizeObserver) new ResizeObserver(function () { if (!CT) return; if (CT.fit) cctlFit(); else cctlZoom(CT.ppd); cctlAxis(); }).observe(sc);
})();
document.querySelector('#insightsPage .cards').addEventListener('click', function (ev) {
  var b = ev.target.closest('[data-i],[data-day],[data-place],[data-gear],[data-spot],[data-route]');
  if (!b) return;
  if (b.dataset.route) { var rt = ROUTE_TOP[+b.dataset.route]; if (rt) routePage(rt); return; }
  if (b.dataset.spot) { openSpot(b.dataset.spot); return; }
  if (b.dataset.gear) {
    var g = +b.dataset.gear, G = M.gear[g];
    tripsPage({ key: 'g' + g, title: G.name, what: 'Gear', badge: badge(G.mode), trips: Array.from(sel).filter(function (i) { return D.gear[i] === g; }),
      button: ['Show only these trips', 'filter', function () {
        // The types it was used for on (with their sports), every other type and gear off.
        M.modes.forEach(function (m) { setMode(m, !!G.modes[m]); });
        F.gear = new Set([g]);
        closeSheets(); syncFilterUI(); apply();
        toast('Showing only ' + G.name, ['Filters', function () { openSheet('filtersSheet'); }]);
      }] });
  }
  else if (b.dataset.i) openTrip(+b.dataset.i);
  else if (b.dataset.day) {
    var d = +b.dataset.day;
    tripsPage({ key: 'd' + d, title: longDate(d), what: 'Day', badge: badgeHtml('var(--accent)', 'calendar'), trips: Array.from(sel).filter(function (i) { return D.day[i] === d; }),
      button: ['Show on the map', 'pin', function () { mapFrom(function () { closeSheets(); setTab('map'); showDay(d); }); }] });
  }
  else {
    // A place you only reached by trip (no stays there) shows those trips.
    var p = +b.dataset.place, q = D.places[p];
    if (!openPlace(p)) tripsPage({ key: 'p' + p, title: placeLabel(p), what: 'Place', badge: lookBadge(mrLook(mrRuleOf(q), p === D.home)), trips: Array.from(sel).filter(function (i) { return D.pa[i] === p || D.pb[i] === p; }),
      button: ['Show on the map', 'pin', function () { mapFrom(function () { showPlaceOnMap(q.lat, q.lng); }); }] });
  }
});
// A route in Top routes. Its trips on the map open picked, so you can change them together.
function routePage(r) {
  var ms = Object.keys(r.modes).sort(function (x, y) { return r.modes[y] - r.modes[x]; });
  tripsPage({ key: 'r' + r.a + '|' + r.b, title: placeLabel(r.a) + ' ↔ ' + placeLabel(r.b), what: 'Route', sub: ms.map(function (m) { return LABEL[m] || m; }).join(', '), badge: badge(ms[0]), trips: r.trips,
    button: ['Show on the map', 'pin', function () { selStart(r.trips); }] });
}

// ---------- place page ----------
// Everything about one place in the Places list, over your whole history (not just the filters):
// how often and when you go, and the spots inside it. A place in the list is everything with the
// same name (often a town); Google gives each spot you stay at its own place ID, so the spots are
// told apart by that ID even when they're a few metres apart. Stays without an ID (Takeout files
// before IDs, or data saved before BT•DT kept them) fall back to the 300 m grouping.
// Nothing is looked up: the Google Maps buttons are plain links you choose to open.
function mapsUrl(lat, lng, pid) {
  return 'https://www.google.com/maps/search/?api=1&query=' + lat.toFixed(6) + '%2C' + lng.toFixed(6) + (pid ? '&query_place_id=' + encodeURIComponent(pid) : '');
}
function mapsLink(lat, lng, pid, text) {
  return btn(text || 'Open in Google Maps', { icon: 'pin', href: mapsUrl(lat, lng, pid) });
}
function placeStays(lbl) {
  var out = [];
  for (var v = 0; v < D.vs.length; v++) if (D.pv[v] >= 0 && placeLabel(D.pv[v]) === lbl) out.push(v);
  return out;
}
// The spot a stay is at: Google's place ID, or the 300 m place when the stay has none.
// The spot each stay is at, worked out once for all stays. A spot is Google's place ID, so two
// shops on one street stay apart. A stay without an ID (older Takeout, or saved before IDs were
// kept) joins the nearest place ID within 100 m in its 300 m place (about how far off a GPS
// position can be in a city), so one place doesn't show as two pins. Stays left over group with
// each other within 50 m (the first one seen is the centre), so old visits in a busy
// neighbourhood don't all become one spot.
function spotKey(v) {
  if (!D.skey || D.skey.length !== D.vs.length) buildSpotKeys();
  return D.skey[v];
}
function buildSpotKeys() {
  var n = D.vs.length, keys = new Array(n), byPv = {}, v, pid;
  for (v = 0; v < n; v++) {
    pid = D.vpid && D.vpid[v];
    if (D.pv[v] < 0) keys[v] = 'p' + D.pv[v];
    else if (pid) {
      keys[v] = 'id:' + pid;
      var L = byPv[D.pv[v]] || (byPv[D.pv[v]] = {});
      if (!L[keys[v]]) L[keys[v]] = [D.vll[2 * v], D.vll[2 * v + 1]];
    }
  }
  var loose = {};
  for (v = 0; v < n; v++) {
    if (keys[v]) continue;
    var ll = [D.vll[2 * v], D.vll[2 * v + 1]], C = byPv[D.pv[v]], best = null, bd = 0.1, k, d;
    for (k in C) { d = km(ll, C[k]); if (d <= bd) { bd = d; best = k; } }
    if (!best) {
      var G = loose[D.pv[v]] || (loose[D.pv[v]] = []);
      for (var g = 0; g < G.length && !best; g++) if (km(ll, G[g]) <= 0.05) best = 'g' + D.pv[v] + '_' + g;
      if (!best) { best = 'g' + D.pv[v] + '_' + G.length; G.push(ll); }
    }
    keys[v] = best;
  }
  // Merges: one place under two place IDs (see mergedSpots), then the ones you made by hand.
  var root = mergedSpots(keys);
  for (v = 0; v < n; v++) keys[v] = root(keys[v]);
  // A place you named in your edits is one spot: every original place within its radius (see mrUnits),
  // whatever the grouping above did with it.
  var pf = mrPlaceFinder();
  if (pf.n) for (v = 0; v < n; v++) {
    if (D.pv[v] < 0) continue;
    var r = pf.stay(v);
    if (r) keys[v] = 'mr:' + r.id;
  }
  D.skey = keys;
}
// Google sometimes gives one place a new place ID (re-registered, new owner, or an address and a
// business at one spot) and your history keeps both. Two place IDs within 25 m, each with at least
// 3 visits, are taken as one place when your visits moved from one to the other: in time order,
// at most a tenth of the smaller one's visits (and none when it has under 10) fall on the wrong
// side of the handover. Neighbouring shops have their visits mixed in time, so they stay apart.
// (Checked on a real Timeline: 11 of 440 ID pairs within 25 m merge, including a place whose ID
// changed in 2022 with 2 visits to the new ID in 2020.) Merges you make on a spot page
// (Your edits place_merges: { id, from, into } by Google place ID, so they sync with your rules) are
// applied on top. The merged spot keeps the key with
// more time there.
var AUTO_MERGE_KM = 0.025, AUTO_MERGE_MIN = 3, AUTO_MERGE_OFF = 0.1;
// The fewest visits that would have to go for all of a's to come before all of b's, or the other way.
function handoverOff(a, b) {
  var ev = a.map(function (t) { return [t, 0]; }).concat(b.map(function (t) { return [t, 1]; })).sort(function (x, y) { return x[0] - y[0]; });
  var best = Infinity;
  [0, 1].forEach(function (first) {
    var after = ev.filter(function (e) { return e[1] === first; }).length, before = 0;
    best = Math.min(best, after);
    ev.forEach(function (e) { if (e[1] === first) after--; else before++; best = Math.min(best, after + before); });
  });
  return best;
}
function mergedSpots(keys) {
  var info = {}, v, k, parent = {};
  for (v = 0; v < keys.length; v++) {
    k = keys[v];
    if (k.slice(0, 3) !== 'id:') continue;
    var o = info[k] || (info[k] = { k: k, ll: [D.vll[2 * v], D.vll[2 * v + 1]], ts: [], h: 0 });
    o.ts.push(D.vs[v]); o.h += D.ve[v] - D.vs[v];
  }
  function find(x) { while (parent[x] && parent[x] !== x) x = parent[x]; return x; }
  function union(a, b) {
    a = find(a); b = find(b);
    if (a === b) return;
    var ha = info[a] ? info[a].h : 0, hb = info[b] ? info[b].h : 0;
    if (ha >= hb) parent[b] = a; else parent[a] = b;
  }
  var grid = {}, cell = function (ll) { return [Math.round(ll[0] * 400), Math.round(ll[1] * 400)]; };
  for (k in info) if (info[k].ts.length >= AUTO_MERGE_MIN) { var c = cell(info[k].ll); (grid[c[0] + ',' + c[1]] || (grid[c[0] + ',' + c[1]] = [])).push(info[k]); }
  D.autoMerged = {};
  for (k in info) {
    var a = info[k];
    if (a.ts.length < AUTO_MERGE_MIN) continue;
    var ca = cell(a.ll);
    for (var dx = -1; dx <= 1; dx++) for (var dy = -1; dy <= 1; dy++) (grid[(ca[0] + dx) + ',' + (ca[1] + dy)] || []).forEach(function (b) {
      if (b.k <= a.k || km(a.ll, b.ll) > AUTO_MERGE_KM) return;
      if (handoverOff(a.ts, b.ts) > Math.floor(AUTO_MERGE_OFF * Math.min(a.ts.length, b.ts.length))) return;
      union(a.k, b.k); D.autoMerged[a.k] = D.autoMerged[b.k] = 1;
    });
  }
  var man = spotMergeMap();
  for (k in man) if (info[k] && info[man[k]]) union(man[k], k);
  return function (x) { return parent[x] ? find(x) : x; };
}
// Every place ID that ended up in a spot, with how it got there.
function spotParts(key) {
  var seen = {}, out = [];
  for (var v = 0; v < D.vs.length; v++) {
    var pid = D.vpid && D.vpid[v];
    if (!pid || seen[pid] || spotKey(v) !== key) continue;
    seen[pid] = 1;
    var k = 'id:' + pid;
    out.push({ k: k, pid: pid, manual: !!spotMergeMap()[k], auto: !!(D.autoMerged && D.autoMerged[k]) });
  }
  return out;
}
function respot() {
  D.skey = null; D.spotN = null; D.homeSpot = undefined;
  if (pinLayer) pinLayer._ver = null;
  if (map && PREFS.pins) layerToggles();
}
function mergeSpot(from, into) { saving(function () { mergeSpotNow(from, into); }); }
// Merges you made, from spot key to spot key ('id:' + Google place ID), from Your edits (and any older
// ones still in PREFS). They apply whether Your edits are switched on or off.
function spotMergeMap() {
  var m = {};
  if (typeof mrList === 'function') mrList('place_merges').forEach(function (r) { if (r.id && r.enabled !== false && r.from && r.into) m['id:' + r.from] = 'id:' + r.into; });
  var p = PREFS.spotMerge || {};
  for (var k in p) if (!m[k]) m[k] = p[k];
  return m;
}
function spotMergeAdd(from, into) {
  mrEnsure();
  var L = MR.doc.place_merges || (MR.doc.place_merges = []);
  if (L.some(function (r) { return r.from === from && r.into === into; })) return;
  MR.doc.place_merges = L.filter(function (r) { return r.from !== from; });
  MR.doc.place_merges.push({ id: mrNewId('merge-' + spotPidName(from)), from: from, into: into });
}
// A Google place ID's name, from your stays there.
function spotPidName(pid) {
  if (D && D.vpid) for (var v = 0; v < D.vs.length; v++) if (D.vpid[v] === pid && D.vname[v]) return D.vname[v];
  return 'place';
}
function mergeSpotNow(from, into) {
  spotMergeAdd(from.replace(/^id:/, ''), into.replace(/^id:/, ''));
  mrNote('Places merged: ' + spotPidName(from.replace(/^id:/, '')) + ' into ' + spotPidName(into.replace(/^id:/, '')));
  respot();
  var pid = into.slice(3);
  toastUndo('Places merged');
  for (var v = 0; v < D.vs.length; v++) if (D.vpid[v] === pid) { openSpot(spotKey(v)); return; }
}
function unmergeSpot(key) { saving(function () { unmergeSpotNow(key); }); }
function unmergeSpotNow(key) {
  var m = PREFS.spotMerge || {}, parts = {};
  spotParts(key).forEach(function (x) { delete m[x.k]; parts[x.k] = 1; });
  for (var k in m) if (m[k] === key) delete m[k];
  savePrefs();
  if (MR) {
    MR.doc.place_merges = mrList('place_merges').filter(function (r) { return !parts['id:' + r.from] && 'id:' + r.into !== key; });
    mrNote('Places separated again');
  }
  respot(); openSpot(key);
}
function spotStays(key) {
  var out = [];
  for (var v = 0; v < D.vs.length; v++) if (D.pv[v] >= 0 && spotKey(v) === key) out.push(v);
  return out;
}
// Home is one spot: within the 300 m home place there are often several place IDs (the building
// next door, the shop downstairs, a GPS fix matched to a neighbour), and only the one where you
// spent most time is home; the rest are "Near home".
function homeSpot() {
  if (D.homeSpot !== undefined) return D.homeSpot;
  findHome();
  var all = {}, v, k, best = null, bh = 0;
  for (v = 0; v < D.vs.length; v++) if (D.pv[v] === D.home && D.home >= 0) {
    k = spotKey(v); all[k] = (all[k] || 0) + D.ve[v] - D.vs[v];
  }
  for (k in all) if (all[k] > bh) { bh = all[k]; best = k; }
  D.homeSpot = best;
  return best;
}
// Spots among the stays vs, most time first.
// Where a spot's pin goes: the middle (median) of all its stays, so one stay somewhere else (the
// first one of a place Google moved, before its old building was worked out) doesn't pull the pin.
// Worked out once per D.skey.
function spotPos(key) {
  if (!D.skey || D.skey.length !== D.vs.length) buildSpotKeys();
  if (D.spotPosFor !== D.skey) {
    var by = {};
    for (var v = 0; v < D.vs.length; v++) { var k = D.skey[v], o = by[k] || (by[k] = [[], []]); o[0].push(D.vll[2 * v]); o[1].push(D.vll[2 * v + 1]); }
    var med = function (a) { a.sort(function (x, y) { return x - y; }); return a[a.length >> 1]; };
    D.spotPosC = {};
    for (var k2 in by) D.spotPosC[k2] = [med(by[k2][0]), med(by[k2][1])];
    D.spotPosFor = D.skey;
  }
  return D.spotPosC[key];
}
function spotsOf(vs) {
  var by = {}, order = [];
  vs.forEach(function (v) {
    var key = spotKey(v), s = by[key], dur = D.ve[v] - D.vs[v];
    if (!s) {
      s = by[key] = { key: key, pid: key.slice(0, 3) === 'id:' ? key.slice(3) : D.vpid && D.vpid[v] || '', lat: D.vll[2 * v], lng: D.vll[2 * v + 1], p: D.pv[v], n: 0, h: 0, last: 0, lv: v, name: '', home: false };
      // A named place's spot sits at the place's own centre.
      var r = key.slice(0, 3) === 'mr:' && mrById(key.slice(3)), c = spotPos(key);
      if (c) { s.lat = c[0]; s.lng = c[1]; }
      if (r && Array.isArray(r.at)) { s.lat = r.at[0]; s.lng = r.at[1]; s.pid = ''; }
      order.push(s);
    }
    s.n++; s.h += dur / 36e5;
    if (D.vs[v] > s.last) { s.last = D.vs[v]; s.lv = v; }
    if (D.vname[v] && !s.name) s.name = D.vname[v];
    if (key === homeSpot()) s.home = true;
    else if (D.pv[v] === D.home) s.nearHome = true;
  });
  order.sort(function (a, b) { return b.h - a.h; });
  return order;
}
// The start of the name of a place with no name of its own ("Place in Amsterdam"): Top places adds a
// hint to these, so it tests for this, never for the words themselves.
var SPOT_TOWN = 'Place in ';
// A spot's name: the one Takeout gave it, Home, or the town it's in.
function spotName(s, k) {
  // Your own name from Your edits wins.
  var mr = mrActive('places').length && mrPlaceName(s);
  if (mr) return mr;
  if (s.name) return s.name;
  if (s.home) return 'Home';
  // A stop in your station packs: its name from OpenStreetMap.
  var st = spotStop(s);
  if (st) return st.name;
  if (s.nearHome) return 'Near home';
  // Just outside a place you named, it is the town's spot, not the named place's.
  var town = placeLabel(s.p), q = D.places[s.p];
  if (q && mrPlaceName(q) === town) { var c = nearestCity(s.lat, s.lng); if (c) town = c.name; }
  return k != null ? 'Place ' + (k + 1) : SPOT_TOWN + town;
}
// Time spent there by weekday and hour, local time, as minutes per cell.
function presence(vs) {
  var c = [], k;
  for (k = 0; k < 7; k++) c.push(new Array(24).fill(0));
  vs.forEach(function (v) {
    var off = D.voff[v] !== NO_OFF ? D.voff[v] : -new Date(D.vs[v]).getTimezoneOffset();
    var t = D.vs[v] + off * 60000, e = Math.min(D.ve[v], D.vs[v] + 14 * 864e5) + off * 60000;
    while (t < e) {
      var next = Math.min(e, Math.floor(t / 36e5) * 36e5 + 36e5), d = new Date(t);
      c[d.getUTCDay()][d.getUTCHours()] += (next - t) / 6e4;
      t = next;
    }
  });
  return c;
}
function presenceGrid(c) {
  var k, level = heatLevels([].concat.apply([], c));
  var h = '<div></div>';
  for (k = 0; k < 24; k++) h += '<div class="h">' + (k % 6 === 0 ? fmtHour(k, true) : '') + '</div>';
  DOW_ORDER.forEach(function (d) {
    h += '<div class="d">' + DOW[d] + '</div>';
    for (k = 0; k < 24; k++) h += '<div class="c" title="' + DOW_LONG[d] + 's ' + fmtHour(k) + ': ' + hoursLabel(c[d][k] / 60) + '">' + rhythmDot(level(c[d][k])) + '</div>';
  });
  return '<div class="rhythm" role="img" aria-label="Time there by day of the week and hour">' + h + '</div>' +
    rhythmScale('Less', 'More time there');
}
function visitRow(v) {
  var n = stayNote(v), wk = placeWorkouts() && WK.byV[v];
  return '<div class="hit-row"><span class="t"><b>' + longDate(D.vday[v]) + '</b><small>' + clock(D.vs[v], D.voff[v]) + '–' + clock(D.ve[v], D.voff[v]) + '</small>' + (wk ? wk.map(function (e) { return '<small class="visit-wk">' + esc(e.label) + ' · ' + hoursLabel(e.w.dur / 3600) + '</small>'; }).join('') : '') + (n ? '<small class="visit-note">' + esc(n.note) + '</small>' : '') + '</span><span class="r num">' + duration(D.ve[v] - D.vs[v]) + '</span>' +
    '<button type="button" class="link-btn visit-edit" data-vnote="' + v + '" aria-label="' + (n ? 'Edit the note on this stay' : 'Add a note to this stay') + '">' + (n ? 'Edit note' : 'Add note') + '</button></div>';
}
var placeVisits = [];
// One page for a town (every spot with that name, listed) or a single spot.
// The page covers your whole history, or only the visits that pass the filters (remembered).
var placeLast = null;
function scopeSeg(nAll, nF) {
  var f = PREFS.placeScope === 'filters';
  return seg({ id: 'placeScope', cls: 'full', label: 'Visits counted', key: 'pscope', attrs: { style: 'margin-top:12px' },
    items: [{ v: 'all', label: 'All time · ' + fmt(nAll), pressed: !f }, { v: 'filters', label: 'These filters · ' + fmt(nF), pressed: f }] });
}
// The pencil (names the place, or changes its name and kind) and ⋯ of a place page.
function placeActs(o, lat, lng, pid) {
  var more = [], ll = (o.ll || [lat, lng]).join(',');
  if (tab === 'map') more.push(moreItem('data-pmap="' + ll + '"', 'fit', 'Show on the map'));
  more.push('<a role="menuitem" href="' + esc(mapsUrl(lat, lng, pid)) + '" target="_blank" rel="noopener noreferrer">' + icon('pin') + '<span>Open in Google Maps</span></a>');
  if (o.town != null) more.push(moreItem('data-ptown="' + o.town + '"', 'pin', 'All of ' + esc(placeLabel(o.town))));
  if (o.spot && mvCanNew(o.spot)) more.push(moreItem('data-mv-new="' + esc(o.spot) + '"', 'pin', 'This place moved…'));
  if (o.spot) more.push(moreItem('data-drift-spot="' + esc(o.spot) + '"', 'WALKING', 'Check walks here…'));
  var name = o.spot && mrSpotRule(o.spot) ? 'Edit this place' : 'Name this place';
  return (o.spot ? btn(icon('edit'), { cls: 'more-btn', attrs: { 'data-mr-place': o.spot, 'aria-label': name, title: name } }) : '') + moreMenu(more, 'More for this place', 'more', 'end');
}
// The top of a place page: what it is and where, and its map.
function placeTop(o, s) {
  var cc = countryAt(s.lat, s.lng), r = o.spot && mrSpotRule(o.spot), st = o.spot && !r && spotStop(s);
  var kind = r && r.role ? mrKindName(r.role) : o.home ? 'Home' : st ? st.kind || 'Airport' : '', where = (flag(cc) ? flag(cc) + ' ' : '') + esc(ccName(cc)), sub = o.sub ? esc(o.sub) : '';
  // What it is, unless its name says so already.
  if (!kind || kind === o.title) return pageHead({ badge: lookBadge(o.look || mrLook(null, o.home)), lead: where, sub: sub, acts: placeActs(o, s.lat, s.lng, s.pid) });
  return pageHead({ badge: lookBadge(o.look || mrLook(null, o.home)), lead: esc(kind), sub: (sub ? sub + ' · ' : '') + where, acts: placeActs(o, s.lat, s.lng, s.pid) });
}
function placePage(o, keepScroll) {
  placeLast = o;
  setPinOn(spotsOf(o.vs).map(function (x) { return x.key; }));
  var inSel = {}, j;
  for (j = 0; j < selV.length; j++) inSel[selV[j]] = 1;
  var inF = o.vs.filter(function (v) { return inSel[v]; }), scoped = PREFS.placeScope === 'filters';
  var seg = scopeSeg(o.vs.length, inF.length), scopeTxt = scoped ? esc(filterText()) : 'all time';
  if (scoped && !inF.length) {
    showPlaceHtml(o.title, placeTop(o, spotsOf(o.vs)[0]) + seg +
      '<p class="empty u-mt-7">No visits here in ' + scopeTxt + '. Change the filters or choose All time.</p>', keepScroll);
    return;
  }
  var vs = scoped ? inF : o.vs, n = vs.length, h = 0, fv = vs[0], lv = vs[0], durs = [];
  var byDow = [0, 0, 0, 0, 0, 0, 0], byHour = new Array(24).fill(0);
  vs.forEach(function (v) {
    var dur = D.ve[v] - D.vs[v];
    h += dur / 36e5; durs.push(dur);
    if (D.vs[v] < D.vs[fv]) fv = v;
    if (D.vs[v] > D.vs[lv]) lv = v;
    byDow[dayToDate(D.vday[v]).getUTCDay()]++;
    byHour[localHour(D.vs[v], D.voff[v])]++;
  });
  durs.sort(function (a, b) { return a - b; });
  var spots = spotsOf(vs), top = spots[0];
  var bd = DOW_ORDER.reduce(function (b, d) { return byDow[d] > byDow[b] ? d : b; }, DOW_ORDER[0]);
  var bh = byHour.reduce(function (b, x, k) { return x > byHour[b] ? k : b; }, 0);
  // How often: visits per week or month over the time from the first visit to the last
  // (at least a week, so a few visits in a short span don't read as a monthly habit).
  var weeks = Math.max(1, (D.vday[lv] - D.vday[fv] + 1) / 7), perWeek = n / weeks, perMonth = perWeek * 4.35;
  var oftenTxt = n < 2 ? 'Once' : perWeek >= 1 ? fmt(Math.round(perWeek * 10) / 10) + ' a week' : perMonth >= 1 ? fmt(Math.round(perMonth * 10) / 10) + ' a month' : perMonth > 2 / 3 ? 'About once a month' : 'Every ' + fmt(Math.round(1 / perMonth)) + ' months';
  var withIds = spots.filter(function (s) { return s.pid; }).length;
  placeVisits = vs.slice().sort(function (a, b) { return D.vs[b] - D.vs[a]; });
  var html = placeTop(o, top) + seg +
    facts([['Visits', fmt(n)], ['Time there', hoursLabel(h).replace(/ \d+ min$/, '')], ['How often', oftenTxt]]) +
    pageMap('Map of this place', { 'data-pmap': (o.ll || [top.lat, top.lng]).join(',') }) +
    kvList([
      ['Average stay', hoursLabel(h / n)], ['Typical stay', duration(durs[Math.floor((n - 1) / 2)])], ['Longest stay', duration(durs[n - 1])],
      ['First visit', niceDate(D.vday[fv]) + ', ' + clock(D.vs[fv], D.voff[fv])], ['Last visit', niceDate(D.vday[lv]) + ', ' + clock(D.vs[lv], D.voff[lv])]
    ].concat(o.spots ? [['Places', fmt(spots.length)]] : [])) +
    '<h4 class="place-h">When you’re there</h4><p class="fine">Most often on ' + DOW_LONG[bd] + 's, arriving around ' + fmtHour(bh) + '.</p>' + presenceGrid(presence(vs));
  if (o.spots) html += '<h4 class="place-h">Places here</h4><p class="fine">' + (withIds ? 'Grouped by the place Google matched each stay to, so two places on one street stay apart.' : 'Grouped by distance (' + distShort(300) + '). Load your Google Timeline file again to group them by the place Google matched each stay to.') +
    ' Tap one for its own page. Google Maps shows what it is; only that place is sent to Google, and only when you tap.</p>' +
    '<div class="list-rows">' + spots.slice(0, 15).map(function (s, k) {
      return '<div class="spot-row"><button type="button" class="hit-row" data-spot="' + esc(s.key) + '">' + lookBadge(spotLook(s), true) + '<span class="t"><b>' + esc(spotName(s, k)) + '</b><small>' + fmt(s.n) + ' visit' + (s.n > 1 ? 's' : '') + ' · last ' + niceDate(D.vday[s.lv]) + '</small></span>' +
        '<span class="r num">' + hoursLabel(s.h).replace(/ \d+ min$/, '') + '</span></button>' +
        '<span class="spot-acts">' + btn('Map', { kind: 'quiet', attrs: 'data-pmap="' + s.lat + ',' + s.lng + '"' }) +
        btn('Google Maps', { kind: 'quiet', href: mapsUrl(s.lat, s.lng, s.pid) }) + '</span></div>';
    }).join('') + '</div>' + (spots.length > 15 ? '<p class="fine">Showing the 15 where you spent most time.</p>' : '');
  if (o.spot) html += mrSpotHtml(o.spot) + mvSpotHtml(o.spot) + mergeHtml(o.spot);
  html += '<h4 class="place-h">Visits</h4><div class="list-rows" id="placeVisits">' + placeVisits.slice(0, 20).map(visitRow).join('') + '</div>' +
    (n > 20 ? btn('Show all ' + fmt(n) + ' visits', { kind: 'quiet', attrs: 'data-pall' }) : '');
  showPlaceHtml(o.title, html, keepScroll);
  sheetMap(spots.slice(0, 40).map(function (s) { return { pts: [[s.lat, s.lng]], color: cssVar('--accent') }; }));
}
function showPlaceHtml(title, html, keepScroll) {
  var top = $('tripBody').scrollTop;
  $('tripSheetTitle').textContent = title;
  $('tripBody').innerHTML = html;
  openSheet('tripSheet');
  $('tripBody').scrollTop = keepScroll ? top : 0;
}
// The filters changed while a place page is open: follow them.
function refreshPlace() { if (placeLast && openId === 'tripSheet') placePage(placeLast, true); }
// A place in the Places list: everything with its name.
function openPlace(p) {
  needPlaces(); findHome();
  var lbl = placeLabel(p), vs = placeStays(lbl);
  if (!vs.length) return false;
  pageGo('p' + p, function () { openPlace(p); });
  var q = D.places[p];
  placePage({ title: lbl, vs: vs, home: p === D.home, spots: true, ll: [q.lat, q.lng], look: mrLook(mrRuleOf(q), p === D.home) });
  return true;
}
// One spot (a pin on the map).
// On a spot page: the place IDs it's made of, and nearby spots with an ID to merge it into by hand
// (Google's IDs only: spots without one have no lasting key to remember the merge by).
function mergeHtml(key) {
  var parts = spotParts(key), me = spotsOf(spotStays(key))[0], html = '';
  if (parts.length > 1) html += '<h4 class="place-h">Merged place</h4><p class="fine">' + fmt(parts.length) + ' Google place IDs are counted as this one place' +
    (parts.some(function (x) { return x.auto; }) ? ' (some because Google gave the place a new ID: they are within ' + distShort(25) + ' and your visits moved from one to the other)' : '') + '.</p>' +
    (parts.some(function (x) { return x.manual; }) || Object.keys(PREFS.spotMerge || {}).some(function (k) { return PREFS.spotMerge[k] === key; }) ? btn('Undo the merges you made', { kind: 'quiet', attrs: 'data-punmerge="' + esc(key) + '"' }) : '');
  if (key.slice(0, 3) !== 'id:' || !me) return html;
  var near = [], seen = {};
  for (var v = 0; v < D.vs.length; v++) {
    var k = spotKey(v);
    if (k === key || seen[k] || k.slice(0, 3) !== 'id:') continue;
    var d = km([me.lat, me.lng], [D.vll[2 * v], D.vll[2 * v + 1]]);
    if (d > 0.15) continue;
    seen[k] = 1; near.push({ k: k, d: d });
  }
  near.sort(function (a, b) { return a.d - b.d; });
  if (!near.length) return html;
  return html + '<h4 class="place-h">Same place as…</h4><p class="fine">If one of these places nearby is really this place under another Google ID, tap <b>Merge</b> next to it: its visits join this place. The merge is saved on this device and can be undone.</p>' +
    '<div class="list-rows">' + near.slice(0, 5).map(function (x) {
      var s2 = spotsOf(spotStays(x.k))[0];
      return '<div class="spot-row"><button type="button" class="hit-row" data-spot="' + esc(x.k) + '">' + lookBadge(spotLook(s2), true) + '<span class="t"><b>' + esc(spotName(s2)) + '</b><small>' + distShort(Math.round(x.d * 1000)) + ' away · ' + fmt(s2.n) + ' visit' + (s2.n > 1 ? 's' : '') + ' · last ' + niceDate(D.vday[s2.lv]) + '</small></span></button>' +
        '<span class="spot-acts">' + btn('Google Maps', { kind: 'quiet', icon: 'pin', href: mapsUrl(s2.lat, s2.lng, s2.pid) }) + btn('Merge', { cls: 'merge-btn', icon: 'layers', attrs: 'data-pmerge="' + esc(x.k) + '" data-pinto="' + esc(key) + '" aria-label="Merge ' + esc(spotName(s2)) + ' into this place"' }) + '</span></div>';
    }).join('') + '</div>';
}
function openSpot(key) {
  needPlaces(); findHome();
  var vs = spotStays(key);
  if (!vs.length) return false;
  pageGo(key, function () { openSpot(key); });
  var s = spotsOf(vs)[0], name = spotName(s), town = placeLabel(s.p), others = placeStays(town).length > vs.length;
  placePage({ title: name, sub: name.indexOf(town) < 0 && town !== 'Home' ? town : '', vs: vs, home: s.home, spots: false, town: others ? s.p : null, spot: key, look: spotLook(s) });
  return true;
}
function showPlaceOnMap(lat, lng) {
  closeSheets();
  if (PREFS.proj !== 'merc') setProj('merc');
  setTab('map');
  if (map) map.setView([lat, lng], 16);
}
$('tripBody').addEventListener('click', function (ev) {
  var b = ev.target.closest('[data-pmap],[data-spot],[data-ptown],[data-pall],[data-pscope],[data-pmerge],[data-punmerge],[data-vnote]');
  if (!b) return;
  if (b.dataset.vnote) { var sv = +b.dataset.vnote; mrStayNoteDialog(stayKey(sv), sv, stayNote(sv)); return; }
  if (b.dataset.pmerge) { mergeSpot(b.dataset.pmerge, b.dataset.pinto); return; }
  if (b.dataset.punmerge) { unmergeSpot(b.dataset.punmerge); return; }
  if (b.dataset.pscope) { PREFS.placeScope = b.dataset.pscope; savePrefs(); placePage(placeLast, true); return; }
  if (b.dataset.spot) { openSpot(b.dataset.spot); return; }
  if (b.dataset.ptown) { openPlace(+b.dataset.ptown); return; }
  if (b.hasAttribute('data-pall')) { $('placeVisits').innerHTML = placeVisits.map(visitRow).join(''); b.remove(); return; }
  var ll = b.dataset.pmap.split(',');
  mapFrom(function () { showPlaceOnMap(+ll[0], +ll[1]); });
});
