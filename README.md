# Guide Préparateur

Appli mobile pour les préparateurs de commandes : chrono de mission selon le type et le nombre de colis, suivi du quota et de la prime (calculs repris de l'outil Quota colis), plan de l'entrepôt avec itinéraire en sens unique (serpent), signalements partagés, assistant hors ligne et quiz des process.

En ligne : https://naelbenahmed.github.io/mapprep/

## Installer sur le téléphone
Dans l'appli : Profil › Paramètres › Télécharger. Sinon :
- iPhone (Safari) : Partager › Sur l'écran d'accueil
- Android (Chrome) : ⋮ › Installer l'application

## Mises à jour
1. Ouvrir `tests/` (https://naelbenahmed.github.io/mapprep/tests/ ou en local) : tout doit être vert.
2. Lancer `./bump.sh` avant de publier : il change le numéro de version dans `version.json`, `sw.js` et `index.html`. Les téléphones se mettent à jour tout seuls à l'ouverture de l'appli.
3. Si `serveur/Code.gs` a changé : le recoller dans Apps Script puis Déployer › Gérer les déploiements › Modifier › Nouvelle version.

## Administrateurs
Colonne « admin » de l'onglet Comptes du Google Sheet (« oui » = administrateur), ou depuis l'appli (Profil › Administration › Comptes). Le nom du compte ne donne aucun droit.

## Fichiers
- `index.html` : structure de l'appli
- `css/app.css` : apparence (thème clair, mode nuit)
- `js/logique.js` : calculs sans écran (plan, sens de circulation, itinéraires, planning, FAQ, alertes, quiz) — testés par `tests/index.html`
- `js/app.js` : écrans et interactions
- `entrepot.json` : plan (Google Sheet « Plan Bis » : onglets Plan Epaux + Mapping_IDs)
- `serveur/Code.gs` : serveur Google Apps Script (comptes, signalements, plan commun, FAQ, annonces, allées)
- `sw.js`, `manifest.webmanifest`, icônes : installation et fonctionnement hors ligne
