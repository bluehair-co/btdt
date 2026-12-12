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
    '<input type="checkbox" class="switch"' + (o.id ? ' id="' + o.id + '"' : '') + cAttrs(o.attrs) + (o.checked ? ' checked' : '') + '></label>';
}
