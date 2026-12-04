# On va où ?

**Les itinéraires en gbaka, wôrô-wôrô, bus SOTRA et bateau-bus à Abidjan.**
On tape d'où on part et où on va ; l'appli dit quoi prendre, où monter, où descendre, combien de temps ça dure et combien ça coûte.

👉 **Essayer : https://yaokouadioyves.github.io/on-va-ou/** (marche sur téléphone, s'installe sur l'écran d'accueil, fonctionne hors connexion)

<p align="center"><img src="docs/telephone.png" alt="L'appli sur téléphone" width="300"></p>

- 609 lignes : 341 wôrô-wôrô, 149 gbakas, 95 bus SOTRA, 8 Express, 9 Wibus, 7 bateaux-bus ;
- 6 480 arrêts et 6 200 lieux connus (quartiers, marchés, carrefours…) ;
- tout le calcul se fait dans le téléphone : pas de compte, pas de serveur, rien n'est envoyé.

## Le problème : les prix et les lignes changent

Les lignes ont été relevées sur le terrain en 2021 et en 2023. Depuis, des prix ont augmenté, des lignes ont bougé, d'autres sont apparues.
**285 lignes sur 609 n'ont aucun prix.** Personne ne peut tenir tout ça à jour seul ; à plusieurs, c'est facile : chacun connaît les lignes qu'il prend.

## Participer

Toutes les contributions passent par une *pull request* sur ce dépôt : elle est relue, vérifiée automatiquement, puis fusionnée, et l'appli est mise à jour dans la minute.
Votre nom apparaît alors dans la liste des contributeurs du projet.

### 1. Envoyer un prix (2 minutes, sans rien installer)

1. Dans l'appli, touchez le prix d'une ligne que vous connaissez (ou « inconnu — l'indiquer ») et tapez le prix que vous avez payé.
2. Acceptez de le partager : GitHub s'ouvre avec un fichier déjà rempli.
3. Cliquez sur **Commit changes… → Propose changes → Create pull request**. C'est tout.

Il faut un compte GitHub (gratuit). Le détail, et comment faire sans l'appli : [CONTRIBUTING.md](CONTRIBUTING.md).

### 2. Signaler une ligne qui a changé, un arrêt mal nommé, un itinéraire faux

Ouvrez un [ticket](../../issues/new/choose) : il y a un formulaire pour chaque cas. Mieux encore, corrigez-le vous-même par une pull request si vous savez où.

### 3. Améliorer le code

L'appli est un site statique en JavaScript sans framework ni étape de compilation : `app/index.html`, `app/app.js` (interface), `app/moteur.js` (calcul d'itinéraire).
Les tickets marqués [`bon premier ticket`](../../issues?q=is%3Aopen+label%3A%22bon+premier+ticket%22) sont faits pour commencer.

```
python app/serveur.py          # puis ouvrir http://localhost:8093/
node app/test_moteur.mjs 7.5   # 8 trajets types à 7 h 30
```

## Comment ça marche

| Dossier | Contenu |
|---|---|
| `app/` | l'appli (site statique publié sur GitHub Pages) |
| `app/data/reseau.json` | arrêts, lignes, parcours, fréquences et correspondances à pied |
| `contributions/prix/` | les prix envoyés par les contributeurs, un petit CSV par envoi |
| `outils/contributions.py` | vérifie ces CSV (à chaque pull request) et calcule le prix retenu par ligne |
| `outils/build_reseau.py` | refabrique `reseau.json` à partir des GTFS et d'OpenStreetMap |

Le prix affiché pour une ligne est la médiane des prix relevés dans l'année qui précède le relevé le plus récent ; à défaut, celui de 2021.
Le calcul d'itinéraire est un RAPTOR par tours, adapté aux lignes à fréquence (gbakas et wôrô-wôrô n'ont pas d'horaires) ; il répond en 30 ms environ.

## Données et licences

- **Gbakas et wôrô-wôrô (2023)** : eWarren et [DigitalTransport4Africa](https://digitaltransport4africa.org), licence [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/deed.fr). Données remises en forme (fréquences prolongées, noms nettoyés). **Pas d'usage commercial** sans l'accord de DigitalTransport4Africa : ce projet est non commercial.
- **Bus, Express, Wibus, bateaux et prix de 2021** : Jungle Bus, Systra et OpenStreetMap Côte d'Ivoire, projet financé par l'AFD pour le ministère des Transports, licence [ODbL](https://opendatacommons.org/licenses/odbl/) — © les contributeurs d'OpenStreetMap.
- **Rues, lieux et fond de carte** : © les contributeurs d'[OpenStreetMap](https://www.openstreetmap.org/copyright), ODbL.
- **Prix envoyés dans `contributions/`** : ODbL, comme OpenStreetMap. En envoyant un prix, vous acceptez qu'il soit diffusé sous cette licence.
- **Code** : licence MIT ([LICENSE](LICENSE)). Carte : [Leaflet](https://leafletjs.com) 1.9.4 (BSD-2).

## Contributeurs

Merci à toutes celles et ceux qui font vivre ce projet :

<a href="https://github.com/Yaokouadioyves/on-va-ou/graphs/contributors"><img src="https://contrib.rocks/image?repo=Yaokouadioyves/on-va-ou" alt="Contributeurs"></a>
