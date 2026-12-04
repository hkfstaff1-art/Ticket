# Déploiement de Sésame sur Hostinger

Schéma standard HKF STAFF (voir `hkfstaffsarl/DEPLOIEMENT_AUTOMATIQUE.md`) : **GitHub Actions → SSH + rsync → Hostinger**.
Ce document ne contient aucun secret.

## Ce qu'il faut demander à Hostinger (ou faire dans hPanel)

| Élément | Valeur |
|---|---|
| **Sous-domaine (1 seul)** | `billetterie.hkfstaff.com` |
| Emplacement | hPanel → Domaines → Sous-domaines → créer `billetterie` sur `hkfstaff.com` (dossier proposé par défaut) |
| SSL | Certificat gratuit (Let's Encrypt) **activé** sur `billetterie.hkfstaff.com` |
| PHP | 8.4 (déjà la version du compte) |
| **Base de données** | **Aucune** : Sésame utilise SQLite (un fichier sur le serveur). Pas de base MySQL ni d'utilisateur à créer. |
| Tâche cron | **Aucune** |

Message prêt à envoyer :

> Bonjour, sur l'hébergement du domaine hkfstaff.com, pouvez-vous créer le sous-domaine **billetterie.hkfstaff.com** (dossier par défaut proposé par hPanel) et activer son **certificat SSL** gratuit ? Aucune base de données n'est nécessaire. Merci !

## Infrastructure

| Élément | Valeur |
|---|---|
| Code de l'application | `~/apps/sesame` (hors dossier web) |
| Dossier web du sous-domaine | `~/domains/hkfstaff.com/public_html/billetterie` → **lien symbolique** vers `~/apps/sesame/public` |
| Données | `~/apps/sesame/storage/` : `sesame.db`, `keys/` (clé de signature), `backups/`. **Jamais touché** par le déploiement. |
| Droits | `~/apps` et `~/apps/sesame` en `711` (sinon tout le site répond 404), `storage/` en `700` |

## Secrets et variables GitHub (`hkfstaff1-art/Ticket`)

| Type | Nom | Valeur |
|---|---|---|
| Secret | `SSH_HOST` / `SSH_PORT` / `SSH_USER` | accès SSH Hostinger (voir `DEPLOIEMENT_AUTOMATIQUE.md` §1, dépôt privé hkfstaffsarl) |
| Secret | `SSH_PRIVATE_KEY` | clé de déploiement HKF (déjà autorisée dans hPanel) |
| Secret | `SSH_KNOWN_HOSTS` | empreintes du serveur (`ssh-keyscan`) |
| Secret | `DEPLOY_PATH` | chemin absolu de `~/apps/sesame` |
| Variable | `APP_URL` | `https://billetterie.hkfstaff.com` |
| Variable | `PHP_BIN` | `php` |

Tant que `APP_URL` n'est pas défini, le job de déploiement est ignoré proprement (seuls les tests tournent).

## Déroulé d'un déploiement (automatique à chaque push sur `main`)

1. Tests : PHP 8.4 **sans sodium** (comme le serveur) + Node 24 → build, 26 tests.
2. Vérification serveur : PHP ≥ 8.4, pdo_sqlite, Ed25519, rsync.
3. Sauvegarde de la base (`storage/backups/`, 30 dernières conservées).
4. rsync du code (exclut `storage/`, `.env`, sources, tests).
5. `php bin/sesame migrate` (base + clé, idempotent).
6. Contrôles : `/api/health`, page de connexion, fichiers du rendu, et `/.htaccess`, `/app/Api.php`, `/storage/sesame.db` doivent répondre 403/404.

## Première installation (une seule fois, après le 1er déploiement)

```bash
SSH="ssh -i <clé> -p <port> <utilisateur>@<hôte>"   # valeurs : DEPLOIEMENT_AUTOMATIQUE.md §1
# Lier le sous-domaine au dossier public (le dossier créé par hPanel est mis de côté)
$SSH 'W=~/domains/hkfstaff.com/public_html/billetterie; [ -d $W ] && [ ! -L $W ] && mkdir -p ~/apps/_sauvegardes && mv $W ~/apps/_sauvegardes/billetterie-dossier-hpanel-origine; ln -sfn ~/apps/sesame/public $W'
# Compte administrateur (le mot de passe s'affiche une fois)
$SSH 'cd ~/apps/sesame && php bin/sesame create-admin admin'
```

## Commandes utiles (SSH, dans `~/apps/sesame`)

| Besoin | Commande |
|---|---|
| Mot de passe oublié | `php bin/sesame reset-password <identifiant>` |
| Nouvel admin | `php bin/sesame create-admin <identifiant>` |
| Sauvegarde manuelle | `php bin/sesame backup` |
| Rapatrier la sauvegarde sur le PC | `scp -r` de `apps/sesame/storage` vers un support sûr |

> ⚠ La **clé de signature** (`storage/keys/`) est unique : si elle est perdue, les tickets déjà envoyés ne peuvent plus être vérifiés.
> Rapatriez une copie de `storage/` sur un support sûr après les premières ventes, et la veille de l'événement.
