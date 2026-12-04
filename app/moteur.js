// Moteur d'itinéraire « On va où ? » — tourne dans le navigateur (et dans Node pour les tests).
// Principe : RAPTOR par tours (1 tour = 1 véhicule de plus), sur des lignes décrites par leur fréquence.
// L'attente à un arrêt est estimée à la moitié de l'intervalle entre deux véhicules.

const INF = Infinity;
const VITESSE_MARCHE = 1.15;      // m/s (≈ 4,1 km/h)
const DETOUR = 1.3;               // vol d'oiseau → distance à pied, pour rejoindre le premier et quitter le dernier arrêt
const RAYON_ACCES = 900;          // m de marche pour rejoindre un arrêt
const RAYON_ACCES_MAX = 2500;     // si presque rien autour

export const PROFILS = {
  equilibre:  { marche: 2.0, attente: 1.0, montee: 300, prix: 0.6 },
  rapide:     { marche: 1.3, attente: 1.0, montee: 60,  prix: 0 },
  economique: { marche: 1.5, attente: 1.0, montee: 120, prix: 3.0 },
  peuMarche:  { marche: 5.0, attente: 1.0, montee: 240, prix: 0.3 },
};

export function distance(la1, lo1, la2, lo2) {
  const p = Math.PI / 180;
  const x = (lo2 - lo1) * p * Math.cos((la1 + la2) * p / 2), y = (la2 - la1) * p;
  return 6371000 * Math.hypot(x, y);
}

export function decoderTrace(s) {
  const pts = []; let i = 0, la = 0, lo = 0;
  while (i < s.length) {
    for (let c = 0; c < 2; c++) {
      let r = 0, d = 0, b;
      do { b = s.charCodeAt(i++) - 63; r |= (b & 0x1f) << d; d += 5; } while (b >= 0x20);
      const v = (r & 1) ? ~(r >> 1) : (r >> 1);
      if (c === 0) la += v; else lo += v;
    }
    pts.push([la / 1e5, lo / 1e5]);
  }
  return pts;
}

export class Reseau {
  constructor(d) {
    this.meta = d.meta;
    this.noms = d.sn;
    const n = this.n = d.sn.length;
    this.lat = new Float64Array(n); this.lon = new Float64Array(n);
    for (let i = 0; i < n; i++) { this.lat[i] = d.sa[i] / 1e5; this.lon[i] = d.so[i] / 1e5; }
    this.routes = d.routes; this.pats = d.pats;
    this.ci = d.ci; this.cj = d.cj; this.cd = d.cd;
    this.prixPerso = {};
    // parcours passant par chaque arrêt
    this.parArret = Array.from({ length: n }, () => []);
    this.pats.forEach((p, k) => p.s.forEach((s, i) => this.parArret[s].push([k, i])));
    // prix médian par mode : sert seulement à comparer les trajets quand le prix d'une ligne est inconnu
    const parMode = {};
    for (const r of this.routes) if (r.p) (parMode[r.m] ||= []).push(r.p);
    this.prixMedian = {};
    for (const m in parMode) { const a = parMode[m].sort((x, y) => x - y); this.prixMedian[m] = a[a.length >> 1]; }
    // grille spatiale
    this.pas = 0.005; this.grille = new Map();
    for (let i = 0; i < n; i++) {
      const c = this._case(this.lat[i], this.lon[i]);
      if (!this.grille.has(c)) this.grille.set(c, []);
      this.grille.get(c).push(i);
    }
  }

  _case(la, lo) { return Math.floor(la / this.pas) * 100000 + Math.floor(lo / this.pas); }

  /** Arrêts à moins de r mètres (vol d'oiseau), triés du plus proche au plus loin. */
  proches(la, lo, r) {
    const k = Math.ceil(r / 500), a = Math.floor(la / this.pas), b = Math.floor(lo / this.pas), out = [];
    for (let i = a - k; i <= a + k; i++) for (let j = b - k; j <= b + k; j++) {
      const l = this.grille.get(i * 100000 + j); if (!l) continue;
      for (const s of l) { const m = distance(la, lo, this.lat[s], this.lon[s]); if (m <= r) out.push({ s, m }); }
    }
    return out.sort((x, y) => x.m - y.m);
  }

  /** Prix d'une ligne : celui corrigé sur cet appareil, sinon celui relevé par les contributeurs, sinon celui de 2021. */
  prixLigne(r) { const x = this.prixPerso[r.o] ?? this.prixContrib?.[r.o]?.p; return x != null ? x : r.p; }
  _prixEstime(r) { return this.prixLigne(r) ?? this.prixMedian[r.m] ?? 300; }

