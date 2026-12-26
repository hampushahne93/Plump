# Plump

Kortspelet Plump i 3D. Spela mot bottar eller med polarna via en inbjudningslänk. Man kan hoppa in i ett parti som redan är igång.

## Köra på Render
Web Service, Build Command `npm install`, Start Command `npm start`. Inga miljövariabler behövs.

## Köra på egen dator
`npm install` och `npm start`, öppna sedan http://localhost:3000

## Ändra i spelet
Klientkoden ligger i `src/`. Efter en ändring: `npm install --include=dev` och `npm run bundle`. Tester: `npm test`.

## Tack till
- Figurer och rörelser: Microsoft Rocketbox (MIT), se `LICENS-Rocketbox.txt`
- Kortmotiv: Byron Knoll, Vector Playing Cards (public domain)
- 3D-motor: three.js (MIT). Golvtextur från three.js exempel
- Ljussättning: Poly Haven via pmndrs/assets (CC0)
- Typsnitt: Bricolage Grotesque (SIL Open Font License)
