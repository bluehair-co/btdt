/* The design system reference page (design/index.html, built by build.py). It runs the app's own
   core.js and components.js, so every example here is the real component, drawn by the same code
   the app uses: if it looks wrong here, it looks wrong in the app. TOKENS is written in by build.py
   from the token block at the top of app.css. */
(function () {
  var page = document.getElementById('ds');
  var css = function (n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); };
  function sec(id, title, lead, body) {
    return '<section class="ds-sec paper" id="' + id + '"><h2>' + title + '</h2>' + (lead ? '<p class="ds-lead">' + lead + '</p>' : '') + body + '</section>';
  }
  function code(s) { return '<code>' + esc(s) + '</code>'; }
  function example(name, fn, when, html) {
    return '<div class="ds-comp"><div class="ds-comp-h"><h3>' + name + '</h3>' + code(fn) + '</div><p class="fine">' + when + '</p><div class="ds-ex">' + html + '</div></div>';
  }

  // ---------- tokens ----------
  function tokensOf(prefix) { return TOKENS.filter(function (t) { return t.name.indexOf(prefix) === 0; }); }
  var colours = TOKENS.filter(function (t) { return t.kind === 'colour'; });
  var byGroup = [];
  colours.forEach(function (t) {
    var g = byGroup[byGroup.length - 1];
    if (!g || g.title !== t.group) byGroup.push(g = { title: t.group, items: [] });
    g.items.push(t);
  });
  var colourHtml = byGroup.map(function (g) {
    return '<h3 class="ds-gh">' + esc(g.title) + '</h3><div class="ds-swatches">' + g.items.map(function (t) {
      return '<div class="ds-sw"><i style="background:var(' + t.name + ')"></i><b>' + t.name + '</b><span class="num" data-val="' + t.name + '"></span>' +
        (t.note ? '<small class="fine">' + esc(t.note) + '</small>' : '') + '</div>';
    }).join('') + '</div>';
  }).join('');

  var typeHtml = tokensOf('--fs-').map(function (t) {
    return '<div class="ds-type"><span style="font-size:var(' + t.name + ')">Been there, done that</span><b>' + t.name + '</b><span class="num" data-val="' + t.name + '"></span>' +
      (t.note ? '<small class="fine">' + esc(t.note) + '</small>' : '') + '</div>';
  }).join('');
  var spaceHtml = tokensOf('--sp-').map(function (t) {
    return '<div class="ds-space"><i style="width:var(' + t.name + ')"></i><b>' + t.name + '</b><span class="num" data-val="' + t.name + '"></span></div>';
  }).join('');
  var cornerHtml = tokensOf('--r-').map(function (t) {
    return '<div class="ds-corner"><i style="border-radius:var(' + t.name + ')"></i><b>' + t.name + '</b><span class="num" data-val="' + t.name + '"></span>' +
      (t.note ? '<small class="fine">' + esc(t.note) + '</small>' : '') + '</div>';
  }).join('');

  // ---------- components ----------
  var modes = ['CAR', 'FLYING', 'TRAIN', 'WALKING', 'CYCLING', 'FERRY', 'OTHER', 'UNKNOWN'];
  var comps = [
    example('Button', "btn(label, { kind, icon, href })", 'One filled button per sheet or dialog, at most one outline button beside it; the rest go in the ⋯ menu. Quiet buttons for small secondary actions.',
      btn('Save', { kind: 'primary' }) + btn('Show on the map', { icon: 'fit' }) + btn('Delete', { kind: 'danger' }) + btn('Undo', { kind: 'quiet' }) + btn('Not available', { disabled: true })),
    example('Icon button', "iconBtn(icon, label)", 'A round button with only an icon, for fixed controls: close, back, the Menu. Always has a label for screen readers.',
      iconBtn('close', 'Close') + iconBtn('left', 'Back') + iconBtn('menu', 'Menu') + iconBtn('filter', 'Filters')),
    example('(i) button', "infoBtn(id, label) + infoBox(id, html) · infoHead() · infoMore()", 'Every long explanation sits behind an (i), never as running text.',
      infoHead('h4', '', 'Heart rate', 'Zones are worked out from your maximum heart rate, which you can set in Preferences.', 'About heart rate')),
    example('Segmented control', "seg({ label, key, items })", 'A choice of one. Never switches that turn each other off. The chosen option is stamped in yellow.',
      seg({ label: 'Theme', key: 'v', cls: 'full', items: [{ v: 'a', label: 'System', pressed: true }, { v: 'b', label: 'Light', pressed: false }, { v: 'c', label: 'Dark', pressed: false }] })),
    example('Switch row', "switchRow(label, { id, info, sub, checked })", 'Label · (i) · switch, with a status line underneath that stays in view.',
      '<div class="ds-stack">' + switchRow('Show the heatmap', { checked: true, info: ['dsHeatInfo', 'About the heatmap'] }) + infoBox('dsHeatInfo', 'Where you spent the most time, printed in the three inks.') + switchRow('Both ways', { sub: 'Also the trips back.' }) + '</div>'),
    example('Fields', "field(label, input(type, attrs)) · select(attrs, options) · setField(id, value)", 'One fill, one height, our own icons. A date or time shows our field, written the way Preferences says; a tap opens the device’s picker.',
      '<div class="ds-stack mr-form">' + field('Name', input('text', 'placeholder="e.g. Train to work"')) + field('Maximum heart rate', input('number', 'value="190"')) + field('Kind', select('', '<option>Bike</option><option>Cargo bike</option>')) +
      '<div class="field"><span>Period</span><span class="mr-dates">' + input('date', 'value="2026-11-17" aria-label="From"') + ' to ' + input('date', 'aria-label="To"') + '</span></div>' +
      '<div class="field"><span>Leaving between</span><span class="mr-dates">' + input('time', 'value="07:30" aria-label="Earliest"') + ' and ' + input('time', 'aria-label="Latest"') + '</span></div>' +
      field('Dot size', input('range', 'min="0" max="100" value="40"')) + '</div>'),
    example('Transport picker', "typeSelect(attrs, { cur, none, note })", 'The same types in the same order everywhere. With none, nothing is picked for you and the main button waits.',
      '<div class="ds-stack">' + field('New transport', typeSelect('', { none: 'Choose a transport' })) + '</div>'),
    example('Choice with words', "optRow(input('radio', …) + '<span>…</span>')", 'A choice of one that needs a line of explanation, or a tick box with one.',
      '<div class="ds-stack mr-form">' + optRow(input('radio', 'name="dsOpt" checked') + '<span><b>Just this trip</b><small class="fine">Saved as a trip edit.</small></span>') + optRow(input('radio', 'name="dsOpt"') + '<span><b>Every trip in a period</b></span>') + optRow(input('checkbox', 'checked') + '<span><b>Both ways</b></span>') + '</div>'),
    example('Sheet header', "sheetHead(title, { back, acts })", 'Back at the left when there is a page before it, the title, and Close at the right. In app.html it is written as a data-sheet-head element.',
      '<div class="ds-stack">' + sheetHead('Preferences', { back: 'Back to the menu' }) + '</div>'),
    example('Dialog', "mrAsk({ title, text, info, extra, buttons })", 'Attached to the bottom on a phone with full-width buttons, centred on a wide screen with the main button at the right. Cancel leaves a form, Not now declines an offer, Close ends something you only read.',
      btn('Show a dialog', { attrs: { 'data-ds': 'dialog' } })),
    example('Chip', "chipBtn(label, { pressed, lead, n, sub })", 'Filters and picks. Selection is a shape (a yellow check), not only a colour; a chip that clears a filter ends in ✕.',
      '<div class="chips">' + chipBtn('Road', { pressed: true, lead: chipDot('var(--m-road)'), n: 129 }) + chipBtn('Cycling', { pressed: false, lead: chipDot('var(--m-bike)'), n: 1936 }) +
      chipBtn('Public transport', { pressed: 'mixed', lead: chipDot('var(--m-transit)'), n: 399 }) + chipBtn('Netherlands', { pressed: true, lead: flag('NL', true) }) + chipBtn('2026', { cls: 'on-chip' }) + '</div>'),
    example('Badge', "badgeHtml(colour, icon) · badge(mode)", 'Every transport and place badge: round, ringed in ink, the icon in --badge-ink.',
      '<div class="ds-row">' + modes.map(function (m) { return badgeHtml(modeColor(m), m) + badgeHtml(modeColor(m), m, true); }).join('') + '</div>'),
    example('⋯ menu', "moreMenu(items, label)", 'The less-used actions of a sheet, so each sheet keeps one main action.',
      btn('Edit this place…', { kind: 'primary', icon: 'edit' }) + moreMenu([moreItem('', 'pin', 'Open in Google Maps'), moreItem('', 'edit', 'This place moved…')], 'More for this place')),
    example('Prompt bar', "promptBar(id, { icon, title, text, acts })", 'Anything that floats over the app with a short message and a few buttons. Tap to show it.',
      btn('Show a prompt bar', { attrs: { 'data-ds': 'prompt' } })),
    example('Spin pill', "working(text, fn) · saving(fn) · spinPill(id, text, frac)", 'The one spinner. Every action that saves or works shows it at once; downloads add a progress bar.',
      btn('Show the spin pill', { attrs: { 'data-ds': 'pill' } })),
    example('Spinner in a row', "spinLine(text)", 'When only one row or dialog waits and everything else can be used.',
      spinLine('Syncing…')),
    example('Top of a page', "pageHead({ badge, lead, sub, acts }) · facts([[label, value]]) · kvList(rows)", 'A trip, place, route or gear page: its name is in the sheet header, then what it is, the figures it is about, its map and the details.',
      '<div class="ds-stack">' + pageHead({ badge: badgeHtml(modeColor('TRAIN'), 'TRAIN'), lead: 'Train', sub: 'Friday 13 March 2026 · 08:12–08:49' }) + facts([['Distance', '41 km'], ['Duration', '37 min'], ['Average speed', '66 km/h']]) + kvList([['From', 'Amsterdam'], ['To', 'Utrecht']]) + '</div>'),
    example('Notice in a page', "notice(title, text, [btn(…)], { cls: 'check' })", 'A question or offer about what the page shows. Never a dialog for something that can wait.',
      notice('Draw this trip along the railway?', 'Download the station pack (Belgium, 1.2 MB) to see your train trips on the tracks.', [btn('Download', { kind: 'primary' }), btn('Not now', { kind: 'quiet' })]) +
      notice('Is this the right transport?', 'Guessed: car, but not for sure. It may have been bus.', [btn('Car is right', { kind: 'primary' }), btn('It was bus')], { cls: 'check' })),
    example('Message', "toast(text, [label, fn]) · toastUndo(text)", 'What just happened, in a few words. After a change to your edits it carries Undo; when it is about a screen, a button that opens it.',
      '<div class="toast ds-toast"><span>Trip hidden</span>' + btn('Undo', { cls: 'toast-act' }) + '</div>'),
    example('Paper', 'class="paper"', 'Everything that floats over the app is a sheet of paper: a slight tilt, the pink block behind it and the ink outline, each a little off register, new each time it appears.',
      '<div class="paper ds-paper"><b>A slip of paper</b><p class="fine">Give a panel the class paper and nothing else: no border, background or shadow of its own.</p></div>' +
      '<div class="ds-row">' + btn('Draw it again', { attrs: { 'data-ds': 'paper' } }) + '</div>')
  ];

  var themeSeg = seg({ id: 'dsTheme', label: 'Theme', key: 'th', items: [{ v: 'light', label: 'Light', icon: icon('sun') }, { v: 'dark', label: 'Dark', icon: icon('moon') }] });
  page.innerHTML =
    '<header class="ds-head"><div><h1>BT•DT design system</h1><p class="fine">Drawn live by the app’s own code (' + esc(DS_VERSION) + '), so it is always up to date. The rules: docs/design-rules.md.</p></div>' + themeSeg + '</header>' +
    '<nav class="ds-nav">' + [['colours', 'Colours'], ['type', 'Text'], ['space', 'Spacing'], ['corners', 'Corners'], ['components', 'Components']].map(function (x) { return '<a href="#' + x[0] + '">' + x[1] + '</a>'; }).join('') + '</nav>' +
    sec('colours', 'Colours', 'Primitives are the inks and papers and never change. Roles say what a colour is for and switch with the theme; components use roles. Yellow means selected and nothing else.', colourHtml) +
    sec('type', 'Text', 'One family, Archivo. Sizes are named by job; 12 px is the floor. Phones get one or two pixels more.', typeHtml) +
    sec('space', 'Spacing', 'Every gap is a number of 2 px steps (--space-unit).', '<div class="ds-spaces">' + spaceHtml + '</div>') +
    sec('corners', 'Corners', 'Paper has 4 px corners. The panel roundings marked v1 are left from the old look.', '<div class="ds-corners">' + cornerHtml + '</div>') +
    sec('components', 'Components', 'Build every piece with its function, never by hand.', comps.join(''));

  function values() {
    page.querySelectorAll('[data-val]').forEach(function (el) {
      var n = el.getAttribute('data-val'), v = css(n), bar = el.parentNode.querySelector('.ds-space i');
      el.textContent = bar ? bar.getBoundingClientRect().width + 'px' : v;
    });
    var t = document.documentElement.getAttribute('data-theme');
    page.querySelectorAll('#dsTheme button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.th === t); });
  }
  values();
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.th) { document.documentElement.setAttribute('data-theme', b.dataset.th); values(); return; }
    if (b.classList.contains('info-btn')) {
      var box = document.getElementById(b.getAttribute('aria-controls'));
      if (box) { box.hidden = !box.hidden; b.setAttribute('aria-expanded', !box.hidden); }
      return;
    }
    if (b.closest('.seg') && b.closest('#dsTheme') === null) { b.parentNode.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); return; }
    if (b.classList.contains('chip') && b.hasAttribute('aria-pressed')) { b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'); return; }
    if (b.dataset.ds === 'dialog') {
      var dl = document.createElement('dialog');
      dl.className = 'mr-dlg paper';
      dl.innerHTML = '<div class="mr-dlg-body"><h2>Rename this trip</h2>' + field('Name', input('text', '')) + '<div class="mr-dlg-btns">' + btn('Save', { kind: 'primary' }) + btn('Cancel', { kind: 'quiet' }) + '</div></div>';
      dl.querySelectorAll('button').forEach(function (x) { x.addEventListener('click', function (e) { e.stopPropagation(); dl.close(); dl.remove(); }); });
      document.body.appendChild(dl); dl.showModal(); return;
    }
    if (b.dataset.ds === 'paper') { page.querySelectorAll('.ds-paper').forEach(paperize); return; }
    if (b.dataset.ds === 'pill') { spinPill('dsPill', 'Working on it…', 0.4); setTimeout(function () { spinPill('dsPill', null); }, 2500); return; }
    if (b.dataset.ds === 'prompt') {
      promptBar('dsPrompt', { icon: 'pinOff', title: 'Ignore GPS points', text: 'Draw round the points to leave out.', acts: [['Cancel', 'quiet', 'cancel'], ['Save', 'primary', 'save']],
        on: function () { document.getElementById('dsPrompt').hidden = true; } });
    }
  });
  page.querySelectorAll('input.switch').forEach(function (s) { s.addEventListener('change', function () {}); });
})();