  /** Intervalle (min) en vigueur à l'heure t (secondes), ou null si la ligne ne roule pas. */
  intervalle(p, t) {
    const m = t / 60;
    for (const f of p.f) if (m < f[1]) return f[0] <= m ? { h: f[2], debut: 0 } : { h: f[2], debut: (f[0] - m) * 60 };
    return null;
  }

  _attente(p, t) {
    const x = this.intervalle(p, t);
    if (!x || x.debut > 3600) return -1;
    return x.debut + x.h * 30;      // moitié de l'intervalle
  }

  _acces(pt) {
    let l = this.proches(pt.lat, pt.lon, RAYON_ACCES / DETOUR);
    if (l.length < 4) l = this.proches(pt.lat, pt.lon, RAYON_ACCES_MAX / DETOUR).slice(0, 8);
    return l.map(x => ({ s: x.s, m: Math.round(x.m * DETOUR) }));
  }

  /**
   * Cherche des itinéraires. o et d : {lat, lon, nom}. heure : secondes depuis minuit.
   * Renvoie { itineraires: [...], raison } (raison renseignée s'il n'y a rien).
   */
  chercher(o, d, heure, opts = {}) {
    const acces = this._acces(o), sorties = this._acces(d);
    const directM = Math.round(distance(o.lat, o.lon, d.lat, d.lon) * DETOUR);
    const cand = new Map();
    for (const nom of opts.profils || Object.keys(PROFILS)) {
      for (const it of this._profil(o, d, heure, acces, sorties, PROFILS[nom], opts.maxVehicules || 4)) {
        // deux trajets qui montent et descendent aux mêmes arrêts sont le même trajet (les lignes parallèles sont dans « aussi »)
        const cle = it.etapes.filter(e => e.type === 'trajet').map(e => e.de.arret + '-' + e.a.arret).join('>');
        const prec = cand.get(cle);
        if (!prec || it.score < prec.score) cand.set(cle, it);
      }
    }
    let liste = [...cand.values()];
    if (directM <= 3000) {
      liste = liste.filter(i => i.marche < directM * 0.9);      // inutile de prendre un véhicule pour marcher autant
      liste.push(this._aPied(o, d, heure, directM));
    }
    if (!liste.length) {
      const h = heure / 3600;
      return { itineraires: [], raison: !acces.length ? 'depart' : !sorties.length ? 'arrivee' : (h < 4.5 || h >= 21.5) ? 'heure' : 'aucun' };
    }
    liste.sort((a, b) => a.score - b.score);
    const rapide = liste.reduce((a, b) => b.duree < a.duree ? b : a);
    const avecVehicule = liste.filter(i => i.vehicules > 0);
    const moinsCher = avecVehicule.length ? avecVehicule.reduce((a, b) => b.prixEstime < a.prixEstime ? b : a) : null;
    const moinsMarche = avecVehicule.length ? avecVehicule.reduce((a, b) => b.marche < a.marche ? b : a) : null;
    const direct = avecVehicule.length ? avecVehicule.reduce((a, b) => b.vehicules < a.vehicules ? b : a) : null;
    const garde = [];
    const ajouter = (it, tag) => {
      if (!it) return;
      if (tag && !it.tags.includes(tag)) it.tags.push(tag);
      if (!garde.includes(it)) garde.push(it);
    };
    const limite = rapide.duree * 1.35 + 600;
    ajouter(liste[0], null);
    ajouter(rapide, 'Le plus rapide');
    if (moinsCher && !moinsCher.prixInconnus && moinsCher.duree <= limite && liste.some(i => i.vehicules && i.duree <= limite && i.prixEstime >= moinsCher.prixEstime + 50)) ajouter(moinsCher, 'Le moins cher');
    if (direct && direct.duree <= limite && avecVehicule.some(i => i.vehicules > direct.vehicules)) ajouter(direct, direct.vehicules === 1 ? 'Sans correspondance' : 'Moins de correspondances');
    if (moinsMarche && moinsMarche.duree <= limite && avecVehicule.some(i => i.marche > moinsMarche.marche + 250)) ajouter(moinsMarche, 'Moins de marche');
    for (const it of liste) { if (garde.length >= (opts.max || 5)) break; if (it.duree <= limite) ajouter(it, null); }
    garde.sort((a, b) => a.score - b.score);
    return { itineraires: garde };
  }

