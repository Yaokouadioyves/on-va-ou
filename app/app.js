// « On va où ? » — interface. Le calcul d'itinéraire est dans moteur.js.
import { Reseau, distance, decoderTrace } from './moteur.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

const MODES = {
  gbaka:   { nom: 'Gbaka', pluriel: 'Gbakas', c: '--gbaka' },
  woro:    { nom: 'Wôrô-wôrô', pluriel: 'Wôrô-wôrô', c: '--woro' },
  bus:     { nom: 'Bus', pluriel: 'Bus SOTRA', c: '--bus' },
  express: { nom: 'Express', pluriel: 'Bus Express', c: '--express' },
  wibus:   { nom: 'Wibus', pluriel: 'Wibus', c: '--wibus' },
  bateau:  { nom: 'Bateau', pluriel: 'Bateaux-bus', c: '--bateau' },
};
const couleur = m => css(MODES[m]?.c || '--marche');
const fmtMin = s => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };
const fmtH = s => { s = ((Math.round(s) % 86400) + 86400) % 86400; return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}`; };
const fmtM = m => m < 950 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`;
const fmtF = n => `${n.toLocaleString('fr-FR')} F`;
const fmtJ = d => d.split('-').reverse().join('/');
// Dépôt GitHub où arrivent les prix partagés (un fichier CSV par contribution, relu puis fusionné).
const DEPOT = 'Yaokouadioyves/on-va-ou';
const stock = {
  lire(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  ecrire(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* stockage indisponible */ } },
};

let R, carte, index = [], quartiers = [];
const etat = { de: null, a: null, itins: [], choisi: 0, ligne: null, sens: 0 };
const couches = {};

// ------------------------------------------------------------------ démarrage
async function demarrer() {
  initCarte();
  const [reseau, lieux, prix] = await Promise.all([
    fetch('data/reseau.json').then(r => r.json()),
    fetch('data/lieux.json').then(r => r.json()).catch(() => []),
    fetch('data/prix.json').then(r => r.ok ? r.json() : {}).catch(() => ({})),
  ]);
  R = new Reseau(reseau);
  R.prixPerso = stock.lire('ovo-prix', {});
  R.prixContrib = prix;
  construireIndex(lieux);
  $('#chargement').hidden = true;
  $('#sources').textContent = R.meta.sources;
  $('#chiffres').textContent = `${R.routes.length} lignes, ${R.n.toLocaleString('fr-FR')} arrêts. Données préparées le ${R.meta.genere.split('-').reverse().join('/')}.`;
  initFormulaire(); initOnglets(); initLignes(); initPrix(); afficherRecents(); dessinerReseau();
  lireAdresse();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

// ------------------------------------------------------------------ carte
function initCarte() {
  carte = L.map('carte', { zoomControl: false, preferCanvas: true, minZoom: 10, maxZoom: 18, maxBounds: [[4.95, -4.55], [5.8, -3.45]] }).setView([5.345, -4.012], 12);
  L.control.zoom({ position: 'topright' }).addTo(carte);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(carte);
  couches.reseau = L.layerGroup().addTo(carte);
  couches.trajet = L.layerGroup().addTo(carte);
  couches.points = L.layerGroup().addTo(carte);
  const legende = L.control({ position: 'bottomright' });
  legende.onAdd = () => {
    const d = L.DomUtil.create('div', 'legende');
    d.innerHTML = Object.entries(MODES).map(([k, m]) => `<span><i style="--c:var(${m.c})"></i>${m.nom}</span>`).join('');
    return d;
  };
  legende.addTo(carte);
  carte.on('click', e => menuCarte(e.latlng));
}

/** Toutes les lignes en filigrane : la carte reste lisible même sans fond (hors connexion). */
function dessinerReseau() {
  couches.reseau.clearLayers();
  const vus = new Set();
  R.pats.forEach(p => {
    if (vus.has(p.r)) return; vus.add(p.r);       // un sens suffit
    L.polyline(decoderTrace(p.g), { color: couleur(R.routes[p.r].m), weight: 1.1, opacity: .2, interactive: false }).addTo(couches.reseau);
  });
}

function menuCarte(ll) {
  const pres = R.proches(ll.lat, ll.lng, 250);
  const nom = pres.length && pres[0].m < 120 ? R.noms[pres[0].s] : nomPres(ll.lat, ll.lng);
  const div = document.createElement('div'); div.className = 'menu-carte';
  div.innerHTML = `<button data-x="de"><span class="pastille dep">A</span>Partir d'ici</button>
    <button data-x="a"><span class="pastille arr">B</span>Arriver ici</button>
    <button data-x="lignes">Lignes qui passent ici (${lignesPres(ll.lat, ll.lng).length})</button>`;
  const pop = L.popup({ closeButton: false, offset: [0, -2] }).setLatLng(ll).setContent(div).openOn(carte);
  div.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    carte.closePopup(pop);
    if (b.dataset.x === 'lignes') { ouvrirOnglet('lignes'); listerLignes({ ici: [ll.lat, ll.lng] }); return; }
    definir(b.dataset.x, { lat: ll.lat, lon: ll.lng, nom });
    ouvrirOnglet('trajet');
  });
}

