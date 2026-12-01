<?php
declare(strict_types=1);

function fail(int $status, string $message): never {
    throw new DomainException($message, $status);
}

function database(): PDO {
    $filename = getenv('MOVEMENTLAB_DATABASE');
    if (!$filename) {
        $base = __DIR__;
        while ($base !== dirname($base) && basename($base) !== 'public_html') {
            $base = dirname($base);
        }
        if (basename($base) !== 'public_html') fail(503, 'Reikia prijungti studijos duomenų bazę.');
        $filename = dirname($base) . '/movementlab-private/studio.sqlite';
    }
    if (!is_file($filename) || !is_readable($filename)) fail(503, 'Studijos duomenys dar perkeliami.');
    $db = new PDO('sqlite:' . $filename, null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    $db->exec('PRAGMA foreign_keys=ON');
    $db->exec('PRAGMA busy_timeout=5000');
    return $db;
}

function query(PDO $db, string $sql, array $params = []): PDOStatement {
    $s = $db->prepare($sql);
    $s->execute($params);
    return $s;
}

function packed(mixed $value): string {
    return json_encode($value, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
}

function transact(PDO $db, callable $action): mixed {
    $db->exec('BEGIN IMMEDIATE');
    try {
        $result = $action();
        $db->exec('COMMIT');
        return $result;
    } catch (Throwable $e) {
        $db->exec('ROLLBACK');
        throw $e;
    }
}

function nowMs(): int { return (int)floor(microtime(true) * 1000); }
const HOUR_MS = 3600000;
const DAYS = ['a', 'b', 'c'];

function getProgram(PDO $db): array {
    $seed = json_decode(query($db, "SELECT value FROM studio_config WHERE name='seed'")->fetchColumn(), true, 512, JSON_THROW_ON_ERROR);
    $warmup = ['revision'=>0, 'value'=>$seed['warmup']];
    $screen = ['revision'=>0, 'value'=>['day'=>'a','remaining'=>HOUR_MS,'endsAt'=>null]];
    $programs = [];
    foreach (DAYS as $day) $programs[$day] = ['revision'=>0, 'value'=>$seed[$day]];
    $rows = query($db, 'SELECT section,revision,payload FROM workout_records WHERE owner=(SELECT user_id FROM board_owner WHERE id=1)')->fetchAll();
    foreach ($rows as $row) {
        $key = $row['section'];
        $record = ['revision'=>(int)$row['revision'], 'value'=>json_decode($row['payload'],true,512,JSON_THROW_ON_ERROR)];
        if ($key === 'screen') $screen = $record;
        elseif ($key === 'warmup') $warmup = $record;
        elseif (in_array($key,DAYS,true)) $programs[$key] = $record;
    }
    $shared = query($db,'SELECT revision,payload FROM studio_screen WHERE id=1')->fetch();
    if ($shared) $screen = ['revision'=>(int)$shared['revision'], 'value'=>json_decode($shared['payload'],true,512,JSON_THROW_ON_ERROR)];
    if (!$warmup['revision']) foreach ($programs as $record) {
        $legacy = $record['value']['warmup'] ?? null;
        if ($legacy !== null && $legacy != $warmup['value']) { $warmup['value'] = $legacy; break; }
    }
    foreach (DAYS as $day) $programs[$day]['value']['warmup'] = $warmup['value'];
    return ['programs'=>$programs, 'warmup'=>$warmup, 'screen'=>$screen, 'now'=>nowMs()];
}

function tvSnapshot(array $state): array {
    $screen = $state['screen']['value'];
    $titles = array_map(fn($record) => $record['value']['title'], $state['programs']);
    return ['program'=>$state['programs'][$screen['day']]['value'], 'dayTitles'=>$titles,
        'screen'=>$screen, 'screenRevision'=>$state['screen']['revision'], 'now'=>$state['now']];
}

function saveScreen(PDO $db, array $screen, int $revision): void {
    query($db,'INSERT INTO studio_screen(id,revision,payload) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,payload=excluded.payload',[$revision+1,packed($screen)]);
}

function textValue(mixed $v, int $max, bool $required=false): string {
    if (!is_string($v) || !preg_match('//u',$v) || preg_match_all('/./us',$v) > $max || ($required && trim($v)==='')) fail(400,'Patikrink įvestą tekstą.');
    return $v;
}
function checkedDay(mixed $d): string {
    if (!in_array($d,DAYS,true)) fail(400,'Netinkama programa.');
    return $d;
}
function exerciseRows(mixed $rows, bool $coded): array {
    if (!is_array($rows) || !array_is_list($rows) || count($rows)<1 || count($rows)>($coded?10:12)) fail(400,'Patikrink pratimų skaičių.');
    $out=[];
    foreach ($rows as $r) {
        $row=['name'=>trim(textValue($r['name']??null,100,true)), 'dose'=>trim(textValue($r['dose']??null,35))];
        if ($coded) $row['code']=trim(textValue($r['code']??null,8,true));
        $out[]=$row;
    }
    return $out;
}
function workoutCommand(PDO $db, array $cmd): array {
    $op=$cmd['type']??'';
    $state=getProgram($db);
    if (!in_array($op,['save','warmup','day','reset','pause','start'],true)) fail(400,'Nežinomas veiksmas.');
    $section=$op==='save'?checkedDay($cmd['day']??null):($op==='warmup'?'warmup':'screen');
    $record=$state['programs'][$section]??$state[$section];
    if (!is_int($cmd['revision']??null) || $cmd['revision']!==$record['revision']) fail(409,'Duomenys pakeisti kitame įrenginyje. Įkelk naujausią versiją.');
    if ($section==='screen') {
        $s=$record['value']; $now=$state['now'];
        $left=$s['endsAt']===null?$s['remaining']:max(0,min($s['remaining'],$s['endsAt']-$now));
        if ($op==='day') {
            $day=checkedDay($cmd['day']??null);
            if ($s['day']===$day) return $state;
            $s=['day'=>$day,'remaining'=>HOUR_MS,'endsAt'=>null,'paused'=>false];
        }
        if ($op==='reset') $s=array_merge($s,['remaining'=>HOUR_MS,'endsAt'=>null,'paused'=>false]);
        if ($op==='pause') $s=array_merge($s,['remaining'=>$left,'endsAt'=>null,'paused'=>true]);
        if ($op==='start' && ($s['endsAt']===null || $s['endsAt']<=$now)) $s=array_merge($s,['remaining'=>$left?:HOUR_MS,'endsAt'=>$now+($left?:HOUR_MS),'paused'=>false]);
        saveScreen($db,$s,$record['revision']);
    } else {
        $v=$cmd['value']??null;
        if ($op==='warmup') $value=exerciseRows($v,false);
        else {
            if (isset($v['warmup']) && $v['warmup']!=$state['warmup']['value']) fail(409,'Apšilimas pakeistas. Atnaujink puslapį.');
            $value=['title'=>trim(textValue($v['title']??null,32,true)), 'warmup'=>$state['warmup']['value']];
            foreach (['W','M'] as $g) $value[$g]=['rows'=>exerciseRows($v[$g]['rows']??null,true),'finisher'=>textValue($v[$g]['finisher']??null,450),'note'=>textValue($v[$g]['note']??null,100)];
        }
        query($db,'INSERT INTO workout_records(owner,section,revision,payload) VALUES((SELECT user_id FROM board_owner WHERE id=1),?,?,?) ON CONFLICT(owner,section) DO UPDATE SET revision=excluded.revision,payload=excluded.payload',[$section,$record['revision']+1,packed($value)]);
    }
    return getProgram($db);
}
