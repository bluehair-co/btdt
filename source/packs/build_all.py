#!/usr/bin/env python3
"""Build the station packs listed in countries.json into a folder, with index.json listing them.

  python3 build_all.py out [NL BE ...]

With country codes (or the COUNTRIES environment variable, space or comma separated), only those are
built and the other packs already in out/ are kept. Each country's OpenStreetMap extract comes from
Geofabrik, is cut down to railways with osmium-tool, and is deleted once its pack is written.
Needs osmium-tool (apt install osmium-tool) and pyosmium (pip install osmium).
"""
import datetime
import json
import os
import subprocess
import sys

import build_pack

HERE = os.path.dirname(os.path.abspath(__file__))
FILTER = ['w/railway=rail,narrow_gauge,tram,subway,light_rail', 'nwa/railway=station,halt,tram_stop']
ROAD_FILTER = ['w/highway=motorway,motorway_link,trunk,trunk_link,primary,primary_link']


def run(*cmd):
    print('+', ' '.join(cmd), flush=True)
    subprocess.run(cmd, check=True)


def fetch(c, dest):
    # Geofabrik first, then the openstreetmap.fr extracts (the same data, names with underscores).
    urls = ['https://download.geofabrik.de/%s-latest.osm.pbf' % c['extract'],
            'https://download.openstreetmap.fr/extracts/%s-latest.osm.pbf' % c.get('mirror', c['extract'].replace('-', '_'))]
    for u in urls:
        try:
            run('curl', '-fsSL', '--retry', '4', '--retry-delay', '15', '--retry-all-errors', '-o', dest, u)
            return
        except subprocess.CalledProcessError:
            continue
    raise RuntimeError('no extract could be downloaded')


def main():
    out = sys.argv[1]
    want = [c.strip().upper() for c in (sys.argv[2:] or os.environ.get('COUNTRIES', '').replace(',', ' ').split()) if c.strip()]
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(HERE, 'countries.json'), encoding='utf-8') as f:
        countries = json.load(f)['countries']
    idx_path = os.path.join(out, 'index.json')
    index = {'v': 1, 'packs': {}}
    if os.path.exists(idx_path):
        with open(idx_path, encoding='utf-8') as f:
            index = json.load(f)
    # A country taken off the list loses its pack.
    listed = {c['cc'] for c in countries}
    for cc in list(index['packs']):
        if cc not in listed:
            index['packs'].pop(cc)
            if os.path.exists(os.path.join(out, cc + '.json.gz')):
                os.remove(os.path.join(out, cc + '.json.gz'))
    failed = []
    # A push to main only builds what is missing (a new country, new road packs); the quarterly run and a run
    # started by hand with no countries rebuild everything. ONLY_MISSING=1 asks for the first.
    only_missing = bool(os.environ.get('ONLY_MISSING')) and not want

    def have(c):
        if c['cc'] not in index['packs']:
            return False
        got = index.get('roads', {})
        if c.get('roads') is True:
            return c['cc'] in got
        if c.get('roads') == 'parts':
            return all(p['code'] in got for p in c.get('parts', []))
        return True

    def save():
        # Written after every country, so a run that is stopped part way still publishes what it built.
        index['updated'] = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
        index['attribution'] = '© OpenStreetMap contributors, ODbL 1.0'
        with open(idx_path, 'w', encoding='utf-8') as f:
            json.dump(index, f, ensure_ascii=False, indent=1, sort_keys=True)

    def roads(src, code, name, country=None):
        """The main roads of an extract (filtered from src) as roads/<code>.json.gz."""
        road = '/tmp/%s-road.osm.pbf' % code
        try:
            run('osmium', 'tags-filter', src, *ROAD_FILTER, '-o', road, '--overwrite')
            rp, rinfo = build_pack.build_roads(road, code, name, country)
            os.makedirs(os.path.join(out, 'roads'), exist_ok=True)
            rdest = os.path.join(out, 'roads', code + '.json.gz')
            build_pack.write(rp, rdest)
            rinfo.update({'bytes': os.path.getsize(rdest), 'built': rp['built']})
            index.setdefault('roads', {})[code] = rinfo
            print(code, 'roads', rinfo, flush=True)
        except Exception as e:  # its last road pack stays
            print('FAILED', code, 'roads', e, flush=True)
            failed.append(code + ' roads')
        finally:
            if os.path.exists(road):
                os.remove(road)

    for c in countries:
        cc = c['cc']
        parts = c.get('parts')
        if want and cc not in want and not any(p['code'] in want for p in parts or []):
            continue
        if only_missing and have(c):
            continue
        rail, tmp = '/tmp/%s-rail.osm.pbf' % cc, []
        try:
            if parts:
                # A big country, one part (province, state) at a time: each part's railways, merged
                # into one station pack; with "roads": "parts" each part's roads in a pack of its own.
                for p in parts:
                    pbf, prail = '/tmp/%s.osm.pbf' % p['code'], '/tmp/%s-rail.osm.pbf' % p['code']
                    tmp += [pbf, prail]
                    fetch(p, pbf)
                    run('osmium', 'tags-filter', pbf, *FILTER, '-o', prail, '--overwrite')
                    if c.get('roads') == 'parts':
                        roads(pbf, p['code'], p['name'], cc)
                    os.remove(pbf)
                run('osmium', 'merge', *['/tmp/%s-rail.osm.pbf' % p['code'] for p in parts], '-o', rail, '--overwrite')
            else:
                pbf = '/tmp/%s.osm.pbf' % cc
                tmp.append(pbf)
                fetch(c, pbf)
                run('osmium', 'tags-filter', pbf, *FILTER, '-o', rail, '--overwrite')
                # The country's main roads, in a file of their own (only for countries marked "roads").
                if c.get('roads') is True:
                    roads(pbf, cc, c['name'])
                os.remove(pbf)
            pack, info = build_pack.build(rail, cc, c['name'])
            dest = os.path.join(out, cc + '.json.gz')
            build_pack.write(pack, dest)
            info.update({'name': c['name'], 'bytes': os.path.getsize(dest), 'built': pack['built']})
            index['packs'][cc] = info
            print(cc, info, flush=True)
        except Exception as e:  # one country failing leaves the others (and its last pack) in place
            print('FAILED', cc, e, flush=True)
            failed.append(cc)
        for p in tmp + [rail]:
            if os.path.exists(p):
                os.remove(p)
        save()
    save()
    if failed:
        print('Failed:', ' '.join(failed))
        if len([f for f in failed if ' ' not in f]) == len([c for c in countries if not want or c['cc'] in want]):
            sys.exit(1)


if __name__ == '__main__':
    main()