function nomPres(la, lo) {
  let best = null, d = 1500;
  for (const q of quartiers) { const m = distance(la, lo, q.lat, q.lon); if (m < d) { d = m; best = q; } }
  return best ? `Point sur la carte (${best.nom})` : 'Point sur la carte';
}

function lignesPres(la, lo, r = 300) {
  const s = new Set();
  for (const { s: arret } of R.proches(la, lo, r)) for (const [p] of R.parArret[arret]) s.add(R.pats[p].r);
  return [...s];
}

function epingle(type, pt) {
  const m = L.marker([pt.lat, pt.lon], { draggable: true, zIndexOffset: 1000,
    icon: L.divIcon({ className: '', html: `<div class="epingle ${type === 'de' ? 'dep' : 'arr'}"><b>${type === 'de' ? 'A' : 'B'}</b></div>`, iconSize: [30, 30], iconAnchor: [15, 30] }) });
  m.on('dragend', () => { const ll = m.getLatLng(); definir(type, { lat: ll.lat, lon: ll.lng, nom: nomPres(ll.lat, ll.lng) }); });
  return m;
}

// ------------------------------------------------------------------ recherche d'arrêts et de lieux
function construireIndex(lieux) {
  quartiers = lieux.filter(l => l[1] === 'quartier' || l[1] === 'ville' || l[1] === 'village').map(l => ({ nom: l[0], lat: l[2], lon: l[3] }));
  // arrêts : regroupés par nom, puis par paquets géographiques (un même nom peut exister dans plusieurs communes)
  const parNom = new Map();
  for (let s = 0; s < R.n; s++) {
    const k = norm(R.noms[s]); if (!k) continue;
    if (!parNom.has(k)) parNom.set(k, []);
    parNom.get(k).push(s);
  }
  for (const [k, arrets] of parNom) {
    const paquets = [];
    for (const s of arrets) {
      let p = paquets.find(q => distance(q.lat, q.lon, R.lat[s], R.lon[s]) < 500);
      if (!p) { p = { lat: R.lat[s], lon: R.lon[s], nom: R.noms[s], poids: 0, lignes: new Set() }; paquets.push(p); }
      for (const [pi] of R.parArret[s]) p.lignes.add(R.pats[pi].r);
    }
    for (const p of paquets) index.push({ nom: p.nom, n: k, mots: k.split(' '), quoi: 'arrêt', lat: p.lat, lon: p.lon, poids: 20 + Math.min(30, p.lignes.size * 2), lignes: p.lignes.size, multiple: paquets.length > 1 });
  }
  const POIDS = { quartier: 38, ville: 40, village: 30, 'gare routière': 30, 'gare lagunaire': 30, aéroport: 34, hôpital: 26, université: 26, marché: 26, 'centre commercial': 26, mairie: 24, stade: 24 };
  for (const [nom, quoi, lat, lon] of lieux) { const k = norm(nom); if (k) index.push({ nom, n: k, mots: k.split(' '), quoi, lat, lon, poids: POIDS[quoi] ?? 12 }); }
}

function chercherLieux(texte) {
  const q = norm(texte); if (q.length < 2) return [];
  const jetons = q.split(' '), out = [];
  for (const e of index) {
    let ok = true, score = e.poids;
    for (const j of jetons) {
      if (e.mots.some(m => m.startsWith(j))) continue;
      if (j.length >= 3 && e.n.includes(j)) { score -= 6; continue; }
      ok = false; break;
    }
    if (!ok) continue;
    if (e.n === q) score += 40; else if (e.n.startsWith(q)) score += 22;
    score -= Math.min(10, e.n.length / 6);
    out.push([score, e]);
  }
  out.sort((x, y) => y[0] - x[0]);
  return out.slice(0, 9).map(x => x[1]);
}

function quartierDe(la, lo) {
  let best = null, d = 2500;
  for (const q of quartiers) { const m = distance(la, lo, q.lat, q.lon); if (m < d) { d = m; best = q.nom; } }
  return best;
}

