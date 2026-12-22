<?php
declare(strict_types=1);

const VACATION_COACHES = ['Andrius','Ignas','Tomas','Vladas'];

function ensureVacations(PDO $db): void {
    $db->exec('CREATE TABLE IF NOT EXISTS vacation_plans (
        id INTEGER PRIMARY KEY AUTOINCREMENT, revision INTEGER NOT NULL,
        coach TEXT NOT NULL, start TEXT NOT NULL, end TEXT NOT NULL,
        cover TEXT NOT NULL, overrides TEXT NOT NULL
    )');
}

function vacationCoach(mixed $value): string {
    if (!in_array($value, VACATION_COACHES, true)) fail(400, 'Pasirink trenerį.');
    return $value;
}

function vacationRecords(PDO $db): array {
    $rows = query($db, 'SELECT * FROM vacation_plans ORDER BY start,coach,id')->fetchAll();
    foreach ($rows as &$row) {
        $row['cover'] = json_decode($row['cover'], true, 512, JSON_THROW_ON_ERROR);
        $row['overrides'] = json_decode($row['overrides'], false, 512, JSON_THROW_ON_ERROR);
    }
    return $rows;
}

function vacationView(PDO $db): array {
    return ['coaches'=>VACATION_COACHES, 'records'=>vacationRecords($db)];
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
function changeVacation(PDO $db, array $cmd): void {
    $type = $cmd['type'] ?? '';
    $coach = vacationCoach($cmd['coach'] ?? null);
    $id = $cmd['id'] ?? null;
    if ($id!==null) {
        if (!is_int($id) || $id<1) fail(400,'Netinkamas įrašas.');
        $old = query($db, 'SELECT coach,revision FROM vacation_plans WHERE id=?', [$id])->fetch();
        if (!$old || $old['revision']!==($cmd['revision']??null)) fail(409,'Šis įrašas jau pakeistas. Atnaujink kalendorių.');
        if ($old['coach']!==$coach) fail(409,'Įrašo treneris nesutampa. Atnaujink kalendorių.');
        if ($type==='delete') {
            query($db, 'DELETE FROM vacation_plans WHERE id=?', [$id]);
            return;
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
}
