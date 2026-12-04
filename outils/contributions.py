"""Vérifie les prix envoyés par les contributeurs et prépare app/data/prix.json.

Chaque contribution est un petit fichier CSV dans contributions/prix/ :

    ligne,nom,prix,date,remarque
    10179006,Adjamé Liberté ↔ Treichville Gare de Bassam,300,2026-12-04,

- ligne    : identifiant de la ligne, affiché dans l'appli (fiche de la ligne)
- nom      : nom de la ligne, pour aider la relecture (pas utilisé dans le calcul)
- prix     : prix payé pour un trajet, en francs CFA
- date     : jour où ce prix a été payé (AAAA-MM-JJ)
- remarque : facultatif (« 350 F aux heures de pointe », « prix jusqu'à Siporex »…)

Usage :
    python outils/contributions.py                      vérifie tous les fichiers
    python outils/contributions.py --generer FICHIER    vérifie puis écrit le prix retenu par ligne
Sortie : code 1 s'il y a une erreur, avec un message en français pour chaque ligne fautive.
Aucune dépendance : bibliothèque standard de Python 3.9+.
"""
import csv, datetime, json, re, statistics, sys
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
DOSSIER = RACINE / 'contributions' / 'prix'
RESEAU = RACINE / 'app' / 'data' / 'reseau.json'
COLONNES = ['ligne', 'nom', 'prix', 'date', 'remarque']
PRIX_MIN, PRIX_MAX = 25, 10000
DATE_MIN = datetime.date(2024, 1, 1)        # un prix plus ancien n'apprend rien de plus que les relevés de 2021
FENETRE = 365                               # jours : on retient les prix de la dernière année de relevés
NOM_FICHIER = re.compile(r'^[0-9A-Za-z_-]{1,80}\.csv$')


def charger_lignes():
    d = json.loads(RESEAU.read_text(encoding='utf-8'))
    return {r['o']: r for r in d['routes']}


def lire_fichier(chemin, lignes, aujourd_hui):
    """Renvoie (relevés valides, erreurs, avertissements) pour un fichier."""
    nom = chemin.relative_to(RACINE).as_posix()
    rel, err, avert = [], [], []
    if not NOM_FICHIER.match(chemin.name):
        err.append(f'{nom} : nom de fichier refusé (lettres, chiffres, - et _ seulement, extension .csv).')
        return rel, err, avert
    try:
        texte = chemin.read_text(encoding='utf-8-sig')
    except UnicodeDecodeError:
        return rel, [f'{nom} : le fichier doit être enregistré en UTF-8.'], avert
    lecteur = csv.reader(texte.splitlines())
    entete = next(lecteur, None)
    if entete is None:
        return rel, [f'{nom} : fichier vide.'], avert
    if [c.strip().lower() for c in entete] != COLONNES:
        return rel, [f'{nom} : la première ligne doit être exactement « {",".join(COLONNES)} ».'], avert
    for num, champs in enumerate(lecteur, start=2):
        if not any(c.strip() for c in champs):
            continue
        ou = f'{nom}, ligne {num}'
        if len(champs) != len(COLONNES):
            err.append(f'{ou} : {len(champs)} colonnes au lieu de {len(COLONNES)} (un nom qui contient une virgule doit être entre guillemets).')
            continue
        ligne, nom_ligne, prix, date, remarque = (c.strip() for c in champs)
        if ligne not in lignes:
            err.append(f'{ou} : la ligne « {ligne} » n\'existe pas. L\'identifiant est affiché dans la fiche de la ligne, dans l\'appli.')
            continue
        if not re.fullmatch(r'\d{2,5}', prix) or not PRIX_MIN <= int(prix) <= PRIX_MAX:
            err.append(f'{ou} : prix « {prix} » refusé (un nombre entier de francs CFA, entre {PRIX_MIN} et {PRIX_MAX}, sans espace ni « F »).')
            continue
        try:
            jour = datetime.date.fromisoformat(date)
        except ValueError:
            err.append(f'{ou} : date « {date} » refusée (format AAAA-MM-JJ, par exemple 2026-12-04).')
            continue
        if jour > aujourd_hui + datetime.timedelta(days=1):
            err.append(f'{ou} : la date {date} est dans le futur.')
            continue
        if jour < DATE_MIN:
            err.append(f'{ou} : la date {date} est trop ancienne (prix relevés depuis {DATE_MIN.isoformat()} seulement).')
            continue
        if len(remarque) > 200:
            err.append(f'{ou} : remarque trop longue ({len(remarque)} caractères, 200 au plus).')
            continue
        r = lignes[ligne]
        if r.get('p') and not r['p'] / 3 <= int(prix) <= r['p'] * 3:
            avert.append(f'{ou} : {prix} F pour « {r["n"]} », très loin du prix de 2021 ({r["p"]} F). À vérifier avant de fusionner.')
        rel.append({'ligne': ligne, 'prix': int(prix), 'date': jour, 'fichier': nom})
    return rel, err, avert


def prix_retenus(releves):
    """Par ligne : médiane des prix relevés dans l'année qui précède le relevé le plus récent."""
    par_ligne = {}
    for r in releves:
        par_ligne.setdefault(r['ligne'], []).append(r)
    sortie = {}
    for ligne, rs in sorted(par_ligne.items()):
        dernier = max(r['date'] for r in rs)
        recents = [r for r in rs if (dernier - r['date']).days <= FENETRE]
        sortie[ligne] = {'p': int(statistics.median_low(r['prix'] for r in recents)),
                         'd': dernier.isoformat(), 'n': len(recents)}
    return sortie


def main(argv):
    sortie = None
    if argv[:1] == ['--generer']:
        if len(argv) != 2:
            sys.exit('Usage : python outils/contributions.py --generer app/data/prix.json')
        sortie = Path(argv[1])
    elif argv:
        sys.exit(__doc__)
    sys.stdout.reconfigure(encoding='utf-8')
    lignes = charger_lignes()
    aujourd_hui = datetime.date.today()
    fichiers = sorted(p for p in DOSSIER.iterdir() if p.name.lower() != 'lisezmoi.md') if DOSSIER.exists() else []
    releves, erreurs, avertissements = [], [], []
    for f in fichiers:
        if f.is_dir():
            erreurs.append(f'{f.relative_to(RACINE).as_posix()} : pas de sous-dossier dans contributions/prix.')
            continue
        r, e, a = lire_fichier(f, lignes, aujourd_hui)
        releves += r; erreurs += e; avertissements += a
    for a in avertissements:
        print('ATTENTION', a)
    for e in erreurs:
        print('ERREUR', e)
    retenus = prix_retenus(releves)
    print(f'{len(fichiers)} fichier(s), {len(releves)} prix valides, {len(retenus)} ligne(s) avec un prix relevé, {len(erreurs)} erreur(s).')
    if erreurs:
        return 1
    if sortie:
        sortie.parent.mkdir(parents=True, exist_ok=True)
        sortie.write_text(json.dumps(retenus, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        print(f'Écrit : {sortie}')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
