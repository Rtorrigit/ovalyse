# Ovalyse

Analyse vidéo de rugby après le match : codage, playlists, dessins, export. Windows et Mac.

## Installer sur Windows

- `dist/Ovalyse-1.1.0-installation.exe` : installation classique.
- `dist/Ovalyse-1.1.0-portable.exe` : se lance sans installation, par exemple depuis une clé USB.

L'application n'est pas signée. Windows peut afficher « Windows a protégé votre ordinateur » : cliquez sur « Informations complémentaires », puis « Exécuter quand même ».

## Installer sur Mac

macOS 13 ou plus récent. Téléchargement, sans compte : https://github.com/Rtorrigit/ovalyse/releases/latest

- `Ovalyse-Mac-Apple-Silicon.dmg` : puces M1, M2, M3…
- `Ovalyse-Mac-Intel.dmg` : processeurs Intel.

L'application n'est pas signée par Apple : au premier lancement, macOS la bloque et il faut l'autoriser dans *Réglages Système* > *Confidentialité et sécurité* > *Ouvrir quand même*. Le guide à envoyer à l'utilisateur est `Guide Ovalyse pour Mac.pdf` (source : `guide/guide-mac.html`).

**Publier une nouvelle version Mac.** Changez `version` dans `package.json` et envoyez le code sur GitHub : un Mac en ligne fabrique les deux versions, teste la version Intel et les met en téléchargement si tout passe. Les liens du guide mènent toujours à la dernière version. Sur un Mac, `bash generer-mac.command` fabrique aussi l'application.

## Utilisation

1. **Importer la vidéo.** Bouton ou glisser-déposer. MP4 et MOV (H.264) sont lus directement ; pour les autres formats, Ovalyse propose une copie en MP4.
   - Match en deux fichiers : sélectionnez-les ensemble. Ovalyse les assemble dans une nouvelle vidéo, sans toucher aux originaux. Prévoyez autant d'espace libre que la taille des fichiers.
   - Première mi-temps déjà codée : *Vidéo du match* > *Ajouter la suite du match*. Les actions codées ne bougent pas.
   - Son illisible (AC3 des enregistrements TV, par exemple) : Ovalyse propose une copie avec un son lisible.
2. **Coder.** Lancez la lecture et cliquez sur les boutons, ou tapez leur lettre.
   - Durée prédéfinie : un clic crée l'action, avec quelques secondes avant et après.
   - Début / fin : un clic démarre, un clic arrête. Deux boutons d'un même groupe exclusif s'arrêtent l'un l'autre.
   - Labels : ils s'ajoutent à la dernière action codée ou sélectionnée, indiquée sous les boutons.
   - *Modifier les boutons* : créer, déplacer, redimensionner, régler. Menu *Fichier* pour enregistrer ou charger une fenêtre de codage.
3. **Sélectionner.** Dans la timeline (clic, Ctrl + clic, cadre, nom de ligne) ou dans l'onglet *Actions* (filtres et cases à cocher), puis *Ajouter à une playlist*.
4. **Monter la playlist.** Glissez les clips par leur poignée, décochez ceux à ignorer, tirez les bords pour rallonger ou raccourcir, dupliquez ou coupez. Le codage d'origine n'est jamais modifié.
5. **Dessiner.** Mettez en pause, choisissez un outil et dessinez. La lecture s'arrête 3 s sur le dessin ; durée et mode réglables à droite.
6. **Exporter.** Une seule vidéo ou un fichier par clip, dessins intégrés.
7. **Analyser.** L'écran *Statistiques* croise les actions et les labels. Cliquez sur un chiffre pour voir les clips, les lire à la suite ou les envoyer vers une playlist. Filtres par mi-temps et par label, pourcentages, part de possession, export pour Excel.

F1 affiche les raccourcis clavier. Le travail non enregistré est récupéré après un arrêt brutal.

## Limites de la V1.1

- Un match par projet : pas encore de playlist sur plusieurs matchs.
- Pas encore d'effectif de joueurs, un seul angle de caméra, pas de capture en direct.

## Développement

`npm install`, puis `npm start`. Tests : `npm test` (calculs) et `npm run test:app` (application réelle).

La vidéo est traitée par FFmpeg, inclus sous licence GPL. À prendre en compte avant toute vente ou diffusion du logiciel.
