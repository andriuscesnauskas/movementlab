<?php
declare(strict_types=1);

const VACATION_COACHES = ['Andrius','Ignas','Tomas','Vladas'];

function ensureVacations(PDO $db): void {
    $db->exec('CREATE TABLE IF NOT EXISTS vacation_plans (
        id INTEGER PRIMARY KEY AUTOINCREMENT, revision INTEGER NOT NULL,
        coach TEXT NOT NULL, start TEXT NOT NULL, end TEXT NOT NULL,
        cover TEXT NOT NULL, overrides TEXT NOT NULL
    )');
    $db->exec('CREATE TABLE IF NOT EXISTS vacation_access (
        coach TEXT PRIMARY KEY, secret TEXT NOT NULL
    )');
}

function vacationCoach(mixed $value): string {
    if (!in_array($value, VACATION_COACHES, true)) fail(400, 'Pasirink trenerį.');
    return $value;
}

// Separate credentials for invitations and PHP sessions. Revoking a link invalidates both.
function vacationIdentity(PDO $db, mixed $credential, string $purpose): ?string {
    if (!is_string($credential) || !preg_match('/^[a-f0-9]{64}$/D', $credential)) return null;
    foreach (query($db, 'SELECT coach,secret FROM vacation_access') as $row) {
        if (hash_equals(hash_hmac('sha256', $purpose, $row['secret']), $credential)) return $row['coach'];
    }
    return null;
}

function vacationKey(PDO $db, string $coach, string $purpose): string {
    $secret = query($db, 'SELECT secret FROM vacation_access WHERE coach=?', [$coach])->fetchColumn();
    if (!$secret) fail(403, 'Ši nuoroda nebegalioja.');
    return hash_hmac('sha256', $purpose, $secret);
}

function vacationRecords(PDO $db): array {
    $rows = query($db, 'SELECT * FROM vacation_plans ORDER BY start,coach,id')->fetchAll();
    foreach ($rows as &$row) {
        $row['cover'] = json_decode($row['cover'], true, 512, JSON_THROW_ON_ERROR);
        $row['overrides'] = json_decode($row['overrides'], false, 512, JSON_THROW_ON_ERROR);
    }
    return $rows;
}

function vacationView(PDO $db, ?string $coach): array {
    $view = ['coaches'=>VACATION_COACHES, 'viewer'=>$coach, 'records'=>vacationRecords($db)];
    if ($coach === null) {
        $view['activeLinks'] = query($db, 'SELECT coach FROM vacation_access')->fetchAll(PDO::FETCH_COLUMN);
    }
    return $view;
}

function vacationDate(mixed $date): string {
    if (!is_string($date) || !preg_match('/^2027-(\d{2})-(\d{2})$/D', $date, $m)
        || !checkdate((int)$m[1], (int)$m[2], 2027)) fail(400, 'Pasirink 2027 metų datą.');
    return $date;
}

function vacationCover(mixed $names, string $coach): array {
    if (!is_array($names) || !array_is_list($names) || count($names)>3) fail(400, 'Patikrink pavaduojančius trenerius.');
    $selected = [];
    foreach ($names as $name) {
        if (vacationCoach($name)===$coach || in_array($name,$selected,true)) fail(400, 'Patikrink pavaduojančius trenerius.');
        $selected[] = $name;
    }
    return $selected;
}

function checkVacationOverlap(PDO $db, ?int $id, string $coach, string $start, string $end, array $cover, array $overrides): void {
    foreach (vacationRecords($db) as $other) {
        if ($other['id']===$id || $other['end']<$start || $other['start']>$end) continue;
        $name = $other['coach'];
        $date = max($start, $other['start']);
        if ($name===$coach) fail(409, "$date – $coach jau pažymėjo atostogas. Redaguok esamą įrašą.");
        $last = min($end, $other['end']);
        for ($d=new DateTimeImmutable($date); ($day=$d->format('Y-m-d'))<=$last; $d=$d->modify('+1 day')) {
            if (in_array($name, $overrides[$day] ?? $cover, true)) fail(409, "$day – $name atostogauja. Pasirink kitą pavaduotoją.");
            if (in_array($coach, $other['overrides']->{$day} ?? $other['cover'], true)) {
                fail(409, "$day – $coach jau paskirtas pavaduoti. Pirmiausia pakeiskite pavadavimą.");
            }
        }
    }
}

// Caller holds BEGIN IMMEDIATE so a second coach cannot introduce a conflict mid-save.
function changeVacation(PDO $db, array $cmd, ?string $viewer): ?string {
    $type = $cmd['type'] ?? '';
    $coach = vacationCoach($cmd['coach'] ?? null);
    if ($type==='link' || $type==='revoke') {
        if ($viewer!==null) fail(403, 'Nuorodas gali tvarkyti tik administratorius.');
        if ($type==='revoke') {
            query($db, 'DELETE FROM vacation_access WHERE coach=?', [$coach]);
            return null;
        }
        query($db, 'INSERT INTO vacation_access(coach,secret) VALUES(?,?) ON CONFLICT(coach) DO NOTHING',
            [$coach,bin2hex(random_bytes(32))]);
        return vacationKey($db, $coach, 'invite');
    }
    if ($viewer!==null && $viewer!==$coach) fail(403, 'Gali tvarkyti tik savo atostogas.');
    $id = $cmd['id'] ?? null;
    if ($id!==null) {
        if (!is_int($id) || $id<1) fail(400,'Netinkamas įrašas.');
        $old = query($db, 'SELECT coach,revision FROM vacation_plans WHERE id=?', [$id])->fetch();
        if (!$old || $old['revision']!==($cmd['revision']??null)) fail(409,'Šis įrašas jau pakeistas. Atnaujink kalendorių.');
        if ($old['coach']!==$coach) fail(403,'Negalima keisti kito trenerio įrašo.');
        if ($type==='delete') {
            query($db, 'DELETE FROM vacation_plans WHERE id=?', [$id]);
            return null;
        }
    }
    if ($type!=='save') fail(400,'Nežinomas veiksmas.');
    $start = vacationDate($cmd['start'] ?? null);
    $end = vacationDate($cmd['end'] ?? null);
    if ($end<$start) fail(400,'Pabaigos data negali būti ankstesnė už pradžią.');
    $cover = vacationCover($cmd['cover'] ?? null, $coach);
    $overrides = $cmd['overrides'] ?? [];
    if (!is_array($overrides) || count($overrides)>365) fail(400,'Patikrink pavadavimo datas.');
    foreach ($overrides as $date=>$names) {
        if (vacationDate($date)<$start || $date>$end) fail(400,'Pavadavimo data nepatenka į atostogų laikotarpį.');
        $overrides[$date] = vacationCover($names, $coach);
    }
    checkVacationOverlap($db, $id, $coach, $start, $end, $cover, $overrides);
    $params = [$start, $end, packed($cover), packed((object)$overrides)];
    if ($id===null) {
        query($db,'INSERT INTO vacation_plans(start,end,cover,overrides,coach,revision) VALUES(?,?,?,?,?,1)',[...$params,$coach]);
    } else {
        query($db,'UPDATE vacation_plans SET start=?,end=?,cover=?,overrides=?,revision=revision+1 WHERE id=?',[...$params,$id]);
    }
    return null;
}