// ------------------------------------------------------------------ formulaire
function initFormulaire() {
  const liste = $('#suggestions'); let champActif = null, propositions = [], curseur = -1;
  const fermer = () => { liste.hidden = true; curseur = -1; };
  const montrer = () => {
    const txt = champActif.value.trim();
    propositions = chercherLieux(txt);
    if (txt.length < 2) return fermer();
    liste.innerHTML = propositions.length
      ? propositions.map((e, i) => {
          const q = quartierDe(e.lat, e.lon);
          const detail = e.quoi === 'arrêt' ? `arrêt · ${e.lignes} ligne${e.lignes > 1 ? 's' : ''}${q ? ' · ' + esc(q) : ''}` : `${esc(e.quoi)}${q && norm(q) !== e.n ? ' · ' + esc(q) : ''}`;
          return `<li role="option" data-i="${i}" class="${i === curseur ? 'actif' : ''}"><span class="nom">${esc(e.nom)}</span><span class="quoi">${detail}</span></li>`;
        }).join('')
      : '<li class="vide">Rien trouvé. Essayez un autre nom, ou touchez la carte.</li>';
    liste.hidden = false;
  };
  const choisir = i => {
    const e = propositions[i]; if (!e) return;
    const type = champActif.id; fermer();
    definir(type, { lat: e.lat, lon: e.lon, nom: e.nom });
    if (type === 'de' && !etat.a) $('#a').focus(); else champActif.blur();
  };
  for (const id of ['de', 'a']) {
    const c = $('#' + id);
    c.addEventListener('focus', () => { champActif = c; c.select(); });
    c.addEventListener('input', () => { champActif = c; curseur = -1; if (!c.value) definir(id, null); montrer(); });
    c.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!propositions.length) return; curseur = (curseur + (e.key === 'ArrowDown' ? 1 : -1) + propositions.length) % propositions.length; montrer(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (!liste.hidden && propositions.length) choisir(Math.max(0, curseur)); }
      else if (e.key === 'Escape') fermer();
    });
    c.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== c) { fermer(); c.value = etat[id]?.nom ?? ''; } }, 180));
  }
  liste.addEventListener('pointerdown', e => { const li = e.target.closest('li[data-i]'); if (li) { e.preventDefault(); choisir(+li.dataset.i); } });
  $('#form').addEventListener('submit', e => e.preventDefault());
  $('#inverser').addEventListener('click', () => { const { de, a } = etat; etat.de = a; etat.a = de; majChamps(); calculer(); });
  $('#gps').addEventListener('click', localiser);
  document.querySelectorAll('input[name=quand]').forEach(r => r.addEventListener('change', () => { $('#heure').hidden = r.value !== 'heure' || !r.checked; calculer(); }));
  $('#heure').addEventListener('change', calculer);
}

function localiser() {
  const b = $('#gps');
  if (!navigator.geolocation) return message('La position n\'est pas disponible', 'Votre navigateur ne donne pas accès à la position. Touchez la carte pour choisir le départ.');
  b.classList.add('actif');
  navigator.geolocation.getCurrentPosition(p => {
    b.classList.remove('actif');
    const { latitude: lat, longitude: lon } = p.coords;
    if (lat < 5.1 || lat > 5.65 || lon < -4.35 || lon > -3.6) return message('Vous n\'êtes pas à Abidjan', 'Votre position est en dehors de la zone couverte. Choisissez le départ sur la carte ou tapez un nom.');
    definir('de', { lat, lon, nom: 'Ma position' });
    carte.setView([lat, lon], 15);
  }, () => { b.classList.remove('actif'); message('Position introuvable', 'Autorisez l\'accès à la position, ou choisissez le départ sur la carte.'); }, { enableHighAccuracy: true, timeout: 10000 });
}

function majChamps() {
  $('#de').value = etat.de?.nom ?? ''; $('#a').value = etat.a?.nom ?? '';
  couches.points.clearLayers();
  if (etat.de) epingle('de', etat.de).addTo(couches.points);
  if (etat.a) epingle('a', etat.a).addTo(couches.points);
}

function definir(type, pt) {
  etat[type] = pt; majChamps();
  if (pt && !(etat.de && etat.a)) carte.panTo([pt.lat, pt.lon]);
  calculer();
}

function heureDepart() {
  if (document.querySelector('input[name=quand]:checked').value === 'heure' && $('#heure').value) {
    const [h, m] = $('#heure').value.split(':').map(Number); return h * 3600 + m * 60;
  }
  const d = new Date();                       // Abidjan est à l'heure GMT toute l'année
  return d.getUTCHours() * 3600 + d.getUTCMinutes() * 60;
}

// ------------------------------------------------------------------ calcul et affichage des trajets
function message(titre, texte) { $('#resultats').innerHTML = `<div class="message"><b>${esc(titre)}</b>${esc(texte)}</div>`; }

