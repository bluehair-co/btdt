#!/usr/bin/env python3
"""Build BT•DT (Been There · Done That) into dist/: one self-contained index.html plus the PWA files.

  python3 build.py            the app, into dist/
  python3 build.py --preview  a preview of the next version, into dist-preview/ (copied to v2/ in the
                              repository): no offline mode, kept out of search, marked as a preview

The page is assembled from src/ (styles, markup, parser and app scripts) and the
place data (airports, time zones, country borders, towns) kept from v1.0.
"""
import hashlib
import json
import os
import re
import shutil
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, 'src')
DIST = os.path.join(HERE, 'dist')
V1 = os.path.join(HERE, 'place-data.html')
JS = ['core.js', 'components.js', 'data.js', 'map.js', 'insights.js', 'timeline.js', 'rules.js', 'moved.js', 'packs.js', 'snaps.js','roads.js', 'split.js', 'select.js', 'ignore.js', 'drift.js', 'drive.js', 'settings.js', 'nav.js']
BRAND = 'https://bluehair.co/brand/'
LOGOS = ['bluehair-logo-framed.svg', 'bluehair-logo-white-framed.svg']      # on light, on dark
LEAFLET = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/'


def read(name):
    with open(os.path.join(SRC, name), encoding='utf-8') as f:
        return f.read()


def brand_logo():
    """Fetch the shared BlueHair logo into static/, so a brand change arrives with the next build and the app
    itself never contacts bluehair.co. Offline, or if a file doesn't match its checksum, the copies in
    static/ stay, both of them, so light and dark never show different versions."""
    def path(name):
        return os.path.join(HERE, 'static', name)

    def get(name):
        with urllib.request.urlopen(urllib.request.Request(BRAND + name, headers={'User-Agent': 'btdt-build'}), timeout=20) as r:
            return r.read()

    try:
        want = {f['file']: f['sha256'] for f in json.loads(get('logo.json'))['files']}
        new = {name: get(name) for name in LOGOS}
        for name in LOGOS:
            if hashlib.sha256(new[name]).hexdigest() != want.get(name):
                raise ValueError(name + ' does not match its checksum in logo.json')
    except Exception as e:
        if not all(os.path.exists(path(name)) for name in LOGOS):
            raise SystemExit('BlueHair logo not fetched, and there is no saved copy: %s' % e)
        print('BlueHair logo not fetched, using the saved copies: %s' % e)
        return
    for name in LOGOS:
        old = open(path(name), 'rb').read() if os.path.exists(path(name)) else None
        if new[name] != old:
            with open(path(name), 'wb') as f:
                f.write(new[name])
            print('BlueHair logo updated from ' + BRAND + name)


def place_data():
    with open(V1, encoding='utf-8') as f:
        html = f.read()
    m = re.search(r'<script>\n// Airports with scheduled flights.*?</script>', html, re.S)
    if not m:
        raise SystemExit('Place data not found in ' + V1)
    return m.group(0)


HEAD = '''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="description" content="See everywhere you've been on a heatmap from your Google Timeline export, Garmin, Strava or any GPX, KML, GeoJSON or FIT file: trips, flights, countries and how you get around. Free, works offline, and your files never leave your device.">
<meta name="theme-color" content="#F2E8D9">
<script>/* Light or dark before the page draws, so dark mode never flashes light; applyTheme() in core.js keeps it up to date. */
(function () { var t; try { t = JSON.parse(localStorage.getItem('btdt.prefs') || '{}').theme; } catch (e) {}
if (t !== 'light' && t !== 'dark') t = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
document.documentElement.setAttribute('data-theme', t); })();</script>
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="apple-mobile-web-app-title" content="BT•DT">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="favicon.ico" sizes="16x16 32x32 48x48">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="icon" href="favicon-32.png" type="image/png" sizes="32x32">
<link rel="icon" href="favicon-96.png" type="image/png" sizes="96x96">
<link rel="apple-touch-icon" href="apple-touch-icon.png">
<title>BT•DT (Been There · Done That) · Google Timeline heatmap</title>
<link rel="canonical" href="https://bluehair-co.github.io/btdt/">
<meta name="robots" content="index, follow">
<meta name="author" content="BlueHair">
<meta property="og:type" content="website">
<meta property="og:site_name" content="BT•DT">
<meta property="og:url" content="https://bluehair-co.github.io/btdt/">
<meta property="og:title" content="BT•DT (Been There · Done That): your Google Timeline as a map">
<meta property="og:description" content="A heatmap of everywhere you've been, every trip and flight, and insights into how you get around. Your file is read on your device and never uploaded.">
<meta property="og:image" content="https://bluehair-co.github.io/btdt/og-image.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="BT•DT: been there · done that. A traveller looking over a valley of map pins.">
<meta property="og:locale" content="en_GB">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="BT•DT (Been There · Done That): your Google Timeline as a map">
<meta name="twitter:description" content="A heatmap of everywhere you've been, every trip and flight, and how you get around. Nothing is uploaded.">
<meta name="twitter:image" content="https://bluehair-co.github.io/btdt/og-image.jpg">
<meta name="twitter:image:alt" content="BT•DT: been there · done that. A traveller looking over a valley of map pins.">
<script type="application/ld+json">
{"@context": "https://schema.org", "@type": "WebApplication", "name": "BT•DT (Been There · Done That)", "alternateName": ["BTDT", "Been There Done That"], "url": "https://bluehair-co.github.io/btdt/", "description": "See everywhere you've been on a heatmap from your Google Timeline export, with trips, flights, countries visited and insights into how you travel. Runs in the browser; files are never uploaded.", "applicationCategory": "TravelApplication", "operatingSystem": "Any (web browser; installable on Android, iPhone, Mac and PC)", "browserRequirements": "Requires JavaScript", "isAccessibleForFree": true, "offers": {"@type": "Offer", "price": "0", "priceCurrency": "EUR"}, "image": "https://bluehair-co.github.io/btdt/og-image.jpg", "screenshot": "https://bluehair-co.github.io/btdt/docs/screenshots/map.webp", "license": "https://creativecommons.org/licenses/by-nc/4.0/", "creator": {"@type": "Organization", "name": "BlueHair", "url": "https://www.bluehair.co"}}
</script>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,100..900&display=swap">
<link rel="stylesheet" href="''' + LEAFLET + '''leaflet.min.css">
'''


