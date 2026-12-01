# Movement LAB

Administravimas veikia adresu `/`, studijos ekranas – `/wod`, klientų rezultatų lentelė – `/rezultatai`. Abu privatūs puslapiai naudoja tą pačią savininko sesiją.

## Diegimas

Naudojama PHP 8.1 arba naujesnė versija, PDO SQLite ir Apache arba LiteSpeed perrašymo taisyklės. `npm ci` ir `npm run build` paruošia failus kataloge `hostinger/`. Šio katalogo turinys sudaro diegimo šaką `hostinger`.

Po pakeitimų įrašyk atnaujintus failus į `main`. Diegimo šakos darbo katalogą sukurk komanda `git worktree add ../movementlab-deploy hostinger`. Jame paleisk `git restore --source=main:hostinger --staged --worktree -- .`, patikrink `git diff --cached` ir įrašyk bei išsiųsk pakeitimus į `origin/hostinger`. Šios šakos turinį įkelk į subdomeno katalogą `public_html/admin`.

Privati `studio.sqlite` duomenų bazė laikoma kataloge `movementlab-private`, greta `public_html`. Kelią taip pat galima nurodyti kintamuoju `MOVEMENTLAB_DATABASE`. Duomenų bazėje saugomi klientai, rezultatai, treniruočių programa ir savininko slaptažodžio maiša. Prieš perkeliant ar atkuriant patikrink kopiją ir pasirinktą katalogą.
