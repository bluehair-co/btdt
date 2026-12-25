/* ---------- Components ----------
   The app's building blocks, each written once. Build these pieces with the functions here, never by
   hand, so they all look and behave the same. Each returns HTML. The other components (chipBtn,
   chipDot, badgeHtml, infoBtn/infoBox/infoHead/infoMore, moreMenu, promptBar, spinPill, working)
   are in core.js; mrAsk (dialogs) is in rules.js and emptyCard in data.js. The reference page shows
   them all; docs/design-rules.md says when to use each. */

// Attributes from an object: { 'data-m': 'km', hidden: true } -> ' data-m="km" hidden'. A string is used as it is.
function cAttrs(a) {
  if (!a) return '';
  if (typeof a === 'string') return a.charAt(0) === ' ' ? a : ' ' + a;
  return Object.keys(a).map(function (k) {
    var v = a[k];
    if (v === false || v == null) return '';
    return v === true ? ' ' + k : ' ' + k + '="' + esc(v) + '"';
  }).join('');
}

/* Button. o: { kind: 'primary' | 'quiet' | 'danger', icon, id, cls, attrs, disabled, hidden, href }.
   With href it is a link that looks like a button and opens in a new tab (outside links only).
   One filled (primary) button per sheet or dialog, at most one outline button beside it. */
function btn(label, o) {
  o = o || {};
  if (o.href) return '<a class="btn' + (o.kind ? ' ' + o.kind : '') + (o.cls ? ' ' + o.cls : '') + '" href="' + esc(o.href) + '" target="_blank" rel="noopener noreferrer"' + cAttrs(o.attrs) + '>' + (o.icon ? icon(o.icon) : '') + label + '</a>';
  return '<button type="button" class="btn' + (o.kind ? ' ' + o.kind : '') + (o.cls ? ' ' + o.cls : '') + '"' +
    (o.id ? ' id="' + o.id + '"' : '') + cAttrs(o.attrs) + (o.disabled ? ' disabled' : '') + (o.hidden ? ' hidden' : '') + '>' +
    (o.icon ? icon(o.icon) : '') + label + '</button>';
}

/* Round icon button: an icon and a label for screen readers and the tooltip. o: { id, cls, attrs }. */
function iconBtn(name, label, o) {
  o = o || {};
  return '<button type="button" class="icon-btn' + (o.cls ? ' ' + o.cls : '') + '"' + (o.id ? ' id="' + o.id + '"' : '') +
    ' aria-label="' + esc(label) + '" title="' + esc(label) + '"' + cAttrs(o.attrs) + '>' + icon(name) + '</button>';
}

/* Segmented control: a choice of one. o: { label (for screen readers), key (the data- attribute each
   option carries), items: [{ v, label, icon, pressed }], id, cls ('full' to fill the width), attrs }.
   Leave pressed out of every item to set it later. */
function seg(o) {
  return '<div class="seg' + (o.cls ? ' ' + o.cls : '') + '"' + (o.id ? ' id="' + o.id + '"' : '') + ' role="group" aria-label="' + esc(o.label) + '"' + cAttrs(o.attrs) + '>' +
    o.items.map(function (it) {
      return '<button type="button" data-' + o.key + '="' + esc(it.v) + '"' + (it.pressed != null ? ' aria-pressed="' + !!it.pressed + '"' : '') + cAttrs(it.attrs) + '>' +
        (it.icon || '') + it.label + '</button>';
    }).join('') + '</div>';
}

/* Switch row: label · (i) · switch, with an optional line under the label. o: { id, checked, info: [id, label],
   sub (HTML, the line under the label), after (HTML right after the label), attrs (for the switch), cls }.
   label is HTML: escape anything that comes from the user's data. */
function switchRow(label, o) {
  o = o || {};
  return '<label class="toggle-row' + (o.cls ? ' ' + o.cls : '') + '"><span class="lbl">' + label + (o.after || '') +
    (o.info ? infoBtn(o.info[0], o.info[1]) : '') + (o.sub ? '<small class="fine sub">' + o.sub + '</small>' : '') + '</span>' +
    switchBox((o.id ? ' id="' + o.id + '"' : '') + cAttrs(o.attrs) + (o.checked ? ' checked' : '')) + '</label>';
}
// The switch on its own, for a row that has more in it than a label.
function switchBox(attrs) { return '<input type="checkbox" class="switch"' + cAttrs(attrs) + '>'; }

