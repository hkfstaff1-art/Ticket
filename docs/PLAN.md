# Sésame by HKF — Plan complet

> Outil de génération, d'envoi et de contrôle de tickets infalsifiables
> pour **La Dernière Vague**, la beach party de fin d'année de HKF Staff.

---

## 1. Les noms

### L'événement : **La Dernière Vague**
- **Plage** : la vague, la mer, le coucher de soleil.
- **Fin d'année** : la *dernière* vague de 2026, celle qui emporte l'année.
- **Ton** : chaleureux et festif, avec du caractère, sans être « pagailleux » ni corporate.
- Accroche : *« Beach party de fin d'année »*. Signature : *« HKF Staff présente »*.

Autres pistes si l'équipe veut choisir : *Sable & Bulles*, *Sunset HKF*, *HKF Beach Club 26*, *Golden Hour by HKF*.
Le nom se change en 10 secondes dans **Paramètres** : tous les tickets suivent automatiquement.

### L'outil : **Sésame**
« Sésame, ouvre-toi » : le ticket est le mot de passe qui ouvre la porte, une seule fois.
Logo : un ticket vert HKF percé d'une serrure, sur fond bleu nuit HKF, avec une vague (fichier `public/img/logo-sesame.svg`).

### Identité visuelle
| Rôle | Couleur |
|---|---|
| Bleu nuit HKF (fond, textes) | `#002946` / `#0A4A7D` |
| Vert HKF (Solo, actions) | `#66BD45` |
| Corail (Couple) | `#FF7A59` |
| Or coucher de soleil (titre) | `#FFC857` → `#FF9F43` |
| Crème (talon du ticket) | `#FFF8EC` |

