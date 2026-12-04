// Essais du moteur sur des trajets types : node app/test_moteur.mjs [heure, ex. 7.5]
import { readFileSync } from 'node:fs';
import { Reseau, distance } from './moteur.js';

const d = JSON.parse(readFileSync(new URL('./data/reseau.json', import.meta.url), 'utf8'));
let t = performance.now();
const R = new Reseau(d);
console.log(`réseau chargé en ${(performance.now() - t).toFixed(0)} ms : ${R.n} arrêts, ${R.pats.length} parcours`);

const TRAJETS = [
  ['Yopougon Siporex → Plateau (Cité administrative)', [5.3560, -4.0742], [5.3315, -4.0238]],
  ['Abobo Gare Mairie → Treichville Gare de Bassam', [5.4205, -4.0175], [5.2988, -4.0043]],
  ['Riviera 2 → Adjamé Liberté', [5.3540, -3.9767], [5.3527, -4.0144]],
  ['Koumassi Grand Marché → Carrefour Aéroport', [5.3129, -3.9436], [5.2471, -3.9446]],
  ['Yopougon Niangon → CHU Angré', [5.3270, -4.0922], [5.3999, -3.9562]],
  ['Bingerville (Lycée) → Plateau (Cité administrative)', [5.3579, -3.8907], [5.3315, -4.0238]],
  ['Plateau → Treichville (de l\'autre côté de la lagune)', [5.3170, -4.0190], [5.3050, -4.0100]],
  ['Trajet très court (400 m)', [5.3540, -3.9767], [5.3560, -3.9740]],
];
const heure = (parseFloat(process.argv[2]) || 7.5) * 3600;
const hm = s => `${String(Math.floor(s / 3600)).padStart(2, '0')}h${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}`;
let pb = 0;
for (const [nom, a, b] of TRAJETS) {
  t = performance.now();
  const res = R.chercher({ lat: a[0], lon: a[1], nom: 'Départ' }, { lat: b[0], lon: b[1], nom: 'Arrivée' }, heure);
  const ms = performance.now() - t;
  console.log(`\n=== ${nom} — ${(distance(a[0], a[1], b[0], b[1]) / 1000).toFixed(1)} km à vol d'oiseau (${ms.toFixed(0)} ms)`);
  if (!res.itineraires.length) { console.log('   RIEN :', res.raison); pb++; continue; }
  for (const it of res.itineraires) {
    console.log(`  • ${Math.round(it.duree / 60)} min (arrivée ${hm(it.arrivee)}), ${it.marche} m à pied, ${it.vehicules} véhicule(s), ` +
      `${it.prix} F${it.prixInconnus ? ' + ' + it.prixInconnus + ' prix inconnu(s)' : ''} [${it.tags.join(', ')}]`);
    let fin = it.depart;
    for (const e of it.etapes) {
      if (e.type === 'marche') { console.log(`      à pied ${e.m} m (${Math.round(e.s / 60)} min) → ${e.a.nom}`); fin += e.s; }
      else {
        console.log(`      ${e.mode} ${e.code || ''} « ${e.nomLigne} » dir. ${e.direction} : ${e.de.nom} → ${e.a.nom}, attente ${Math.round(e.attente / 60)} min, ` +
          `${Math.round(e.duree / 60)} min, ${e.arrets.length - 1} arrêts, ${e.prix ?? '?'} F${e.aussi.length ? ' (aussi : ' + e.aussi.map(x => x.mode + ' ' + (x.code || x.nomLigne)).join(' ; ') + ')' : ''}`);
        fin += e.attente + e.duree;
        const g = R.trace(e.pat, e.i, e.j);
        const d0 = distance(g[0][0], g[0][1], e.de.lat, e.de.lon), d1 = distance(g[g.length - 1][0], g[g.length - 1][1], e.a.lat, e.a.lon);
        if (d0 > 260 || d1 > 260 || g.length < 2) { console.log(`      !! tracé incohérent (${d0.toFixed(0)} m / ${d1.toFixed(0)} m)`); pb++; }
      }
    }
    if (Math.abs(fin - it.arrivee) > 2) { console.log('      !! heures incohérentes', fin, it.arrivee); pb++; }
  }
}
console.log(pb ? `\n${pb} PROBLÈME(S)` : '\nTout est cohérent.');
process.exit(pb ? 1 : 0);
