# Ready or Not Medieval : Maquette 2 joueurs

Maquette jouable dans le navigateur : **1 maire + 1 villageois** (hot-seat, chacun son tour sur le même téléphone ou chacun sur son écran), village médiéval face aux vagues de gobelins.

- Carte de 160 x 160 : forêts d'arbres individuels, rivière, montagne (pierre + fer), autels des marchands.
- Récolte arbre par arbre, portage limité à 10, dépôts (perso / clan / chantier), forge, conversion secrète en premium.
- Vague de gobelins le jour 2 à 20h00, victoire à la fin du jour 3.

## Jouer

Le site est publié par GitHub Pages à chaque push sur `main` (workflow `deploy.yml`).
Adresse : `https://<compte>.github.io/<depot>/`

## Installer sur téléphone (PWA)

**Android (Chrome)** : ouvrir l'adresse, menu ⋮ → « Installer l'application » (ou « Ajouter à l'écran d'accueil »). Le jeu apparaît comme une vraie application, plein écran, et fonctionne même hors ligne (service worker).

**iPhone (Safari)** : ouvrir l'adresse, bouton Partager → « Sur l'écran d'accueil ».

## Structure

- `index.html` : page unique (React 18 + Tailwind via CDN, JSX transpilé par Babel standalone).
- `app.js` : le jeu (moteur de simulation, carte SVG, interface).
- `manifest.webmanifest` + `sw.js` : installation PWA et cache hors ligne.
- `icons/gen-icons.js` : génère les icônes PNG (aucune dépendance, exécuté par le workflow de déploiement).

> Maquette v1 : carte 160x160, hot-seat maire + villageois.