  _aPied(o, d, heure, m) {
    const s = Math.round(m / VITESSE_MARCHE);
    return { depart: heure, arrivee: heure + s, duree: s, marche: m, prix: 0, prixEstime: 0, prixInconnus: 0, vehicules: 0, attente: 0,
      score: s * 2.2, tags: ['À pied'],
      etapes: [{ type: 'marche', de: { nom: o.nom, lat: o.lat, lon: o.lon }, a: { nom: d.nom, lat: d.lat, lon: d.lon }, m, s, fin: true }] };
  }

  _profil(o, d, t0, acces, sorties, prof, K) {
    const n = this.n, pats = this.pats, routes = this.routes;
    const cout = [], temps = [], par = [];
    for (let k = 0; k <= K; k++) { cout.push(new Float64Array(n).fill(INF)); temps.push(new Float64Array(n)); par.push(new Array(n)); }
    const best = new Float64Array(n).fill(INF);
    const sortie = new Map(sorties.map(x => [x.s, x.m]));
    const coutMarche = m => m / VITESSE_MARCHE * prof.marche;
    let marques = new Set(), borne = INF;
    const finales = [];                      // {k, s, c}
    const noter = (k, s) => {
      const m = sortie.get(s); if (m == null) return;
      const c = cout[k][s] + coutMarche(m);
      finales.push({ k, s, c });
      if (c < borne) borne = c;
    };
    for (const a of acces) {
      const c = coutMarche(a.m);
      cout[0][a.s] = c; temps[0][a.s] = t0 + a.m / VITESSE_MARCHE; best[a.s] = c;
      par[0][a.s] = { type: 1, m: a.m }; marques.add(a.s);
    }
    for (let k = 1; k <= K && marques.size; k++) {
      const aVoir = new Set();
      for (const s of marques) for (const [p] of this.parArret[s]) aVoir.add(p);
      const ameliores = new Set();
      const cPrec = cout[k - 1], tPrec = temps[k - 1], cK = cout[k], tK = temps[k], parK = par[k];
      for (const pi of aVoir) {
        const p = pats[pi], S = p.s, T = p.t, r = routes[p.r];
        const forfait = prof.montee + this._prixEstime(r) * prof.prix;
        let abord = false, cb = 0, tb = 0, bi = 0, bw = 0;
        for (let i = 0; i < S.length; i++) {
          const s = S[i];
          if (abord) {
            const dt = T[i] - T[bi], c = cb + dt;
            if (c < best[s] - 1e-6 && c < borne) {
              cK[s] = c; tK[s] = tb + dt; best[s] = c;
              parK[s] = { type: 2, p: pi, i: bi, j: i, w: bw, k: k - 1 };
              ameliores.add(s);
            }
          }
          if (i < S.length - 1 && cPrec[s] < INF && marques.has(s)) {
            const w = this._attente(p, tPrec[s]);
            if (w >= 0) {
              const cNew = cPrec[s] + w * prof.attente + forfait;
              if (!abord || cNew < cb + (T[i] - T[bi])) { abord = true; cb = cNew; tb = tPrec[s] + w; bi = i; bw = w; }
            }
          }
        }
      }
      // correspondances à pied depuis les arrêts atteints en véhicule dans ce tour
      const photo = [...ameliores].map(s => [s, cK[s], tK[s]]);
      for (const [s, c0, t] of photo) {
        for (let x = this.ci[s]; x < this.ci[s + 1]; x++) {
          const v = this.cj[x], m = this.cd[x], c = c0 + coutMarche(m);
          if (c < best[v] - 1e-6 && c < borne) {
            cK[v] = c; tK[v] = t + m / VITESSE_MARCHE; best[v] = c;
            parK[v] = { type: 3, de: s, m }; ameliores.add(v);
          }
        }
      }
      for (const s of ameliores) noter(k, s);
      marques = ameliores;
    }
    // meilleures arrivées, puis reconstruction ; on garde les meilleures par suite de lignes
    finales.sort((a, b) => a.c - b.c);
    const out = [], vus = new Set();
    for (const f of finales) {
      if (out.length >= 6 || f.c > finales[0].c * 1.5 + 900) break;
      if (Math.abs(cout[f.k][f.s] + coutMarche(sortie.get(f.s)) - f.c) > 1e-6) continue;   // étiquette remplacée depuis
      const it = this._reconstruire(o, d, t0, f, par, temps, sortie.get(f.s));
      if (!it) continue;
      const cle = it.etapes.filter(e => e.type === 'trajet').map(e => e.ligne).join('>');
      if (vus.has(cle)) continue;
      vus.add(cle); out.push(it);
    }
    return out;
  }