/* Form fields. Their look (one fill, one height, our own icons) is the Fields block of app.css, and
   nothing else styles them. attrs is the control's own attributes as HTML ('id="x" value="…"') or an object.
   input(type, attrs): 'text', 'number', 'range' (a slider), 'checkbox', 'radio', 'date' or 'time'.
   A date or time shows our own field, with the value written the way Preferences says; a tap opens
   the device's picker. Set its value from code with setField(id, value), so the words follow. */
function input(type, attrs) {
  attrs = cAttrs(attrs);
  var el = '<input type="' + type + '"' + attrs + '>';
  if (type !== 'date' && type !== 'time') return el;
  var v = (/ value="([^"]*)"/.exec(attrs) || [])[1] || '';
  return '<span class="pick pick-' + type + '">' + el + '<span class="pick-t' + (v ? '' : ' none') + '" aria-hidden="true">' + pickText(type, v) + '</span>' + icon(type === 'date' ? 'calendar' : 'clock') + '</span>';
}
function pickText(type, v) {
  if (!v) return type === 'date' ? 'Pick a date' : 'Pick a time';
  if (type === 'time') { var p = v.split(':'); return fmtHM(+p[0], +p[1]); }
  var d = parseIsoDay(v);
  return d == null ? 'Pick a date' : niceDate(d);
}
// The words of a date or time field follow its value.
function pickSync(el) {
  var t = el.parentNode.querySelector('.pick-t');
  if (!t) return;
  t.textContent = pickText(el.type, el.value); t.classList.toggle('none', !el.value);
}
function setField(id, v) { var el = document.getElementById(id); el.value = v; pickSync(el); }
/* Drop-down: select('id="x"', optionsHtml). */
function select(attrs, options) { return '<select' + cAttrs(attrs) + '>' + options + '</select>'; }
/* A field: its label above its control. field('Name', input('text', 'id="x"')). label is HTML. */
function field(label, control, o) {
  o = o || {};
  return '<label class="field' + (o.cls ? ' ' + o.cls : '') + '"' + cAttrs(o.attrs) + '><span>' + label + '</span>' + control + '</label>';
}
// The same with more than one control under the label (two dates, a row of chips).
function fieldGroup(label, controls, attrs) { return '<div class="field"' + cAttrs(attrs) + '><span>' + label + '</span>' + controls + '</div>'; }
// Two dates or times on one line, with the words between them.
function pickRange(inner) { return '<span class="mr-dates">' + inner + '</span>'; }
function textarea(attrs, text) { return '<textarea' + cAttrs(attrs) + '>' + esc(text || '') + '</textarea>'; }
/* A choice with words beside it: optRow(input('radio', …) + '<span><b>Just this trip</b>…</span>'). */
function optRow(inner) { return '<label class="mr-opt">' + inner + '</label>'; }
/* The header of a sheet: a back arrow at the left when there is a page before it, the title, and Close at
   the right. o: { id (the title's), back: label, backId, backHidden, backMenu (goes to the Menu), acts (before Close) }.
   In app.html: <div data-sheet-head="Title" data-back="Back to the menu"></div>, with its other actions inside. */
