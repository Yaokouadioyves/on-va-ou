# Contribuer à « On va où ? »

Merci ! Chaque prix, chaque ligne corrigée rend l'appli plus juste pour tout le monde.
Toutes les contributions sont relues avant d'être fusionnées ; une vérification automatique signale tout de suite les erreurs de format.

## Envoyer un prix

### Depuis l'appli (le plus simple)

1. Ouvrez une ligne (onglet **Lignes**) ou une étape d'itinéraire, et touchez son prix.
2. Tapez le prix que vous avez payé pour un trajet, en francs CFA.
3. Acceptez de le partager. GitHub s'ouvre sur un nouveau fichier déjà rempli dans `contributions/prix/`.
4. Ajoutez si vous voulez une remarque dans la dernière colonne (« 350 F aux heures de pointe », « prix jusqu'à Siporex seulement »…).
5. Cliquez sur **Commit changes…**, puis **Propose changes**, puis **Create pull request**.

Plusieurs prix d'un coup ? Corrigez-les tous dans l'appli, puis **À propos → Partager mes prix sur GitHub** : un seul fichier les regroupe.

### Directement sur GitHub

Créez un fichier dans [`contributions/prix/`](contributions/prix) (bouton **Add file → Create new file**), nommé par exemple `10179006-20261204.csv` :

```csv
ligne,nom,prix,date,remarque
10179006,Adjamé Liberté ↔ Treichville Gare de Bassam,300,2026-12-04,
```

| Colonne | Contenu |
|---|---|
| `ligne` | le n° de ligne, affiché en bas de la fiche de la ligne dans l'appli |
| `nom` | le nom de la ligne, pour la relecture |
| `prix` | le prix payé pour un trajet, en francs CFA, chiffres seulement |
| `date` | le jour où vous l'avez payé, au format AAAA-MM-JJ |
| `remarque` | facultatif, 200 caractères au plus ; entre guillemets s'il y a une virgule |

Un fichier peut contenir plusieurs lignes. Ne modifiez pas les fichiers des autres : ajoutez le vôtre, même si la ligne a déjà un prix. Le prix retenu est la médiane des relevés récents.

**Règles** : seulement des prix que vous avez payés ou vus vous-même, récemment (depuis 2024). Pas de prix recopiés d'un autre site.

## Signaler un problème

Utilisez les [formulaires de tickets](../../issues/new/choose) : ligne qui a changé ou disparu, ligne manquante, arrêt mal placé ou mal nommé, itinéraire absurde, idée.
Plus vous êtes précis (quartier, nom de la gare, heure, prix), plus c'est facile à corriger.

## Proposer du code

1. Faites une copie du dépôt (*fork*) et clonez-la.
2. Lancez l'appli : `python app/serveur.py` puis ouvrez http://localhost:8093/.
3. Pour voir les prix des contributeurs en local : `python outils/contributions.py --generer app/data/prix.json`.
4. Avant d'envoyer : `node app/test_moteur.mjs 7.5` doit finir par « Tout est cohérent ».
5. Ouvrez une pull request qui explique ce que vous avez changé et pourquoi, avec une capture d'écran si l'interface change.

Le code reste volontairement simple : pas de framework, pas de compilation, pas de dépendance à installer. Écrivez les textes de l'interface en français clair.
Si vous changez la liste des fichiers mis en cache, augmentez `VERSION` dans `app/sw.js`.

Vous utilisez une IA pour écrire votre code ? Pas de problème, mais relisez-le, testez-le et dites-le dans la pull request.

## Bon à savoir

- Votre première pull request doit être approuvée avant que la vérification automatique ne se lance : c'est une protection de GitHub, pas un refus.
- Les contributions sont publiées sous licence ODbL (données) ou MIT (code). Voir le [README](README.md#données-et-licences).
- Soyez bienveillant : voir le [code de conduite](CODE_OF_CONDUCT.md).