  _pt(s) { return { nom: this.noms[s], lat: this.lat[s], lon: this.lon[s], arret: s }; }

  _reconstruire(o, d, t0, f, par, temps, mSortie) {
    const brut = []; let k = f.k, s = f.s, garde = 0;
    while (true) {
      const e = par[k][s]; if (!e || ++garde > 60) return null;
      if (e.type === 1) { brut.push({ type: 'marche', de: { nom: o.nom, lat: o.lat, lon: o.lon }, a: this._pt(s), m: e.m, debut: true }); break; }
      if (e.type === 3) { brut.push({ type: 'marche', de: this._pt(e.de), a: this._pt(s), m: e.m }); s = e.de; continue; }
      const p = this.pats[e.p];
      brut.push({ type: 'trajet', pat: e.p, i: e.i, j: e.j, w: e.w, arrivee: temps[k][s] });
      s = p.s[e.i]; k = e.k;
    }
    brut.reverse();
    brut.push({ type: 'marche', de: this._pt(f.s), a: { nom: d.nom, lat: d.lat, lon: d.lon }, m: mSortie, fin: true });
    // fusion des marches consécutives
    const etapes = [];
    for (const e of brut) {
      const prec = etapes[etapes.length - 1];
      if (e.type === 'marche' && prec && prec.type === 'marche') { prec.a = e.a; prec.m += e.m; prec.fin = prec.fin || e.fin; }
      else etapes.push(e);
    }
    let t = t0, marche = 0, prix = 0, prixEstime = 0, inconnus = 0, vehicules = 0, attente = 0;
    const lignes = new Set();
    for (const e of etapes) {
      if (e.type === 'marche') { e.s = Math.round(e.m / VITESSE_MARCHE); e.heure = t; t += e.s; marche += e.m; continue; }
      const p = this.pats[e.pat], r = this.routes[p.r];
      if (lignes.has(p.r)) return null;                       // remonter dans la même ligne n'a pas de sens
      lignes.add(p.r);
      const dt = p.t[e.j] - p.t[e.i], px = this.prixLigne(r), x = this.intervalle(p, t);
      Object.assign(e, {
        ligne: p.r, mode: r.m, nomLigne: r.n, code: r.c, reseau: r.a, direction: p.h || this.noms[p.s[p.s.length - 1]],
        de: this._pt(p.s[e.i]), a: this._pt(p.s[e.j]), attente: Math.round(e.w), duree: dt, heure: t + e.w,
        frequence: x ? x.h : null, prix: px ?? null, osm: r.o,
        arrets: p.s.slice(e.i, e.j + 1).map(q => this.noms[q]),
      });
      e.aussi = this._aussi(e, t);
      t += e.w + dt; attente += e.w; vehicules++;
      if (px == null) inconnus++; else prix += px;
      prixEstime += this._prixEstime(r);
    }
    const duree = Math.round(t - t0);
    return { depart: t0, arrivee: Math.round(t), duree, marche: Math.round(marche), prix, prixEstime, prixInconnus: inconnus, vehicules,
      attente: Math.round(attente), etapes, tags: [],
      score: duree + marche / VITESSE_MARCHE + 240 * vehicules + prixEstime * 0.6 };
  }

  /** Autres lignes qui font le même tronçon (même arrêt de montée et de descente). */
  _aussi(e, t) {
    const out = [], vus = new Set([e.ligne]), A = e.de.arret, B = e.a.arret;
    for (const [q, i] of this.parArret[A]) {
      const p = this.pats[q]; if (vus.has(p.r)) continue;
      const j = p.s.indexOf(B, i + 1); if (j < 0) continue;
      if (p.t[j] - p.t[i] > e.duree * 1.4 + 180) continue;
      const x = this.intervalle(p, t); if (!x || x.debut > 0) continue;
      vus.add(p.r);
      const r = this.routes[p.r];
      out.push({ ligne: p.r, mode: r.m, nomLigne: r.n, code: r.c, frequence: x.h, prix: this.prixLigne(r) ?? null });
    }
    return out;
  }

  /** Tracé [lat, lon] d'un trajet entre les positions i et j d'un parcours. */
  trace(pat, i, j) {
    const p = this.pats[pat];
    if (!p._g) p._g = decoderTrace(p.g);
    return p._g.slice(p.k[i], p.k[j] + 1);
  }
}