Typographies : **Fraunces** Black Italic (titres), **DM Sans** (texte : c'est la police du badge de la mascotte).
Mascotte HKF : « joie » sur le ticket, « pouce levé » quand un ticket est valide, « stop » quand c'est une fraude.

---

## 2. Le problème à résoudre

| Fraude | Exemple | Parade dans Sésame |
|---|---|---|
| Faux ticket fabriqué | Quelqu'un refait le ticket dans Photoshop et le vend | Le QR est **signé (Ed25519)** avec une clé secrète qui ne quitte jamais le serveur. Un QR inventé ou modifié est détecté : **FAUX TICKET**. |
| Copie d'un vrai ticket | Le client imprime 5 fois son ticket et les distribue | Chaque ticket a un **identifiant unique** et un **compteur d'entrées** en base. Au 1er scan il est consommé ; les copies affichent **DÉJÀ UTILISÉ** + l'heure et l'agent de la 1re entrée. |
| Deux copies scannées en même temps à deux portes | Deux complices passent par deux agents différents | La validation est une **opération atomique** en base : un seul des deux passe (testé). |
| Ticket SOLO transformé en COUPLE | Modification du type sur le QR | Le type est inclus dans la signature : toute modification casse la signature. |
| Deux tickets pour un seul paiement | Vendeur distrait ou malhonnête | Une **référence de transaction** ne peut servir qu'une fois (contrainte unique). Paiement mobile = référence obligatoire. |
| Code tapé au hasard | « DV-1234-5678 » | 40 bits d'aléa : 1 chance sur 1 000 milliards. Tentatives journalisées. |
| Ticket remboursé / perdu / fuité | | L'admin l'**annule** : il est refusé au scan. |
| Compte d'un agent volé | | Mots de passe hachés (scrypt), sessions révocables, désactivation instantanée, limitation des tentatives de connexion. |

### Pourquoi c'est solide
1. **Le QR seul ne suffit jamais** : il faut une signature valide **ET** un ticket présent dans le registre **ET** des entrées restantes.
2. Même si un faussaire volait la clé, il ne pourrait pas créer de ticket qui *existe en base*.
3. Même si quelqu'un copiait parfaitement un vrai ticket, la copie serait refusée car le vrai est déjà passé (ou inversement : c'est pour ça qu'il faut dire aux clients de **ne jamais partager** leur ticket).

### Éléments visibles sur chaque ticket
- QR code signé (le seul élément *décisif*)
- Code unique `DV-XXXX-XXXX` + numéro de série `N° 0042`
- Nom du titulaire (l'agent le voit aussi à l'écran ; il peut demander une pièce en cas de doute)
- **Empreinte** : 12 pastilles de couleur calculées à partir du code. L'écran de l'agent affiche la même : si elles diffèrent, le papier a été trafiqué.
- Guilloches (vagues fines) dont la forme est propre à chaque ticket
- Micro-texte répétant le code en bas du ticket

---

## 3. Le parcours

### Vente (avant l'événement)
1. Le client paie (espèces, MTN MoMo, Moov Money, Celtiis Cash, virement).
2. Le vendeur ouvre **Nouveau ticket** : Solo 3 000 FCFA ou Couple 5 000 FCFA, nom, téléphone, moyen de paiement, référence de la transaction.
3. **Générer** : le ticket PNG (horizontal, format billet) est créé et signé.
4. Envoi :
   - **Partager l'image** (sur téléphone) : ouvre WhatsApp avec l'image et le message déjà prêts ;
   - **Message WhatsApp** : ouvre la conversation du client avec le texte, on joint l'image téléchargée ;
   - **Télécharger** / **Imprimer** si le client veut un ticket papier.

### Contrôle (jour J)
1. Chaque agent se connecte sur son téléphone → arrive directement sur le **scanner**.
2. Il vise le QR (papier ou écran du client).
3. Écran **vert** : nom, type, empreinte → bouton **FAIRE ENTRER** (couple : *les 2* ou *1 seule personne*, l'autre peut arriver plus tard).
4. Écran **rouge** : *DÉJÀ UTILISÉ* / *FAUX TICKET* → refuser. Écran **orange** : *ANNULÉ*, *QR non reconnu*.
5. Mode **entrée automatique** (éclair) pour les gros flux : un ticket valide est validé sans appuyer.
6. Lampe torche intégrée (plage de nuit), saisie manuelle du code si le QR est abîmé.
7. Compteur en direct : personnes entrées / attendues.

---

## 4. Fonctionnalités

| Module | Contenu | Rôles |
|---|---|---|
| Tableau de bord | Recette, tickets solo/couple, entrées en direct, tentatives de fraude, recette par moyen de paiement et par vendeur, dernières alertes | admin, vendeur |
| Nouveau ticket | Formulaire, aperçu, génération, envoi WhatsApp / partage / téléchargement / impression | admin, vendeur |
| Tickets | Recherche (nom, code, téléphone, référence, n°), filtres, détail + historique, ré-envoi, annulation / rétablissement, export CSV | admin (vendeur sans annulation ni export) |
| Contrôle d'entrée | Scanner caméra, saisie manuelle, entrée auto, lampe, compteur | admin, agent |
| Équipe | Création de comptes (mot de passe généré), modification (nom, identifiant, téléphone, rôle), désactivation, réinitialisation | admin |
| Tickets papier | Lots de 1 à 300 tickets sans nom (« HKF Staff Group – » + ligne à remplir à la main), hors recette, remis à un commerçant ; PDF A4 à envoyer à l'imprimeur (6 ou 4 tickets uniques par page, bord à bord, trait de découpe en pointillés sur le bord de chaque ticket) ; annulation des invendus ; impressions tracées | admin |
| Correction d'un ticket | Nom(s), téléphone ; moyen de paiement et N° de transaction (admin). Type, code et N° jamais modifiables (scellés dans le QR). Tracé au journal | admin, vendeur |
| Mon profil | Nom, identifiant, téléphone, mot de passe, installation de l'application | tous |
| À propos | Version, événement, explication de la sécurité | tous |
| Application mobile (PWA) | Installable, menu en bas avec le Contrôle en bouton central | tous |
| Journal & alertes | Toutes les actions tracées (ventes, téléchargements, scans, fraudes, connexions) | admin |
| Paramètres | Nom, accroche, date, heure, lieu, prix, devise, ouverture des ventes, aperçu du ticket | admin |

---

## 5. Architecture technique

```
Navigateur (admin / vendeur / agent)          https://billetterie.hkfstaff.com
   │  ├─ dessin du ticket : SVG → PNG (resvg WebAssembly + polices embarquées)
   │  └─ scanner : caméra + BarcodeDetector / jsQR
   │  HTTPS, cookie de session HttpOnly SameSite=Strict
   ▼
Hostinger (LiteSpeed, PHP 8.4) ── SQLite (storage/sesame.db)
   └── Signature Ed25519 (storage/keys/, hors dossier web, jamais exposée)
```

- Stack identique aux autres projets HKF sur Hostinger : PHP 8.4, déploiement GitHub Actions → SSH + rsync.
- **Aucune base MySQL** : SQLite en un seul fichier ; sauvegarde automatique avant chaque déploiement.
- Le serveur signe et vérifie ; le navigateur dessine l'image (rendu identique sur tous les appareils).
- Format QR : `HKF1.<code>.<série>.<S|C>.<signature>` (≈110 caractères, lisible même après compression WhatsApp : testé).

### Sécurité applicative
- Mots de passe : Argon2id ; temps de réponse identique si l'utilisateur n'existe pas.
- Limitation : 8 essais / 15 min par identifiant, 30 par IP ; 120 scans / min par agent.
- Sessions : jeton aléatoire 256 bits, seul son hash est stocké ; expiration 14 h ; purge à la désactivation / changement de rôle / changement de mot de passe.
- CSRF : cookie SameSite=Strict + en-tête obligatoire `X-Sesame` + contrôle de l'Origin.
- XSS : CSP stricte (`script-src 'self'`, aucun script ni style inline), échappement systématique (HTML, SVG).
- En-têtes : HSTS (prod), X-Frame-Options DENY, nosniff, Referrer-Policy no-referrer, Permissions-Policy.
- Export CSV protégé contre l'injection de formules Excel.
- Moindre privilège : un agent ne voit ni téléphones ni paiements.
- Tests automatisés de toutes les fraudes ci-dessus (`npm test`), exécutés à chaque push dans GitHub Actions, avec la même configuration PHP que le serveur.

---

## 6. Feuille de route (évolutions possibles)

| Priorité | Évolution |
|---|---|
| Avant la vente | Fixer date, heure et lieu dans Paramètres ; créer les comptes vendeurs et agents |
| Option | **Paiement en ligne** (FedaPay / KkiaPay / MTN MoMo API) : le ticket serait généré et envoyé automatiquement après paiement confirmé |
| Option | Envoi automatique par WhatsApp Business API ou e-mail |
| Option | **Mode hors ligne** du scanner (vérification de signature avec la clé publique + synchronisation) si le réseau est mauvais sur la plage |
| Option | Tickets « Invité » gratuits, quotas par vendeur, bracelets après entrée (sortie / ré-entrée) |
| Option | Affiche de l'événement assortie au ticket |
