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
    ensureWorkoutPlans($db);
    ensureTVSchedule($db);
    applyScheduledTVPlan($db);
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

function studioToday(): string {
    return (new DateTimeImmutable('now',new DateTimeZone('Europe/Vilnius')))->format('Y-m-d');
}

function ensureTVSchedule(PDO $db): void {
    if (query($db,"SELECT 1 FROM sqlite_master WHERE type='table' AND name='tv_plan_schedule'
        AND NOT EXISTS (SELECT 1 FROM studio_config WHERE name='scheduled_tv_plan')")->fetchColumn()) return;
    transact($db,function() use ($db) {
        $db->exec('CREATE TABLE IF NOT EXISTS tv_plan_schedule (plan_id INTEGER PRIMARY KEY REFERENCES workout_plans(id), start_date TEXT NOT NULL UNIQUE)');
        $legacy=query($db,"SELECT value FROM studio_config WHERE name='scheduled_tv_plan'")->fetchColumn();
        if ($legacy===false) return;
        $next=json_decode($legacy,true,512,JSON_THROW_ON_ERROR);
        query($db,'INSERT INTO tv_plan_schedule(plan_id,start_date) VALUES(?,?) ON CONFLICT DO NOTHING',[$next['planId'],$next['date']]);
        query($db,"DELETE FROM studio_config WHERE name='scheduled_tv_plan'");
    });
}

function activateTVPlan(PDO $db,int $id): void {
    query($db,'UPDATE workout_plans SET active=0 WHERE active=1');
    if (!query($db,'UPDATE workout_plans SET active=1 WHERE id=?',[$id])->rowCount()) fail(404,'Treniruočių programa nerasta.');
}

function applyScheduledTVPlan(PDO $db): void {
    $today=studioToday();
    if (query($db,'SELECT 1 FROM tv_plan_schedule WHERE start_date<=? LIMIT 1',[$today])->fetchColumn()) {
        transact($db,fn()=>activateDueTVPlan($db,$today));
    }
}

// Called inside the write transaction, so two TVs polling together see the same program.
function activateDueTVPlan(PDO $db,string $today): void {
    $id=query($db,'SELECT plan_id FROM tv_plan_schedule WHERE start_date<=? ORDER BY start_date DESC LIMIT 1',[$today])->fetchColumn();
    if ($id===false) return;
    activateTVPlan($db,(int)$id);
    query($db,'UPDATE studio_screen SET revision=revision+1 WHERE id=1');
    query($db,'DELETE FROM tv_plan_schedule WHERE start_date<=?',[$today]);
}

function scheduleTVPlan(PDO $db,int $id,string $date): void {
    $today=studioToday();
    if ($date<$today) fail(400,'Automatiniam rodymui pasirink šiandienos arba būsimą datą.');
    if (query($db,'SELECT 1 FROM tv_plan_schedule WHERE start_date=? AND plan_id<>?',[$date,$id])->fetchColumn()) {
        fail(409,'Šiai datai jau suplanuota kita TV programa. Automatiniam rodymui pasirink kitą datą.');
    }
    query($db,'INSERT INTO tv_plan_schedule(plan_id,start_date) VALUES(?,?) ON CONFLICT(plan_id) DO UPDATE SET start_date=excluded.start_date',[$id,$date]);
    if ($date===$today) activateDueTVPlan($db,$today);
}

function legacyProgram(PDO $db): array {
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

function planContent(array $state): string {
    return packed(['programs'=>$state['programs'], 'warmup'=>$state['warmup']]);
}

function ensureWorkoutPlans(PDO $db): void {
    if (query($db,"SELECT 1 FROM sqlite_master WHERE type='table' AND name='workout_plans'")->fetchColumn()) return;
    transact($db,function() use ($db) {
        $db->exec('CREATE TABLE IF NOT EXISTS workout_plans (id INTEGER PRIMARY KEY, start_date TEXT, creation_key TEXT UNIQUE, active INTEGER NOT NULL DEFAULT 0, content TEXT NOT NULL)');
        if (query($db,'SELECT 1 FROM workout_plans LIMIT 1')->fetchColumn()) return;
        $db->exec('CREATE UNIQUE INDEX workout_plans_active ON workout_plans(active) WHERE active=1');
        $legacy=legacyProgram($db);
        query($db,'INSERT INTO workout_plans(id,active,content) VALUES(1,1,?)',[planContent($legacy)]);
        $screen=$legacy['screen'];
        query($db,'INSERT INTO studio_screen(id,revision,payload) VALUES(1,?,?) ON CONFLICT(id) DO NOTHING',[$screen['revision'],packed($screen['value'])]);
    });
}

function getProgram(PDO $db,?int $planId=null): array {
    $row=query($db,'SELECT p.id,p.content,live.id AS live_id,
        CASE WHEN p.id<>live.id THEN live.content END AS live_content,s.revision,s.payload
        FROM workout_plans live JOIN workout_plans p ON p.id=COALESCE(?,live.id)
        JOIN studio_screen s ON s.id=1 WHERE live.active=1',[$planId])->fetch();
    if (!$row) fail(404,'Treniruočių programa nerasta.');
    $state=json_decode($row['content'],true,512,JSON_THROW_ON_ERROR);
    foreach (DAYS as $day) $state['programs'][$day]['value']['warmup']=$state['warmup']['value'];
    $screen=json_decode($row['payload'],true,512,JSON_THROW_ON_ERROR);
    $live=$row['live_content']===null?$state:json_decode($row['live_content'],true,512,JSON_THROW_ON_ERROR);
    $state['screen']=['revision'=>(int)$row['revision'],'value'=>$screen];
    $state['planId']=(int)$row['id'];
    $state['liveId']=(int)$row['live_id'];
    $state['liveTitle']=$live['programs'][$screen['day']]['value']['title'];
    $state['now']=nowMs();
    return $state;
}

function withPlanList(PDO $db,array $state): array {
    $state['plans']=query($db,'SELECT id,start_date AS date FROM workout_plans ORDER BY start_date DESC,id DESC')->fetchAll();
    $state['tvSchedule']=query($db,'SELECT plan_id AS planId,start_date AS date FROM tv_plan_schedule ORDER BY start_date')->fetchAll();
    $state['scheduledTV']=$state['tvSchedule'][0]??null;
    return $state;
}

function tvSnapshot(array $state): array {
    $screen = $state['screen']['value'];
    $programs = array_map(fn($record) => $record['value'], $state['programs']);
    return ['programs'=>$programs,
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
function editWorkout(array &$state,array $cmd): void {
    $warmup=$cmd['type']==='warmup';
    $day=$warmup?null:checkedDay($cmd['day']??null);
    $record=$warmup?$state['warmup']:$state['programs'][$day];
    if (($cmd['revision']??null)!==$record['revision']) fail(409,'Ši programos dalis pakeista kitame įrenginyje. Įkelk išsaugotą versiją.');
    $v=$cmd['value']??null;
    if ($warmup) {
        $state['warmup']=['revision'=>$record['revision']+1,'value'=>exerciseRows($v,false)];
        return;
    }
    if (isset($v['warmup']) && $v['warmup']!=$state['warmup']['value']) fail(409,'Apšilimas pakeistas. Atnaujink puslapį.');
    $value=['title'=>trim(textValue($v['title']??null,32,true))];
    foreach (['W','M'] as $g) $value[$g]=['rows'=>exerciseRows($v[$g]['rows']??null,true),'finisher'=>textValue($v[$g]['finisher']??null,450),'note'=>textValue($v[$g]['note']??null,100)];
    $state['programs'][$day]=['revision'=>$record['revision']+1,'value'=>$value];
}

function workoutCommand(PDO $db,array $cmd,?int $planId=null): array {
    $op=$cmd['type']??'';
    // Older open editors predate plan IDs and belong to the original program.
    if ($planId===null && in_array($op,['save','warmup'],true)) $planId=1;
    $state=getProgram($db,$planId);
    $id=$state['planId'];
    if ($op==='createPlan' || $op==='datePlan') {
        $date=cycleDate($cmd['date']??null,'Įvesk tinkamą programos pradžios datą.');
        if ($op==='createPlan') {
            $key=$cmd['key']??null;
            if (!is_string($key) || !preg_match('/^[a-f0-9-]{36}$/D',$key)) fail(400,'Netinkamas programos identifikatorius.');
            $existing=query($db,'SELECT id FROM workout_plans WHERE creation_key=?',[$key])->fetchColumn();
            if ($existing!==false) return getProgram($db,(int)$existing);
            $autoTV=$cmd['autoTV']??false;
            if (!is_bool($autoTV)) fail(400,'Patikrink automatinio TV rodymo pasirinkimą.');
            foreach (['dayEdit'=>'save','warmupEdit'=>'warmup'] as $field=>$type) {
                if (!isset($cmd[$field])) continue;
                if (!is_array($cmd[$field])) fail(400,'Netinkami programos pakeitimai.');
                editWorkout($state,['type'=>$type]+$cmd[$field]);
            }
            query($db,'INSERT INTO workout_plans(start_date,creation_key,content) VALUES(?,?,?)',[$date,$key,planContent($state)]);
            $id=(int)$db->lastInsertId();
            if ($autoTV) scheduleTVPlan($db,$id,$date);
        } else {
            $updated=query($db,'UPDATE workout_plans SET start_date=? WHERE id=? AND (start_date IS ? OR start_date=?)',
                [$date,$id,$cmd['previous']??null,$date]);
            if (!$updated->rowCount()) fail(409,'Programos data pakeista kitame įrenginyje.');
            if (query($db,'SELECT 1 FROM tv_plan_schedule WHERE plan_id=?',[$id])->fetchColumn()) scheduleTVPlan($db,$id,$date);
        }
    } elseif ($op==='schedulePlan') {
        $date=cycleDate($cmd['date']??null,'Įvesk tinkamą TV rodymo datą.');
        if ($date<=studioToday()) fail(400,'Pasirink būsimą TV rodymo datą.');
        $start=query($db,'SELECT start_date FROM workout_plans WHERE id=?',[$id])->fetchColumn();
        if ($planId===null || $start!==$date || $id===$state['liveId']) fail(409,'Patikrink pasirinktą programą ir jos pradžios datą.');
        scheduleTVPlan($db,$id,$date);
    } elseif ($op==='save' || $op==='warmup') {
        editWorkout($state,$cmd);
        query($db,'UPDATE workout_plans SET content=? WHERE id=?',[planContent($state),$id]);
    } else {
        if (!in_array($op,['day','reset','pause','start'],true)) fail(400,'Nežinomas veiksmas.');
        $record=$state['screen'];
        if (($cmd['revision']??null)!==$record['revision']) fail(409,'Ekranas pakeistas kitame įrenginyje. Bandyk dar kartą.');
        $s=$record['value']; $now=$state['now'];
        $left=$s['endsAt']===null?$s['remaining']:max(0,min($s['remaining'],$s['endsAt']-$now));
        if ($op==='day') {
            $day=checkedDay($cmd['day']??null);
            $switchPlan=$id!==$state['liveId'];
            if (!$switchPlan && $s['day']===$day) return $state;
            if ($switchPlan) activateTVPlan($db,$id);
            $s=['day'=>$day,'remaining'=>HOUR_MS,'endsAt'=>$switchPlan?$now+HOUR_MS:null,'paused'=>false];
        }
        if ($op==='reset') $s=array_merge($s,['remaining'=>HOUR_MS,'endsAt'=>null,'paused'=>false]);
        if ($op==='pause') $s=array_merge($s,['remaining'=>$left,'endsAt'=>null,'paused'=>true]);
        if ($op==='start' && ($s['endsAt']===null || $s['endsAt']<=$now)) $s=array_merge($s,['remaining'=>$left?:HOUR_MS,'endsAt'=>$now+($left?:HOUR_MS),'paused'=>false]);
        saveScreen($db,$s,$record['revision']);
    }
    return getProgram($db,$id);
}