PREVIEW_TAG = ('<a href="../" style="position:fixed;z-index:2000;right:10px;top:calc(10px + env(safe-area-inset-top,0px));'
               'padding:3px 10px;border-radius:999px;background:#FEDF02;color:#1E3A9E;border:2px solid #1E3A9E;'
               'font:600 12px/1.4 Archivo,sans-serif;text-decoration:none" title="Back to the current app">v2.0 preview</a>\n')


# The design system is the only place a look is defined. Each rule: which files, what must not be
# there, and what to use instead. A break stops the build.
PARTS = ('components.js', 'design.js', 'parser.js')
GUARD = [
    ('js', r'<(?:input|select|textarea)\b', 'a hand-made form field: use input(), select(), switchBox() or typeSelect()'),
    ('js', r'''<button\b[^>]*class="(?:btn|icon-btn(?! info-btn))\b''', 'a hand-made button: use btn() or iconBtn()'),
    ('js', r'''createElement\('(?:input|select|textarea|button)'\)''', 'a hand-made control: use the functions in components.js'),
    ('js', r'''class="(?:seg|field|toggle-row|mr-opt)[ "]''', 'a hand-made component: use seg(), field(), switchRow() or optRow()'),
    ('js', r'''#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?=['",; )])''', 'a raw colour: use a token, var(--name) or cssVar()'),
    ('js', r'''style="(?:[^"'<>]*;)?\s*(?:margin|padding|font|gap|border-radius|grid|text-align)[^"']*"''', 'a fixed inline style: use a class'),
    ('html', r'''class="sheet-head''', 'a hand-made sheet header: use <div data-sheet-head="Title">'),
    ('css', r'#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b', 'a raw colour: use a token'),
    ('css', r'rgba?\(\s*\d', 'a raw colour: use rgb(from var(--name) r g b / a)'),
    ('css', r'font-size:\s*[\d.]+px', 'a raw text size: use a --fs- token'),
]


def guard():
    """Stop the build when a colour, text size or control is hard-coded instead of taken from the design system."""
    bad = []

    def blank(m):
        return re.sub(r'[^\n]', ' ', m.group(0))

    for name in JS + ['app.css', 'app.html']:
        if name in PARTS:
            continue
        text = read(name)
        if name.endswith('.css'):
            text = re.sub(r'/\*.*?\*/', blank, text, flags=re.S)
            text = re.sub(r'url\("[^"]*"\)', blank, text)
            text = re.sub(r'--[\w-]+\s*:[^;}]*', blank, text)      # where tokens are defined
        elif name.endswith('.js'):
            text = re.sub(r'^\s*//.*$', blank, text, flags=re.M)
        kind = name.rsplit('.', 1)[1]
        for k, pattern, why in GUARD:
            if k != kind:
                continue
            for m in re.finditer(pattern, text):
                bad.append('%s:%d  %s\n    %s' % (name, text.count('\n', 0, m.start()) + 1, why, m.group(0)[:80]))
    if bad:
        raise SystemExit('Hard-coded styling, the build stops here:\n' + '\n'.join(bad))


