# Movement LAB

Administravimas veikia adresu `/`, studijos ekranas – `/wod`, klientų rezultatų lentelė – `/rezultatai`. Abu privatūs puslapiai naudoja tą pačią savininko sesiją.

## Trenerių atostogos 2027

Administravimo puslapyje atidaryk [Atostogas](https://admin.movementlab.lt/atostogos). Skiltyje „Trenerių nuorodos“ prie kiekvieno trenerio vardo spausk „Kopijuoti“. Nuorodą perduok tik tam treneriui. Turintis nuorodą gali matyti visos komandos planus ir tvarkyti to trenerio įrašus. Administratoriaus slaptažodžio treneriams nereikia.

Jeigu nuoroda pateko kitam žmogui, paspausk šalia jos esantį panaikinimo mygtuką ir patvirtink. Ankstesnė nuoroda ir ja pradėtos sesijos nustos veikti. Vėl paspaudus „Kopijuoti“ bus sukurta nauja nuoroda.

Kalendoriuje pasirink vieną dieną arba nurodyk atostogų pradžią ir pabaigą imtinai. Pasirinktus pavaduotojus gali pakeisti atskiroms dienoms skiltyje „Pavadavimas pagal dienas“. Geltonas taškas žymi dieną, kuriai dar neparinktas pavaduotojas. Paspaudus trenerio vardą skiltyje „Komanda“, rodomos tik jo atostogos. Dienų skaičius apima ir savaitgalius.

Duomenys saugomi privačios duomenų bazės lentelėse `vacation_plans` ir `vacation_access`. Prieigos ir pavadavimų testus atskiroje laikinoje duomenų bazėje paleidžia `php tests/vacations.php`.

## Prisijungimas namuose

Prisijunk prie namų „Wi-Fi“, asmeninėje naršyklėje pažymėk „Įsiminti iki atsijungimo“ ir įvesk slaptažodį. Kiekvienoje naršyklėje tai atlik atskirai. Nepažymėjus šios parinkties, įprasta sesija galioja iki 12 valandų.

Kai atidarai puslapį iš įsiminto tinklo, svetainė atnaujina galiojantį slapuką dar 400 dienų. Tai taikoma ir anksčiau įsimintoms naršyklėms. Kol reguliariai naudojiesi svetaine, prisijungimas pratęsiamas automatiškai. Po ilgos pertraukos naršyklė gali būti pašalinusi slapuką.

Kiekvieną kartą serveris patikrina naršyklės slapuką ir viešą IP adresą. Pasikeitus IP adresui ar išvalius slapukus, reikės vėl prisijungti. Įsiminus naršyklę kitame tinkle, ankstesnis įsiminimas pakeičiamas. Mygtukas „Atsijungti“ panaikina įsiminimą toje naršyklėje. Pakeitus administravimo slaptažodį, visi įsiminimo slapukai nustoja galioti.

## Automatinis diegimas

Svetainės pakeitimus įrašyk į `main` arba į ją sujunk pakeitimų užklausą. „GitHub Actions“ surenka svetainę, patikrina PHP failus ir išsaugo paruoštą versiją šakoje `hostinger`. Surinkimo eigą rodo [diegimų istorija](https://github.com/andriuscesnauskas/movementlab/actions/workflows/hostinger.yml).

„Hostinger“ kas minutę patikrina `hostinger` šaką. Paruoštus failus jis diegia į `public_html/admin`. Jei „GitHub“ patikra nepavyksta, serveryje toliau veikia ankstesnė versija. Įdiegtą `main` pakeitimo numerį rodo [svetainės versija](https://admin.movementlab.lt/revision.txt).

Treniruočių programos, klientų rezultatai ir prisijungimo duomenys saugomi privačiame `movementlab-private/studio.sqlite` faile greta `public_html`. Pakeitimus administravimo skiltyje galima išsaugoti bet kuriuo metu.

## Priežiūra

- Vietiniam surinkimui naudok `npm ci` ir `npm run build`. Svetainė naudoja PHP 8.3 ir PDO SQLite.
- Norėdamas grąžinti ankstesnį pakeitimą, į `main` įrašyk jį atšaukiantį `git revert`. Jis bus įdiegtas ta pačia tvarka.
- „Hostinger“ skiltyje „Cron užduotys“ įjungta viena kasminutė užduotis, paleidžianti `/bin/bash` su `movementlab-deploy/publish.sh`. Šis katalogas yra greta `public_html`. Jame laikoma privati diegimo būsena. Įdiegto scenarijaus kopija saugoma `ops/publish.sh`.