function calculer() {
  const zone = $('#resultats');
  couches.trajet.clearLayers(); etat.itins = [];
  ecrireAdresse();
  if (!etat.de || !etat.a) { zone.innerHTML = ''; $('#astuce').hidden = false; $('#recents').hidden = false; couches.reseau.addTo(carte); return; }
  $('#astuce').hidden = true; $('#recents').hidden = true;
  if (distance(etat.de.lat, etat.de.lon, etat.a.lat, etat.a.lon) < 60) return message('Vous y êtes déjà', 'Le départ et l\'arrivée sont au même endroit.');
  const t = heureDepart();
  const res = R.chercher(etat.de, etat.a, t);
  if (!res.itineraires.length) {
    const pourquoi = {
      heure: ['Rien ne roule à cette heure', `À ${fmtH(t)}, les lignes connues ne circulent pas (elles roulent en général de 5 h à 22 h). Choisissez « Partir à » pour voir les trajets de la journée.`],
      depart: ['Aucun arrêt près du départ', 'Il n\'y a pas de ligne connue à moins de 2 km du point de départ.'],
      arrivee: ['Aucun arrêt près de l\'arrivée', 'Il n\'y a pas de ligne connue à moins de 2 km du point d\'arrivée.'],
      aucun: ['Aucun trajet trouvé', 'Aucune combinaison de quatre véhicules au plus ne relie ces deux points avec les lignes connues.'],
    }[res.raison];
    message(...pourquoi);
    if (res.raison === 'heure') {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'secondaire'; b.textContent = 'Voir les trajets de 6 h du matin';
      b.style.marginTop = '10px';
      b.onclick = () => { document.querySelector('input[name=quand][value=heure]').checked = true; $('#heure').value = '06:00'; $('#heure').hidden = false; calculer(); };
      zone.querySelector('.message').append(document.createElement('br'), b);
    }
    return;
  }
  etat.itins = res.itineraires; etat.choisi = 0;
  memoriserRecent();
  zone.innerHTML = res.itineraires.map(carteItin).join('') +
    `<p class="astuce">Départ à ${fmtH(t)}. Durées estimées, hors embouteillages ; prix relevés en 2021.</p>`;
  zone.querySelectorAll('.itin > button').forEach((b, i) => b.addEventListener('click', () => choisirItin(i)));
  zone.addEventListener('click', clicEtape);
  choisirItin(0, false);
}

function texteprix(it) {
  if (!it.vehicules) return 'gratuit';
  if (it.prixInconnus === it.vehicules) return '<small>prix inconnu</small>';
  return it.prixInconnus ? `${fmtF(it.prix)} <small>+ ?</small>` : fmtF(it.prix);
}

function badge(e) { return `<span class="badge" style="--c:var(${MODES[e.mode].c})">${MODES[e.mode].nom}${e.code ? ' ' + esc(e.code) : ''}</span>`; }

function carteItin(it, i) {
  const chaine = it.etapes.filter(e => e.type === 'trajet' || e.m >= 250).map(e => e.type === 'trajet' ? badge(e) : `<span class="badge pied">à pied ${fmtMin(e.s)}</span>`).join('<span class="fleche">›</span>');
  const tags = it.tags.length ? `<div class="etiquettes">${it.tags.map(t => `<span class="etiquette">${esc(t)}</span>`).join('')}</div>` : '';
  const resume = it.vehicules ? `${fmtM(it.marche)} à pied · ${fmtMin(it.attente)} d'attente${it.vehicules > 1 ? ` · ${it.vehicules - 1} correspondance${it.vehicules > 2 ? 's' : ''}` : ''}` : `${fmtM(it.marche)} de marche`;
  return `<article class="itin" data-i="${i}">
    <button type="button" aria-expanded="false">
      <div class="ligne1"><span class="duree">${fmtMin(it.duree)}</span><span class="horaire">arrivée vers ${fmtH(it.arrivee)}</span><span class="prix">${texteprix(it)}</span></div>
      <div class="chaine">${chaine}</div>${tags}<div class="resume">${resume}</div>
    </button>
    <ol class="etapes">${it.etapes.map((e, k) => etapeHtml(e, i, k)).join('')}</ol>
  </article>`;
}