def main():
    guard()
    brand_logo()
    preview = '--preview' in sys.argv
    dist = DIST + '-preview' if preview else DIST
    js = '\n'.join(read(n) for n in JS)
    html = (HEAD + '<style>\n' + read('app.css') + '</style>\n</head>\n<body>\n' + read('app.html') +
            place_data() + '\n<script id="parser">\n' + read('parser.js') + '</script>\n' +
            '<script src="' + LEAFLET + 'leaflet.min.js"></script>\n' +
            '<script>\n(function () {\n' + js + '\n})();\n</script>\n</body>\n</html>\n')
    if preview:
        # Same origin as the live app, so it sees the same saved trips and settings. No service worker:
        # it would share (and clear) the live app's offline caches.
        reg = "navigator.serviceWorker.register('sw.js')"
        if reg not in html:
            raise SystemExit('Service worker registration not found')
        html = html.replace(reg, 'Promise.resolve()')
        html = html.replace('<meta name="robots" content="index, follow">', '<meta name="robots" content="noindex, nofollow">')
        html = html.replace('<link rel="manifest" href="manifest.webmanifest">', '')
        html = html.replace('<title>', '<title>Preview · ', 1)
        html = html.replace('<body>\n', '<body>\n' + PREVIEW_TAG, 1)
    shutil.rmtree(dist, ignore_errors=True)     # start empty, so a file removed from static/ can't come back
    os.makedirs(dist, exist_ok=True)
    with open(os.path.join(dist, 'index.html'), 'w', encoding='utf-8') as f:
        f.write(html)
    for name in os.listdir(os.path.join(HERE, 'static')):
        src = os.path.join(HERE, 'static', name)
        if os.path.isdir(src):
            shutil.copytree(src, os.path.join(dist, name), dirs_exist_ok=True)
        elif not (preview and name in ('sw.js', 'robots.txt', 'sitemap.xml')):
            shutil.copy(src, os.path.join(dist, name))
    print('Wrote %s/index.html (%d KB)' % (os.path.basename(dist), len(html.encode('utf-8')) // 1024))
    if not preview:
        design_page(dist)


NOT_COLOUR = ('--fs-', '--sp-', '--r-', '--font-', '--space-unit', '--safe-', '--dock-', '--shadow')


def tokens():
    """The tokens of the first :root block of app.css, in order, with the group comment above them and
    the note after them, for the reference page."""
    css = read('app.css')
    block = css[css.index(':root {') + 7:]
    block = block[:block.index('\n}')]
    out, group = [], ''
    for line in block.split('\n'):
        s = line.strip()
        m = re.match(r'/\*\s*(.*?)(\*/|$)', s)
        if m and not s.startswith('--'):
            group = re.split(r'[.:(]', m.group(1))[0].strip() or group
            continue
        note = re.search(r'/\*\s*(.*?)\s*\*/', s)
        names = re.findall(r'(--[\w-]+)\s*:', s.split('/*')[0])
        for i, n in enumerate(names):
            out.append({'name': n, 'group': group, 'kind': 'other' if n.startswith(NOT_COLOUR) else 'colour',
                        'note': note.group(1) if note and i == len(names) - 1 else ''})
    return out


def design_page(dist):
    """design/index.html: the living reference page, drawn by the app's own core.js and components.js."""
    m = re.search(r"VERSION = '([^']+)'", open(os.path.join(HERE, 'static', 'sw.js'), encoding='utf-8').read())
    svg = re.findall(r'<svg width="0" height="0".*?</svg>', read('app.html'), re.S)
    head = ('<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n'
            '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
            '<meta name="robots" content="noindex, nofollow">\n<title>BT•DT design system</title>\n'
            '<link rel="icon" href="../favicon.svg" type="image/svg+xml">\n'
            + HEAD[HEAD.index('<script>/* Light or dark'):HEAD.index('<meta name="mobile-web-app-capable"')] +
            '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,100..900&display=swap">\n')
    html = (head + '<style>\n' + read('app.css') + read('design.css') + '</style>\n</head>\n<body class="ds-body">\n' + '\n'.join(svg) +
            '\n<main id="ds"></main>\n<script>\n(function () {\nvar TOKENS = ' + json.dumps(tokens(), ensure_ascii=False) +
            ';\nvar DS_VERSION = ' + json.dumps(m.group(1) if m else '') + ';\n' + read('core.js') + '\n' + read('components.js') + '\n' +
            read('design.js') + '\n})();\n</script>\n</body>\n</html>\n')
    os.makedirs(os.path.join(dist, 'design'), exist_ok=True)
    with open(os.path.join(dist, 'design', 'index.html'), 'w', encoding='utf-8') as f:
        f.write(html)
    print('Wrote %s/design/index.html (%d KB)' % (os.path.basename(dist), len(html.encode('utf-8')) // 1024))


if __name__ == '__main__':
    main()
