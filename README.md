# Sésame by HKF

**Billetterie infalsifiable pour _La Dernière Vague_, la beach party de fin d'année de HKF Staff Group — samedi 2 janvier 2027, 14h, plage de Fidjrossè.**

Sésame génère des tickets signés, les envoie aux clients (WhatsApp, téléchargement, impression) et contrôle l'entrée avec un simple téléphone. **Chaque ticket ne passe qu'une seule fois** : les copies, les captures d'écran partagées et les faux faits sur Photoshop sont refusés.

![Ticket solo](docs/ticket-solo.png)
![Ticket couple](docs/ticket-couple.png)

| Tarif | Prix | Entrées |
|---|---|---|
| **Solo** (homme ou femme) | 3 000 FCFA | 1 |
| **Couple** | 5 000 FCFA | 2 (ensemble ou séparément) |

Le plan complet (noms, identité visuelle, modèle de sécurité, parcours, feuille de route) se trouve dans **[docs/PLAN.md](docs/PLAN.md)**.

---

## Comment c'est sécurisé, en 3 points

1. **QR signé** : le contenu du QR est signé avec une clé Ed25519 secrète. Un faux QR, ou un vrai QR modifié (par exemple Solo transformé en Couple), est détecté → **FAUX TICKET**.
2. **Registre central** : chaque ticket a un code unique (`DV-7KQ4-M9XA`). Au 1er scan, son compteur d'entrées est consommé de façon atomique → toute copie affiche **DÉJÀ UTILISÉ**, avec l'heure et l'agent de la 1re entrée.
3. **Un paiement = un ticket** : une référence de transaction ne peut servir qu'une fois. Tout est tracé dans le journal (ventes, téléchargements, scans, fraudes).

| Scan valide | Copie re-présentée |
|---|---|
| <img src="docs/scanner-valide.png" width="260"> | <img src="docs/scanner-deja-utilise.png" width="260"> |

---

## En ligne

**https://billetterie.hkfstaff.com** — hébergé chez Hostinger, déployé automatiquement à chaque push sur `main` (GitHub Actions).
Procédure, secrets et commandes serveur : **[docs/DEPLOIEMENT.md](docs/DEPLOIEMENT.md)**.

Après la première connexion :
1. **Mon profil** : changez le mot de passe admin, complétez vos infos.
2. **Paramètres** : date, heure et lieu définitifs (les tickets se redessinent avec les nouvelles infos).
3. **Équipe** : créez les comptes *vendeur* et *agent de contrôle* (mot de passe généré, affiché une seule fois).
4. **Nouveau ticket** : vendez !

### Sur téléphone : une application

Sésame s'installe comme une application (menu du navigateur → « Installer l'application », ou sur iPhone : Partager → « Sur l'écran d'accueil »).
Menu en bas : Accueil · Tickets · **Contrôle** (gros bouton central) · Vendre · Profil. Chaque membre (admin, vendeur, agent) a son profil : photo, nom, identifiant, téléphone, mot de passe (avec bouton afficher / cacher). La page **À propos** affiche la version.

### Tickets papier (vendus hors application)

**QR lu par un appareil photo ordinaire** : le QR est une adresse (`https://billetterie.hkfstaff.com/e#…`). Il ouvre la page publique de l'événement (affiche, infos, lien vidéo réglable dans Paramètres). La partie signée, après « # », n'est jamais envoyée au serveur, et la page ne dit rien du ticket. Seul le scanner de Sésame contrôle les tickets.

Pour les commerçants et points de vente : **Tickets papier** → choisir Solo ou Couple, le nombre de tickets, « remis à » → **Générer le lot** → **Télécharger le PDF** : 6 tickets uniques par page A4 (100 tickets = 17 pages, ou 4 par page en grand format), tickets bord à bord, trait de découpe en pointillés sur le bord exact de chaque ticket. On envoie ce PDF à l'imprimeur (A4 couleur, taille réelle 100 %).
Le ticket porte « Titulaire : **HKF Staff Group –** » suivi d'une ligne : le vendeur y écrit le nom du client au stylo lors de la vente.
Ces tickets ne sont **pas comptés dans la recette** (argent encaissé hors application), mais ont la **même sécurité** : code unique signé, une seule entrée par ticket, faux refusés. Un lot d'invendus rendu, perdu ou volé s'annule en un clic (« Annuler les invendus »).

### Où sont les données ?

Dans une base **SQLite** : un fichier sur le serveur (`~/apps/sesame/storage/sesame.db`) qui contient tickets, équipe et journal. Pas de MySQL à créer : PHP lit et écrit ce fichier directement. Il est sauvegardé automatiquement avant chaque mise à jour (30 dernières copies dans `storage/backups/`).

## Jour J : consignes aux agents

1. Connectez-vous sur votre téléphone : vous arrivez directement sur le scanner. Autorisez la caméra.
2. Visez le QR code, sur papier ou sur l'écran du client.
3. **Vert** : vérifiez le nom et l'empreinte (les 12 pastilles de couleur doivent être les mêmes que sur le ticket), puis touchez **FAIRE ENTRER**.
4. **Rouge** (*DÉJÀ UTILISÉ*, *FAUX TICKET*) : on refuse et on appelle un responsable.
5. **Orange** (*ANNULÉ*, *QR non reconnu*, *pas de réponse*) : on refuse et on vérifie avec un responsable.
6. QR abîmé : **Saisir un code** (le code est imprimé sous le QR).
7. Grosse affluence : activez **l'entrée automatique** (icône éclair).
8. Nuit sur la plage : icône **lampe** (sur les téléphones compatibles).

> Message à faire passer aux clients : *« Ne partagez pas votre ticket. Le premier qui le présente entre ; les suivants sont refusés. »*

---

## Développement

Prérequis : **PHP 8.4** (pdo_sqlite, openssl ou sodium) et **Node.js 22.13+** (build et tests uniquement).

```bash
npm install
php bin/sesame create-admin admin   # affiche le mot de passe
npm run dev                          # http://localhost:8000
npm test                             # 26 tests : copies, faux QR, concurrence, rôles, CSRF, rendu du QR…
```

```
app/                PHP : API, sessions, sécurité, base SQLite, pages
  Security.php      codes, signature Ed25519, mots de passe
  Api.php           toutes les routes
bin/sesame          outils serveur (migrate, create-admin, reset-password, backup, public-key, reset-data CONFIRMER)
public/             racine web : index.php, .htaccess, CSS, JS, images, polices
src/                dessin du ticket (SVG → PNG via resvg WebAssembly, dans le navigateur)
storage/            base SQLite + clé de signature (jamais publiés, jamais écrasés)
test/               tests de bout en bout (API PHP réelle) et de rendu
docs/               plan complet, déploiement
```