function etapeHtml(e, i, k) {
  if (e.type === 'marche') {
    if (e.m < 40 && !e.fin) return '';
    const vers = e.fin ? `jusqu'à l'arrivée${e.a.nom && !/^(Point sur|Ma position)/.test(e.a.nom) ? ` (${esc(e.a.nom)})` : ''}` : `jusqu'à l'arrêt « ${esc(e.a.nom)} »`;
    return e.m < 40 ? `<li class="etape marche">Vous êtes arrivé.</li>` : `<li class="etape marche">Marcher ${fmtM(e.m)} (${fmtMin(e.s)}) ${vers}.</li>`;
  }
  const m = MODES[e.mode], n = e.arrets.length - 1;
  const prix = e.prix != null ? `${fmtF(e.prix)} ${origPrix(e.osm)}` : 'inconnu — l\'indiquer';
  const inter = n > 1 ? `<button type="button" class="lien" data-voir="${i}-${k}">${n - 1} arrêt${n > 2 ? 's' : ''} avant</button>` : '';
  const aussi = e.aussi.length ? `<div class="aussi">Marche aussi avec : ${e.aussi.slice(0, 5).map(x => `${MODES[x.mode].nom.toLowerCase()} ${esc(x.code || x.nomLigne)}`).join(' ; ')}${e.aussi.length > 5 ? '…' : ''}</div>` : '';
  const conseil = e.mode === 'gbaka' || e.mode === 'woro' ? `<p class="conseil">Annoncez votre arrêt au ${e.mode === 'gbaka' ? 'chauffeur ou à l\'apprenti' : 'chauffeur'} : « ${esc(e.a.nom)} ».</p>` : '';
  return `<li class="etape" style="--c:var(${m.c})">
    <div class="titre">${badge(e)} ${esc(e.nomLigne)}</div>
    <div class="dir">direction ${esc(e.direction)}${e.reseau && e.mode === 'woro' && /banalis/i.test(e.reseau) ? ' · wôrô-wôrô banalisé' : ''}</div>
    <ul class="pas">
      <li>Monter à <b>${esc(e.de.nom)}</b> vers ${fmtH(e.heure)} — environ ${fmtMin(e.attente)} d'attente${e.frequence ? ` (un toutes les ${e.frequence} min)` : ''}</li>
      <li>${fmtMin(e.duree)} de trajet${inter ? ' · ' + inter : ''}<ol class="arrets-inter" id="inter-${i}-${k}" hidden>${e.arrets.slice(1, -1).map(a => `<li>${esc(a)}</li>`).join('')}</ol></li>
      <li>Descendre à <b>${esc(e.a.nom)}</b></li>
      <li>Prix : <button type="button" class="lien" data-prix="${esc(e.osm)}" data-ligne="${e.ligne}" title="Corriger le prix">${prix}</button></li>
    </ul>${aussi}${conseil}
  </li>`;
}

function clicEtape(e) {
  const v = e.target.closest('[data-voir]');
  if (v) { const l = $('#inter-' + v.dataset.voir); l.hidden = !l.hidden; return; }
  const p = e.target.closest('[data-prix]');
  if (p) corrigerPrix(+p.dataset.ligne);
}