function sheetHead(title, o) {
  o = o || {};
  var h = '<h2' + (o.id ? ' id="' + o.id + '"' : '') + '>' + title + '</h2>';
  return '<div class="sheet-head"><div class="head-back">' + (o.back ? iconBtn('left', o.back, { id: o.backId, attrs: (o.backMenu ? 'data-back' : '') + (o.backHidden ? ' hidden' : '') }) : '') + h + '</div>' +
    '<div class="acts">' + (o.acts || '') + iconBtn('close', 'Close', { attrs: 'data-close' }) + '</div></div>';
}
document.querySelectorAll('[data-sheet-head]').forEach(function (el) {
  var d = el.dataset;
  el.outerHTML = sheetHead(d.sheetHead, { id: d.titleId, back: d.back, backId: d.backId, backHidden: 'backHidden' in d, backMenu: !d.backId || 'backMenu' in d, acts: el.innerHTML.trim() });
});
// The date fields written in app.html become the component too.
document.querySelectorAll('input[type=date], input[type=time]').forEach(function (el) {
  var box = document.createElement('span');
  box.innerHTML = input(el.type, 'x');
  box = box.firstChild; box.replaceChild(el.cloneNode(true), box.querySelector('input'));
  el.parentNode.replaceChild(box, el);
});
['input', 'change'].forEach(function (n) { document.addEventListener(n, function (ev) { if (ev.target.closest && ev.target.closest('.pick')) pickSync(ev.target); }, true); });
document.addEventListener('click', function (ev) {
  var el = ev.target.closest && ev.target.closest('.pick') && ev.target.closest('.pick').querySelector('input');
  // Phones open their picker by themselves; a mouse click opens it from anywhere in the field.
  if (el && el.showPicker && !el.disabled && !window.matchMedia('(pointer: coarse)').matches) try { el.showPicker(); } catch (e) { /* open already */ }
});
// Typing a date with a keyboard: the browser's own digits show until you leave the field.
document.addEventListener('keydown', function (ev) {
  var p = ev.target.closest && ev.target.closest('.pick');
  if (p && /^([0-9]|Arrow(Up|Down|Left|Right)|Backspace|Delete)$/.test(ev.key)) p.classList.add('typing');
});
document.addEventListener('focusout', function (ev) { var p = ev.target.closest && ev.target.closest('.pick'); if (p) p.classList.remove('typing'); });
/* The transport picker: one drop-down, the same types in the same order everywhere.
   typeSelect('id="x"', { cur, none: 'Choose a transport', note: function (m) { return ' (guessed)'; }, only: [modes] }).
   none adds an empty first choice, so nothing is picked for you. */
var TYPE_ORDER = ['TRAIN', 'BUS', 'CAR', 'TRAM', 'SUBWAY', 'FERRY', 'CYCLING', 'WALKING', 'RUNNING', 'MOTORCYCLE', 'TAXI', 'FLYING', 'VEHICLE'];
function typeSelect(attrs, o) {
  o = o || {};
  var all = o.only || Object.keys(LABEL).filter(function (m) { return m !== 'UNKNOWN'; }).concat(o.unknown === false ? [] : ['UNKNOWN']);
  var rank = function (m) { var k = TYPE_ORDER.indexOf(m); return m === 'UNKNOWN' ? 999 : k < 0 ? 100 + all.indexOf(m) : k; };
  return select(attrs, (o.none ? '<option value="">' + o.none + '</option>' : '') + all.slice().sort(function (a, b) { return rank(a) - rank(b); }).map(function (m) {
    return '<option value="' + m + '"' + (m === o.cur ? ' selected' : '') + '>' + esc(LABEL[m] || m) + (o.note ? o.note(m) : '') + '</option>';
  }).join(''));
}

/* A question or offer inside a page, about what the page shows: a heading, a line of text and the answers.
   text is HTML (infoMore() for a longer explanation); acts are btn()s, the likeliest first.
   o: { cls: 'check' for something to check, id, attrs }. */
function notice(title, text, acts, o) {
  o = o || {};
  return '<div class="notice' + (o.cls ? ' ' + o.cls : '') + '"' + (o.id ? ' id="' + o.id + '"' : '') + cAttrs(o.attrs) + '><h4 class="place-h">' + title + '</h4><p class="fine">' + text + '</p>' +
    '<div class="btn-row u-mt-4">' + acts.join('') + '</div></div>';
}

/* The top of a trip or place page, under its name in the sheet's header: the badge, what it is (lead),
   when or where (sub), and at the right the pencil and ⋯. All HTML. */
function pageHead(o) {
  return '<div class="page-head">' + (o.badge || '') + '<div class="page-what"><p class="page-lead">' + o.lead + '</p>' + (o.sub ? '<p>' + o.sub + '</p>' : '') + '</div>' +
    (o.acts ? '<span class="page-acts">' + o.acts + '</span>' : '') + '</div>';
}
/* The two to four figures a page is about, large: [[label, value], …] (HTML). The rest goes in kvList(). */
function facts(list) {
  return '<dl class="facts">' + list.map(function (x) { return '<div><dt>' + x[0] + '</dt><dd class="num">' + x[1] + '</dd></div>'; }).join('') + '</dl>';
}
/* Details as rows, a label and its value: [[label, value], …] (HTML). */
function kvList(rows) {
  return '<dl class="kv u-mt-6">' + rows.map(function (x) { return '<div><dt>' + x[0] + '</dt><dd>' + x[1] + '</dd></div>'; }).join('') + '</dl>';
}
