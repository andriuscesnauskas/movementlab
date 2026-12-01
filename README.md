# Movement LAB

Administravimas veikia adresu `/`, studijos ekranas – `/wod`, klientų rezultatų lentelė – `/rezultatai`. Abu privatūs puslapiai naudoja tą pačią savininko sesiją.

## Automatinis diegimas

Svetainės pakeitimus įrašyk į `main` arba į ją sujunk pakeitimų užklausą. „GitHub Actions“ surenka svetainę, patikrina PHP failus ir išsaugo paruoštą versiją šakoje `hostinger`. Surinkimo eigą rodo [diegimų istorija](https://github.com/andriuscesnauskas/movementlab/actions/workflows/hostinger.yml).

„Hostinger“ kas minutę patikrina `hostinger` šaką. Paruoštus failus jis diegia į `public_html/admin`. Jei „GitHub“ patikra nepavyksta, serveryje toliau veikia ankstesnė versija. Įdiegtą `main` pakeitimo numerį rodo [svetainės versija](https://admin.movementlab.lt/revision.txt).

Treniruočių programos, klientų rezultatai ir prisijungimo duomenys saugomi privačiame `movementlab-private/studio.sqlite` faile greta `public_html`. Pakeitimus administravimo skiltyje galima išsaugoti bet kuriuo metu.

## Priežiūra

- Vietiniam surinkimui naudok `npm ci` ir `npm run build`. Svetainė naudoja PHP 8.3 ir PDO SQLite.
- Norėdamas grąžinti ankstesnį pakeitimą, į `main` įrašyk jį atšaukiantį `git revert`. Jis bus įdiegtas ta pačia tvarka.
- „Hostinger“ skiltyje „Cron užduotys“ įjungta viena kasminutė užduotis, paleidžianti `/bin/bash` su `movementlab-deploy/publish.sh`. Šis katalogas yra greta `public_html`. Jame laikoma privati diegimo būsena. Įdiegto scenarijaus kopija saugoma `ops/publish.sh`.