function choisirItin(i, defiler = true) {
  etat.choisi = i;
  document.querySelectorAll('.itin').forEach((d, k) => { d.classList.toggle('actif', k === i); d.querySelector('button').setAttribute('aria-expanded', k === i); });
  dessinerItin(etat.itins[i]);
  if (defiler) document.querySelector(`.itin[data-i="${i}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function dessinerItin(it) {
  couches.trajet.clearLayers(); carte.removeLayer(couches.reseau);
  const tous = [];
  for (const e of it.etapes) {
    if (e.type === 'marche') {
      const pts = [[e.de.lat, e.de.lon], [e.a.lat, e.a.lon]]; tous.push(...pts);
      L.polyline(pts, { color: css('--marche'), weight: 4, dashArray: '2 9', lineCap: 'round' }).addTo(couches.trajet);
      continue;
    }
    const pts = R.trace(e.pat, e.i, e.j), c = couleur(e.mode); tous.push(...pts);
    L.polyline(pts, { color: '#fff', weight: 9, opacity: .9 }).addTo(couches.trajet);
    L.polyline(pts, { color: c, weight: 5.5 }).bindTooltip(`${MODES[e.mode].nom} ${e.code || ''} — ${e.nomLigne}`, { sticky: true }).addTo(couches.trajet);
    const p = R.pats[e.pat];
    for (let x = e.i + 1; x < e.j; x++) L.circleMarker([R.lat[p.s[x]], R.lon[p.s[x]]], { radius: 3, color: c, weight: 1.5, fillColor: '#fff', fillOpacity: 1 }).bindTooltip(R.noms[p.s[x]]).addTo(couches.trajet);
    for (const [pt, txt] of [[e.de, 'Monter : '], [e.a, 'Descendre : ']])
      L.circleMarker([pt.lat, pt.lon], { radius: 6.5, color: c, weight: 3.5, fillColor: '#fff', fillOpacity: 1 }).bindTooltip(txt + pt.nom).addTo(couches.trajet);
  }
  if (tous.length) carte.fitBounds(tous, { padding: [45, 45], maxZoom: 16 });
}

// ------------------------------------------------------------------ trajets récents et adresse de la page
function memoriserRecent() {
  const { de, a } = etat; if (/^Ma position/.test(de.nom)) return;
  let l = stock.lire('ovo-recents', []).filter(r => !(r.de.nom === de.nom && r.a.nom === a.nom));
  l.unshift({ de, a }); stock.ecrire('ovo-recents', l.slice(0, 6));
  afficherRecents();
}

function afficherRecents() {
  const l = stock.lire('ovo-recents', []), z = $('#recents');
  z.innerHTML = l.length ? '<h3>Trajets récents</h3>' + l.map((r, i) => `<button type="button" class="recent" data-i="${i}"><b>${esc(r.de.nom)}</b> → <b>${esc(r.a.nom)}</b></button>`).join('') : '';
  z.onclick = e => { const b = e.target.closest('.recent'); if (!b) return; const r = l[+b.dataset.i]; etat.de = r.de; etat.a = r.a; majChamps(); calculer(); };
}

function ecrireAdresse() {
  const p = new URLSearchParams();
  for (const k of ['de', 'a']) if (etat[k]) p.set(k, `${etat[k].lat.toFixed(5)},${etat[k].lon.toFixed(5)},${etat[k].nom}`);
  history.replaceState(null, '', p.size ? '#' + p.toString() : location.pathname);
}

function lireAdresse() {
  const p = new URLSearchParams(location.hash.slice(1)); let ok = false;
  for (const k of ['de', 'a']) {
    const v = p.get(k); if (!v) continue;
    const [la, lo, ...nom] = v.split(','); const lat = +la, lon = +lo;
    if (Number.isFinite(lat) && Number.isFinite(lon)) { etat[k] = { lat, lon, nom: nom.join(',') || 'Point sur la carte' }; ok = true; }
  }
  if (p.get('h') && /^\d\d:\d\d$/.test(p.get('h'))) { document.querySelector('input[name=quand][value=heure]').checked = true; $('#heure').value = p.get('h'); $('#heure').hidden = false; }
  if (ok) { majChamps(); calculer(); }
}

// ------------------------------------------------------------------ onglets
function initOnglets() {
  document.querySelectorAll('nav [data-onglet]').forEach(b => b.addEventListener('click', () => ouvrirOnglet(b.dataset.onglet)));
}
function ouvrirOnglet(nom) {
  document.querySelectorAll('nav [data-onglet]').forEach(b => b.setAttribute('aria-selected', b.dataset.onglet === nom));
  document.querySelectorAll('.onglet').forEach(s => { s.hidden = s.id !== 'o-' + nom; });
  $('#panneau').scrollTop = 0;
  if (nom === 'trajet') { couches.ligne?.remove(); if (etat.itins.length) dessinerItin(etat.itins[etat.choisi]); else couches.reseau.addTo(carte); couches.points.addTo(carte); }
  if (nom === 'lignes') { couches.trajet.clearLayers(); carte.removeLayer(couches.points); if (etat.ligne != null) ficheLigne(etat.ligne, etat.sens); else couches.reseau.addTo(carte); }
  if (nom === 'apropos') majPrix();
  setTimeout(() => carte.invalidateSize(), 50);
}

// ------------------------------------------------------------------ lignes
const filtreLignes = { texte: '', modes: new Set(), ici: null };

function initLignes() {
  const z = $('#filtres-modes');
  z.innerHTML = Object.entries(MODES).map(([k, m]) => `<button type="button" data-m="${k}" aria-pressed="false" style="--c:var(${m.c})">${m.pluriel}</button>`).join('');
  z.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const m = b.dataset.m; filtreLignes.modes.has(m) ? filtreLignes.modes.delete(m) : filtreLignes.modes.add(m);
    b.setAttribute('aria-pressed', filtreLignes.modes.has(m)); listerLignes();
  });
  $('#filtre').addEventListener('input', e => { filtreLignes.texte = e.target.value; listerLignes(); });
  $('#lignes').addEventListener('click', e => { const b = e.target.closest('button[data-r]'); if (b) ficheLigne(+b.dataset.r, 0); });
  listerLignes();
}

function listerLignes(maj = {}) {
  Object.assign(filtreLignes, maj);
  if ('ici' in maj) { etat.ligne = null; $('#fiche-ligne').hidden = true; $('#liste-lignes').hidden = false; couches.ligne?.remove(); }
  const q = norm(filtreLignes.texte).split(' ').filter(Boolean);
  const ici = filtreLignes.ici ? new Set(lignesPres(...filtreLignes.ici)) : null;
  const ordre = Object.keys(MODES);
  const l = R.routes.map((r, i) => ({ r, i })).filter(({ r, i }) => {
    if (ici && !ici.has(i)) return false;
    if (filtreLignes.modes.size && !filtreLignes.modes.has(r.m)) return false;
    if (!q.length) return true;
    const t = norm(`${r.c} ${r.n} ${MODES[r.m].nom} ${r.a}`);
    return q.every(j => /^\d+$/.test(j) ? norm(r.c) === j || norm(r.c).replace(/^0+/, '') === j : t.includes(j));
  }).sort((x, y) => ordre.indexOf(x.r.m) - ordre.indexOf(y.r.m) || (x.r.c || '').localeCompare(y.r.c || '', 'fr', { numeric: true }) || x.r.n.localeCompare(y.r.n, 'fr'));
  $('#compte-lignes').innerHTML = (ici ? `Lignes qui passent à moins de 300 m du point choisi. <button type="button" class="lien" id="tout">Voir toutes les lignes</button><br>` : '') +
    `${l.length} ligne${l.length > 1 ? 's' : ''}${l.length > 150 ? ' — les 150 premières sont affichées, précisez la recherche' : ''}.`;
  $('#tout')?.addEventListener('click', () => listerLignes({ ici: null }));
  $('#lignes').innerHTML = l.slice(0, 150).map(({ r, i }) => {
    const px = R.prixLigne(r);
    return `<li><button type="button" data-r="${i}">${badge({ mode: r.m, code: r.c })}<span class="nom">${esc(r.n)}</span><span class="px">${px != null ? fmtF(px) : ''}</span></button></li>`;
  }).join('');
}

function ficheLigne(ri, sens = 0) {
  const r = R.routes[ri], parcours = R.pats.map((p, k) => ({ p, k })).filter(x => x.p.r === ri);
  if (sens >= parcours.length) sens = 0;
  etat.ligne = ri; etat.sens = sens;
  const { p } = parcours[sens], m = MODES[r.m], px = R.prixLigne(r);
  const freq = p.f.map(f => `${fmtH(f[0] * 60)}–${fmtH(f[1] * 60)} : toutes les ${f[2]} min`).join('<br>');
  const z = $('#fiche-ligne');
  z.innerHTML = `<button type="button" class="retour">‹ Toutes les lignes</button>
    <div>${badge({ mode: r.m, code: r.c })}</div><h2>${esc(r.n)}</h2>
    <dl class="infos">
      <dt>Réseau</dt><dd>${esc(r.a)}</dd>
      <dt>Passages</dt><dd>${freq || 'inconnus'}</dd>
      <dt>Prix</dt><dd><button type="button" class="lien" id="prix-fiche">${px != null ? `${fmtF(px)} ${origPrix(r.o)}` : 'inconnu — l\'indiquer'}</button></dd>
      <dt>Durée</dt><dd>environ ${fmtMin(p.t[p.t.length - 1])} de bout en bout</dd>
      <dt>N° de ligne</dt><dd>${esc(r.o)} <small>(pour signaler une erreur ou envoyer un prix)</small></dd>
    </dl>
    <div class="sens" style="--c:var(${m.c})">${parcours.map((x, i) => `<button type="button" data-s="${i}" aria-pressed="${i === sens}"><small>vers</small>${esc(x.p.h || R.noms[x.p.s[x.p.s.length - 1]])}</button>`).join('')}</div>
    <ol class="parcours" style="--c:var(${m.c})">${p.s.map((s, i) => `<li><span class="nom">${esc(R.noms[s])}</span><span class="mn">${i ? '+' + Math.round(p.t[i] / 60) + ' min' : ''}</span></li>`).join('')}</ol>`;
  z.hidden = false; $('#liste-lignes').hidden = true;
  z.querySelector('.retour').onclick = () => { etat.ligne = null; z.hidden = true; $('#liste-lignes').hidden = false; couches.ligne?.remove(); couches.reseau.addTo(carte); };
  z.querySelector('.sens').onclick = e => { const b = e.target.closest('button'); if (b) ficheLigne(ri, +b.dataset.s); };
  z.querySelector('#prix-fiche').onclick = () => corrigerPrix(ri);
  // carte
  couches.ligne?.remove(); carte.removeLayer(couches.reseau);
  couches.ligne = L.layerGroup().addTo(carte);
  const c = couleur(r.m), pts = decoderTrace(p.g);
  parcours.forEach((x, i) => { if (i !== sens) L.polyline(decoderTrace(x.p.g), { color: c, weight: 3, opacity: .35, dashArray: '6 6' }).addTo(couches.ligne); });
  L.polyline(pts, { color: '#fff', weight: 9, opacity: .9 }).addTo(couches.ligne);
  L.polyline(pts, { color: c, weight: 5.5 }).addTo(couches.ligne);
  p.s.forEach((s, i) => L.circleMarker([R.lat[s], R.lon[s]], { radius: i === 0 || i === p.s.length - 1 ? 6.5 : 3.5, color: c, weight: i === 0 || i === p.s.length - 1 ? 3.5 : 2, fillColor: '#fff', fillOpacity: 1 }).bindTooltip(R.noms[s]).addTo(couches.ligne));
  carte.fitBounds(pts, { padding: [40, 40] });
  $('#panneau').scrollTop = 0;
}

// ------------------------------------------------------------------ prix relevés par l'utilisateur et par les contributeurs
/** D'où vient le prix affiché pour la ligne d'identifiant o. */
function origPrix(o) {
  if (R.prixPerso[o] != null) return '(votre prix)';
  const c = R.prixContrib[o];
  if (c) return `(relevé le ${fmtJ(c.d)}${c.n > 1 ? ` par ${c.n} personnes` : ''})`;
  return '(relevé en 2021)';
}

function corrigerPrix(ri) {
  const r = R.routes[ri], actuel = R.prixLigne(r);
  const v = prompt(`Prix d'un trajet sur « ${r.n} » (${MODES[r.m].nom}${r.c ? ' ' + r.c : ''}), en francs CFA.\nLaissez vide pour revenir au prix d'origine.`, actuel ?? '');
  if (v === null) return;
  const n = parseInt(v.replace(/\D/g, ''), 10);
  if (v.trim() === '') { delete R.prixPerso[r.o]; delete R.prixDates[r.o]; }
  else if (n >= 25 && n <= 10000) { R.prixPerso[r.o] = n; R.prixDates[r.o] = aujourdhui(); }
  else return alert('Indiquez un prix entre 25 et 10 000 F.');
  stock.ecrire('ovo-prix', R.prixPerso); stock.ecrire('ovo-prix-dates', R.prixDates);
  if (etat.ligne === ri && !$('#o-lignes').hidden) ficheLigne(ri, etat.sens);
  listerLignes();
  if (etat.de && etat.a) { const i = etat.choisi; calculer(); if (i < etat.itins.length) choisirItin(i, false); }
  if (R.prixPerso[r.o] != null && R.prixPerso[r.o] !== actuel &&
      confirm(`Prix enregistré sur cet appareil.\n\nVoulez-vous le partager pour que tout le monde le voie ? GitHub va s'ouvrir avec le prix déjà rempli : il suffira de valider (compte GitHub gratuit).`))
    partagerPrix([r]);
}

const aujourdhui = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const champCsv = s => /[",\n]/.test(s) ? `"${String(s).replace(/"/g, '""')}"` : String(s);

/** Ouvre GitHub sur un nouveau fichier contributions/prix/….csv déjà rempli : le contributeur n'a plus qu'à proposer la modification. */
function partagerPrix(routes) {
  const lignes = routes.map(r => [r.o, r.n, R.prixPerso[r.o], R.prixDates[r.o] || aujourdhui(), ''].map(champCsv).join(','));
  const csv = ['ligne,nom,prix,date,remarque', ...lignes].join('\n') + '\n';
  const nom = `${routes.length === 1 ? routes[0].o : routes.length + '-lignes'}-${aujourdhui().replace(/-/g, '')}-${Math.random().toString(36).slice(2, 6)}.csv`;
  const url = `https://github.com/${DEPOT}/new/main?filename=${encodeURIComponent('contributions/prix/' + nom)}&value=${encodeURIComponent(csv)}`;
  window.open(url, '_blank', 'noopener');
}

function majPrix() {
  const n = Object.keys(R.prixPerso).length;
  $('#mes-prix').textContent = n ? `Vous avez corrigé le prix de ${n} ligne${n > 1 ? 's' : ''}. Ces prix restent sur cet appareil tant que vous ne les partagez pas.` : 'Vous n\'avez encore corrigé aucun prix. Touchez le prix d\'une étape ou d\'une ligne pour indiquer le vrai tarif.';
  $('#partager-prix').disabled = !n;
}

function initPrix() {
  R.prixDates = stock.lire('ovo-prix-dates', {});
  $('#partager-prix').addEventListener('click', () => {
    const routes = R.routes.filter(r => R.prixPerso[r.o] != null);
    if (routes.length) partagerPrix(routes);
  });
  $('#exporter-prix').addEventListener('click', () => {
    const lignes = R.routes.filter(r => R.prixPerso[r.o] != null).map(r => ({ osm: r.o, mode: r.m, numero: r.c, ligne: r.n, prix_2021: r.p ?? null, prix_releve: R.prixPerso[r.o] }));
    if (!lignes.length) return alert('Aucun prix à enregistrer pour l\'instant.');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ date: new Date().toISOString().slice(0, 10), lignes }, null, 2)], { type: 'application/json' }));
    a.download = 'prix-releves-abidjan.json'; a.click(); URL.revokeObjectURL(a.href);
  });
  $('#effacer-prix').addEventListener('click', () => {
    if (!Object.keys(R.prixPerso).length || !confirm('Effacer tous les prix que vous avez corrigés ?')) return;
    R.prixPerso = {}; stock.ecrire('ovo-prix', {}); majPrix(); listerLignes(); if (etat.de && etat.a) calculer();
  });
}

demarrer().catch(e => { console.error(e); $('#chargement').textContent = 'Le réseau n\'a pas pu être chargé. Rechargez la page.'; });
