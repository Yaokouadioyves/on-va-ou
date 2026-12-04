"""Prépare les données de l'appli « On va où ? » (calcul d'itinéraire dans le navigateur, sans serveur).

Entrées  : otp/graph/informel-gtfs.zip, otp/graph/sotra-gtfs.zip, otp/graph/abidjan.osm.pbf,
           otp/ivory-coast-latest.osm.pbf (lieux), data/lignes2021.csv (prix 2021)
Sorties  : app/data/reseau.json (arrêts, lignes, parcours, correspondances à pied)
           app/data/lieux.json  (quartiers et lieux connus, pour la recherche)

Usage : python outils/build_reseau.py DOSSIER        (≈ 2 à 4 min ; dépendance : pyosmium)

DOSSIER contient les sources, trop lourdes pour ce dépôt (≈ 300 Mo) :
  - data/lignes2021.csv et les deux GTFS du dépôt GitLab digitaltransport/data/africa/abidjan_2,
    remis en forme dans otp/graph/informel-gtfs.zip et otp/graph/sotra-gtfs.zip ;
  - otp/graph/abidjan.osm.pbf (Grand Abidjan) et otp/ivory-coast-latest.osm.pbf (Geofabrik).
Les fichiers produits sont écrits dans DOSSIER/app/data/ : les recopier dans app/data/ de ce dépôt.
Les prix envoyés par les contributeurs ne passent pas par ici : voir outils/contributions.py.
"""
import sys, zipfile, csv, io, json, re, math, heapq, collections, time, unicodedata

BASE = sys.argv[1] if len(sys.argv) > 1 else '.'
sys.stdout.reconfigure(encoding='utf-8')
T0 = time.time()
def log(*a): print(f'[{time.time() - T0:5.0f}s]', *a, flush=True)

S, N, W, E = 5.15, 5.62, -4.30, -3.68          # Grand Abidjan
RAYON_CORRESP = 450                            # m de marche réelle max entre deux arrêts
TOL_TRACE = 8                                  # m, simplification des tracés

def load(z, name):
    with z.open(name) as f:
        return list(csv.DictReader(io.TextIOWrapper(f, encoding='utf-8-sig')))

def sec(t):
    h, m, s = t.split(':'); return int(h) * 3600 + int(m) * 60 + int(s)

def hav(a, b, c, d):
    """Distance en mètres entre (lat a, lon b) et (lat c, lon d)."""
    p = math.pi / 180
    x = (d - b) * p * math.cos((a + c) * p / 2); y = (c - a) * p
    return 6371000 * math.hypot(x, y)

# ---------------------------------------------------------------- prix 2021
PRIX = {}
for r in csv.DictReader(open(f'{BASE}/data/lignes2021.csv', encoding='utf-8-sig')):
    m = re.search(r'(\d+)$', r['line_id']); p = re.sub(r'\D', '', r['osm:charge'])
    if m and p: PRIX[m.group(1)] = int(p)

# ---------------------------------------------------------------- GTFS
def mode_de(agence, route_type):
    a = agence.lower()
    if a.startswith('gbaka'): return 'gbaka'
    if a.startswith('woro'): return 'woro'
    if route_type == '4' or a in ('stl', 'monbato', 'aqualines'): return 'bateau'
    if a == 'express': return 'express'
    if a == 'wibus': return 'wibus'
    return 'bus'

def propre(s): return ' '.join((s or '').replace('​', '').split())

