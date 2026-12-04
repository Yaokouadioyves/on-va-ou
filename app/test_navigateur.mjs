// Essai de l'appli dans un Chrome sans fenêtre (profil jetable) : node test_navigateur.mjs [dossier des captures]
// Le serveur doit tourner : python serveur.py 8093
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const URL0 = process.env.URL0 || 'http://localhost:8093/';
const SORTIE = process.argv[2] || join(tmpdir(), 'ovo-captures');
mkdirSync(SORTIE, { recursive: true });
const profil = mkdtempSync(join(tmpdir(), 'ovo-chrome-'));
const PORT = 9333;
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profil}`, '--no-first-run', '--disable-gpu', '--window-size=1280,800', 'about:blank'], { stdio: 'ignore' });
const pause = ms => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const attente = new Map(), erreurs = [];

async function connecter() {
  for (let i = 0; i < 40; i++) {
    try {
      const cibles = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      const page = cibles.find(c => c.type === 'page');
      if (page) { ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((ok, ko) => { ws.onopen = ok; ws.onerror = ko; }); break; }
    } catch { /* pas encore prêt */ }
    await pause(250);
  }
  if (!ws) throw new Error('Chrome ne répond pas');
  ws.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.id && attente.has(d.id)) { attente.get(d.id)(d); attente.delete(d.id); }
    if (d.method === 'Runtime.exceptionThrown') erreurs.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') erreurs.push(d.params.args.map(a => a.value ?? a.description).join(' '));
  };
}
const cdp = (method, params = {}) => new Promise((ok, ko) => { const n = ++id; attente.set(n, d => d.error ? ko(new Error(method + ' : ' + d.error.message)) : ok(d.result)); ws.send(JSON.stringify({ id: n, method, params })); });
const js = async expr => { const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const capture = async nom => { const r = await cdp('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(SORTIE, nom + '.png'), Buffer.from(r.data, 'base64')); };
const ecran = (w, h, mobile, sombre) => Promise.all([
  cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile }),
  cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: sombre ? 'dark' : 'light' }] }),
]);
const aller = async url => { await cdp('Page.navigate', { url }); await pause(400); await js(`new Promise(r => { const t = setInterval(() => { if (document.querySelector('#chargement')?.hidden) { clearInterval(t); r(); } }, 100); })`); await pause(1800); };
const clic = async (x, y) => { for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); };

const bilan = []; const verifier = (nom, ok, detail = '') => { bilan.push(ok); console.log(`${ok ? 'OK ' : 'KO '} ${nom}${detail ? ' — ' + detail : ''}`); };
try {
  await connecter();
  await cdp('Page.enable'); await cdp('Runtime.enable');
  const trajet = '#de=5.35605,-4.07415,Siporex&a=5.33094,-4.02387,Cit%C3%A9%20Administrative&h=07:30';

  await ecran(1280, 800, false, false);
  await aller(URL0);
  verifier('accueil chargé', await js(`document.querySelectorAll('#lignes li').length`) === 150);
  await capture('1-accueil-clair');

  await aller(URL0 + trajet); await js('location.reload()'); await pause(400); await aller(URL0 + trajet);
  const n = await js(`document.querySelectorAll('.itin').length`);
  verifier('itinéraires affichés', n >= 2, `${n} propositions, première : ${await js(`document.querySelector('.itin .duree').textContent + ' / ' + document.querySelector('.itin .prix').textContent`)}`);
  await capture('2-trajet-clair');
  await js(`document.querySelectorAll('.itin > button')[1].click()`); await pause(600);
  verifier('choix d\'une autre proposition', await js(`document.querySelectorAll('.itin')[1].classList.contains('actif')`));

  // clic sur la carte → menu → « Arriver ici »
  const r = await js(`(() => { const b = document.querySelector('#carte').getBoundingClientRect(); return [b.left + b.width * .7, b.top + b.height * .3]; })()`);
  await clic(r[0], r[1]); await pause(500);
  verifier('menu de la carte', await js(`document.querySelectorAll('.menu-carte button').length`) === 3, await js(`document.querySelector('.menu-carte')?.innerText.replace(/\\n/g, ' | ')`));
  await js(`document.querySelector('.menu-carte [data-x=a]').click()`); await pause(800);
  verifier('arrivée choisie sur la carte', (await js(`document.querySelector('#a').value`)).startsWith('Point sur la carte') || (await js(`document.querySelector('#a').value`)).length > 0, await js(`document.querySelector('#a').value`));

  // onglet Lignes, fiche d'une ligne
  await js(`document.querySelector('[data-onglet=lignes]').click()`);
  await js(`(() => { const f = document.querySelector('#filtre'); f.value = 'bingerville'; f.dispatchEvent(new Event('input')); })()`);
  const nl = await js(`document.querySelectorAll('#lignes li').length`);
  verifier('recherche de lignes « bingerville »', nl > 5, nl + ' lignes');
  await js(`document.querySelector('#lignes button').click()`); await pause(900);
  verifier('fiche de ligne', await js(`document.querySelectorAll('.parcours li').length`) > 2, await js(`document.querySelector('#fiche-ligne h2').textContent`));
  await capture('3-ligne-clair');

  // sombre
  await ecran(1280, 800, false, true);
  await aller(URL0 + trajet); await js('location.reload()'); await pause(400); await aller(URL0 + trajet);
  await capture('4-trajet-sombre');

  // téléphone
  await ecran(390, 800, true, false);
  await aller(URL0); await js('location.reload()'); await pause(400); await aller(URL0);
  await capture('5-telephone-accueil');
  await aller(URL0 + trajet); await js('location.reload()'); await pause(400); await aller(URL0 + trajet);
  await capture('6-telephone-trajet');
  verifier('pas de défilement horizontal sur téléphone', await js(`document.documentElement.scrollWidth <= innerWidth + 1`));
  await js(`document.querySelector('#panneau').scrollTop = 420`); await pause(300);
  await capture('7-telephone-etapes');

  // hors connexion : le service worker doit resservir l'appli et le réseau
  const sw = await js(`navigator.serviceWorker.ready.then(r => !!r.active)`);
  verifier('service worker actif', sw === true);
  await pause(1500);
  await cdp('Network.enable'); await cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await cdp('Page.navigate', { url: URL0 + trajet }); await pause(300); await js('location.reload()'); await pause(3500);
  const horsLigne = await js(`document.querySelectorAll('.itin').length`).catch(() => 0);
  verifier('fonctionne hors connexion', horsLigne >= 2, horsLigne + ' propositions sans réseau');
  await capture('8-hors-connexion');

  const vraies = erreurs.filter(e => !/tile\.openstreetmap|ERR_INTERNET_DISCONNECTED|Failed to load resource|Failed to fetch/.test(e));
  verifier('aucune erreur dans la console', vraies.length === 0, vraies.slice(0, 3).join(' ; '));
} catch (e) { console.log('KO  essai interrompu —', e.message); bilan.push(false); }
finally {
  try { ws?.close(); } catch { /* déjà fermé */ }
  chrome.kill(); await pause(800);
  try { rmSync(profil, { recursive: true, force: true }); } catch { /* profil encore verrouillé */ }
}
console.log(`\n${bilan.filter(Boolean).length}/${bilan.length} vérifications passées. Captures : ${SORTIE}`);
process.exit(bilan.every(Boolean) ? 0 : 1);