stops, stop_idx = [], {}          # [nom, lat, lon]
routes, pats = [], []
for fichier in ('informel-gtfs.zip', 'sotra-gtfs.zip'):
    z = zipfile.ZipFile(f'{BASE}/otp/graph/{fichier}')
    pos = {s['stop_id']: (propre(s['stop_name']), float(s['stop_lat']), float(s['stop_lon'])) for s in load(z, 'stops.txt')}
    shapes = collections.defaultdict(list)
    for r in load(z, 'shapes.txt'):
        shapes[r['shape_id']].append((int(r['shape_pt_sequence']), float(r['shape_pt_lat']), float(r['shape_pt_lon'])))
    freqs = collections.defaultdict(list)
    for r in load(z, 'frequencies.txt'):
        freqs[r['trip_id']].append((sec(r['start_time']) // 60, sec(r['end_time']) // 60, max(1, round(int(r['headway_secs']) / 60))))
    st = collections.defaultdict(list)
    for r in load(z, 'stop_times.txt'):
        st[r['trip_id']].append((int(r['stop_sequence']), r['stop_id'], sec(r['arrival_time'])))
    trips = collections.defaultdict(list)
    for t in load(z, 'trips.txt'): trips[t['route_id']].append(t)
    for r in load(z, 'routes.txt'):
        osm = re.sub(r'\D', '', r['route_id'])
        mode = mode_de(r['agency_id'], r['route_type'])
        nom = propre(re.sub(r'^\s*(g[bk]aka|w[oô]r[oô][^:]*|taxi[^:]*)\s*:\s*', '', r['route_long_name'], flags=re.I))
        nom = re.sub(r'\s*↔\s*', ' ↔ ', nom)
        ri = len(routes)
        routes.append({'n': nom, 'c': propre(r.get('route_short_name')), 'm': mode, 'a': propre(r['agency_id']),
                       'p': PRIX.get(osm), 'o': osm})
        for t in trips[r['route_id']]:
            seq = sorted(st[t['trip_id']])
            if len(seq) < 2: continue
            t0 = seq[0][2]; ids, temps = [], []
            for _, sid, ta in seq:
                cle = (fichier, sid)
                if cle not in stop_idx:
                    stop_idx[cle] = len(stops); stops.append(list(pos[sid]))
                if ids and ids[-1] == stop_idx[cle]: continue
                ids.append(stop_idx[cle]); temps.append(ta - t0)
            # temps strictement croissants (au moins 20 s entre deux arrêts)
            for i in range(1, len(temps)):
                if temps[i] < temps[i - 1] + 20: temps[i] = temps[i - 1] + 20
            fr = sorted(freqs[t['trip_id']]); fus = []
            for a, b, h in fr:
                if fus and fus[-1][1] == a and fus[-1][2] == h: fus[-1][1] = b
                else: fus.append([a, b, h])
            tr = [(la, lo) for _, la, lo in sorted(shapes.get(t.get('shape_id'), []))]
            pats.append({'r': ri, 'h': propre(t.get('trip_headsign')), 's': ids, 't': temps, 'f': fus, '_trace': tr})
log(len(stops), 'arrêts,', len(routes), 'lignes,', len(pats), 'parcours ; prix connus :', sum(1 for r in routes if r['p']))

# ---------------------------------------------------------------- tracés : ancrage des arrêts + simplification
def projeter(p, a, b):
    """Projection de p sur le segment ab (repère local en mètres) → (distance, point)."""
    k = math.cos(p[0] * math.pi / 180)
    ax, ay = (a[1] - p[1]) * k, a[0] - p[0]; bx, by = (b[1] - p[1]) * k, b[0] - p[0]
    dx, dy = bx - ax, by - ay; d2 = dx * dx + dy * dy
    u = 0 if d2 == 0 else max(0, min(1, -(ax * dx + ay * dy) / d2))
    q = (a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u)
    return hav(p[0], p[1], q[0], q[1]), q, u

def simplifier(pts, tol):
    """Douglas-Peucker (itératif)."""
    if len(pts) < 3: return pts
    garde = [False] * len(pts); garde[0] = garde[-1] = True; pile = [(0, len(pts) - 1)]
    while pile:
        i, j = pile.pop(); dmax, k = 0, -1
        for m in range(i + 1, j):
            d = projeter(pts[m], pts[i], pts[j])[0]
            if d > dmax: dmax, k = d, m
        if dmax > tol: garde[k] = True; pile += [(i, k), (k, j)]
    return [p for p, g in zip(pts, garde) if g]

def encoder(pts):
    """Polyline Google, précision 1e5."""
    out = []; pl = po = 0
    for la, lo in pts:
        for v, prev in ((round(la * 1e5), pl), (round(lo * 1e5), po)):
            d = v - prev; d = ~(d << 1) if d < 0 else d << 1
            while d >= 0x20: out.append(chr((0x20 | (d & 0x1f)) + 63)); d >>= 5
            out.append(chr(d + 63))
        pl, po = round(la * 1e5), round(lo * 1e5)
    return ''.join(out)

ecarts = []
for p in pats:
    tr = p.pop('_trace'); arr = [(stops[i][1], stops[i][2]) for i in p['s']]
    if len(tr) < 2:
        p['g'] = encoder(arr); p['k'] = list(range(len(arr))); continue
    morceaux, debut, ancre = [], 0, None       # debut = indice du segment à partir duquel chercher
    for n, a in enumerate(arr):
        best = (1e18, None, debut, 0)
        for i in range(debut, len(tr) - 1):
            d, q, u = projeter(a, tr[i], tr[i + 1])
            if d < best[0] - 1e-9: best = (d, q, i, u)
            if best[0] < 15 and i > best[2] + 40: break      # assez près : inutile de parcourir toute la ligne
        d, q, i, u = best
        ecarts.append(d)
        if d > 250: q = a                                    # tracé incohérent : passer par l'arrêt lui-même
        if n > 0:
            seg = [ancre] + tr[debut_pts:i + 1] + [q] if i + 1 > debut_pts else [ancre, q]
            morceaux.append(simplifier(seg, TOL_TRACE))
        ancre, debut, debut_pts = q, i, i + 1
    pts, k = [morceaux[0][0]] if morceaux else [arr[0]], [0]
    for m in morceaux:
        pts += m[1:]; k.append(len(pts) - 1)
    p['g'] = encoder(pts); p['k'] = k
ecarts.sort()
log('tracés ancrés ; écart arrêt-tracé médian %.0f m, 95e centile %.0f m, max %.0f m' % (ecarts[len(ecarts) // 2], ecarts[int(len(ecarts) * .95)], ecarts[-1]))

# ---------------------------------------------------------------- graphe piéton OSM
import osmium
EXCLUS = {'motorway', 'motorway_link', 'construction', 'proposed', 'raceway', 'abandoned', 'platform'}
class Voies(osmium.SimpleHandler):
    def __init__(self):
        super().__init__(); self.pos = {}; self.adj = collections.defaultdict(list)
    def way(self, w):
        h = w.tags.get('highway')
        if not h or h in EXCLUS or w.tags.get('foot') == 'no' or w.tags.get('access') in ('no', 'private'): return
        prec = None
        for n in w.nodes:
            if not n.location.valid(): prec = None; continue
            la, lo = n.location.lat, n.location.lon
            if not (S <= la <= N and W <= lo <= E): prec = None; continue
            self.pos[n.ref] = (la, lo)
            if prec is not None:
                d = hav(self.pos[prec][0], self.pos[prec][1], la, lo)
                self.adj[prec].append((n.ref, d)); self.adj[n.ref].append((prec, d))
            prec = n.ref
v = Voies(); v.apply_file(f'{BASE}/otp/graph/abidjan.osm.pbf', locations=True, idx='flex_mem')
log('graphe piéton :', len(v.pos), 'nœuds')

CASE = 0.002                                   # ≈ 220 m
def case(la, lo): return (int(la / CASE), int(lo / CASE))
grille = collections.defaultdict(list)
for ref, (la, lo) in v.pos.items(): grille[case(la, lo)].append(ref)

def accrocher(la, lo, rmax=200):
    cx, cy = case(la, lo); best = (rmax, None)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for ref in grille.get((cx + dx, cy + dy), ()):
                d = hav(la, lo, *v.pos[ref])
                if d < best[0]: best = (d, ref)
    return best

accroche = [accrocher(s[1], s[2]) for s in stops]
log('arrêts non accrochés au réseau piéton :', sum(1 for a in accroche if a[1] is None))
par_noeud = collections.defaultdict(list)
for i, (d, ref) in enumerate(accroche):
    if ref is not None: par_noeud[ref].append((i, d))
gr_stops = collections.defaultdict(list)
for i, s in enumerate(stops): gr_stops[case(s[1], s[2])].append(i)

corresp = []                                   # par arrêt : [(autre, mètres)]
for i, s in enumerate(stops):
    d0, ref = accroche[i]; trouve = {}
    if ref is not None:
        dist = {ref: d0}; tas = [(d0, ref)]
        while tas:
            d, n = heapq.heappop(tas)
            if d > dist.get(n, 1e18): continue
            for j, dj in par_noeud.get(n, ()):
                if j != i and d + dj <= RAYON_CORRESP and d + dj < trouve.get(j, 1e18): trouve[j] = d + dj
            for m, w in v.adj[n]:
                nd = d + w
                if nd <= RAYON_CORRESP and nd < dist.get(m, 1e18): dist[m] = nd; heapq.heappush(tas, (nd, m))
    # secours : arrêts très proches à vol d'oiseau (même carrefour) ou arrêt hors réseau piéton
    cx, cy = case(s[1], s[2]); r = 1 if ref is not None else 2
    for dx in range(-r, r + 1):
        for dy in range(-r, r + 1):
            for j in gr_stops.get((cx + dx, cy + dy), ()):
                if j == i: continue
                d = hav(s[1], s[2], stops[j][1], stops[j][2])
                if d <= 60 or (ref is None or accroche[j][1] is None) and d <= 300:
                    trouve[j] = min(trouve.get(j, 1e18), d * 1.3 + 5)
    corresp.append(sorted((j, round(d)) for j, d in trouve.items()))
    if i % 1500 == 0 and i: log('  correspondances', i, '/', len(stops))
nb = sum(len(c) for c in corresp)
log('correspondances à pied :', nb, '(%.1f par arrêt)' % (nb / len(stops)))
del v, grille

# ---------------------------------------------------------------- lieux (recherche)
TYPES = {
    ('place', 'suburb'): 'quartier', ('place', 'quarter'): 'quartier', ('place', 'neighbourhood'): 'quartier',
    ('place', 'town'): 'ville', ('place', 'city'): 'ville', ('place', 'village'): 'village', ('place', 'hamlet'): 'village',
    ('amenity', 'hospital'): 'hôpital', ('amenity', 'clinic'): 'clinique', ('amenity', 'university'): 'université',
    ('amenity', 'college'): 'école supérieure', ('amenity', 'marketplace'): 'marché', ('amenity', 'townhall'): 'mairie',
    ('amenity', 'bus_station'): 'gare routière', ('amenity', 'ferry_terminal'): 'gare lagunaire', ('amenity', 'police'): 'police',
    ('amenity', 'courthouse'): 'tribunal', ('amenity', 'embassy'): 'ambassade', ('amenity', 'cinema'): 'cinéma',
    ('amenity', 'school'): 'école', ('amenity', 'bank'): 'banque', ('amenity', 'pharmacy'): 'pharmacie',
    ('amenity', 'place_of_worship'): 'lieu de culte', ('amenity', 'fuel'): 'station-service',
    ('shop', 'mall'): 'centre commercial', ('shop', 'supermarket'): 'supermarché', ('tourism', 'hotel'): 'hôtel',
    ('tourism', 'museum'): 'musée', ('tourism', 'attraction'): 'site', ('leisure', 'stadium'): 'stade', ('leisure', 'park'): 'parc',
    ('aeroway', 'aerodrome'): 'aéroport', ('aeroway', 'terminal'): 'aéroport', ('office', 'government'): 'administration',
    ('office', 'diplomatic'): 'ambassade', ('railway', 'station'): 'gare', ('building', 'government'): 'administration',
}
CLES = sorted({k for k, _ in TYPES})
class Lieux(osmium.SimpleHandler):
    def __init__(self): super().__init__(); self.l = []
    def _type(self, t):
        if 'name' not in t: return None
        for k in CLES:
            x = TYPES.get((k, t.get(k)))
            if x: return x
    def node(self, n):
        if not n.location.valid(): return
        la, lo = n.location.lat, n.location.lon
        if not (S <= la <= N and W <= lo <= E): return
        x = self._type(n.tags)
        if x: self.l.append((propre(n.tags['name']), x, la, lo))
    def way(self, w):
        x = self._type(w.tags)
        if not x: return
        pts = [(n.location.lat, n.location.lon) for n in w.nodes if n.location.valid()]
        if not pts: return
        la = sum(p[0] for p in pts) / len(pts); lo = sum(p[1] for p in pts) / len(pts)
        if S <= la <= N and W <= lo <= E: self.l.append((propre(w.tags['name']), x, la, lo))
lieux = []
import os
CACHE = f'{BASE}/app/data/lieux.json'
try:
    if os.path.exists(CACHE) and '--lieux' not in sys.argv:
        lieux = json.load(open(CACHE, encoding='utf-8')); log('lieux repris du fichier existant (ajouter --lieux pour les recalculer) :', len(lieux))
        raise StopIteration
    h = Lieux(); h.apply_file(f'{BASE}/otp/ivory-coast-latest.osm.pbf', locations=True, idx='flex_mem')
    vus = set()
    for nom, x, la, lo in sorted(h.l):
        cle = (nom.lower(), round(la, 3), round(lo, 3))
        if len(nom) < 3 or cle in vus: continue
        vus.add(cle); lieux.append([nom, x, round(la, 5), round(lo, 5)])
    log('lieux :', len(lieux), collections.Counter(l[1] for l in lieux).most_common(8))
except StopIteration:
    pass
except Exception as e:
    log('lieux ignorés :', e)

# ---------------------------------------------------------------- écriture
ci, cj, cd = [0], [], []
for c in corresp:
    for j, d in c: cj.append(j); cd.append(d)
    ci.append(len(cj))
reseau = {
    'meta': {'genere': time.strftime('%Y-%m-%d'), 'arrets': len(stops), 'lignes': len(routes), 'parcours': len(pats),
             'sources': 'Informel 2023 : eWarren / DigitalTransport4Africa (CC BY-NC). Bus et bateaux 2021 : Jungle Bus, Systra, '
                        'OpenStreetMap Côte d\'Ivoire (ODbL). Prix relevés en 2021.'},
    'sn': [s[0] for s in stops],
    'sa': [round(s[1] * 1e5) for s in stops],
    'so': [round(s[2] * 1e5) for s in stops],
    'routes': routes, 'pats': pats, 'ci': ci, 'cj': cj, 'cd': cd,
}
with open(f'{BASE}/app/data/reseau.json', 'w', encoding='utf-8') as f:
    json.dump(reseau, f, ensure_ascii=False, separators=(',', ':'))
with open(f'{BASE}/app/data/lieux.json', 'w', encoding='utf-8') as f:
    json.dump(lieux, f, ensure_ascii=False, separators=(',', ':'))
log('écrit : reseau.json %.0f Ko, lieux.json %.0f Ko' % (os.path.getsize(f'{BASE}/app/data/reseau.json') / 1024,
                                                        os.path.getsize(f'{BASE}/app/data/lieux.json') / 1024))
