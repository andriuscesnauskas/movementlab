<?php
declare(strict_types=1);

function cycleDate(mixed $value,string $error='Netinkama ciklo pradžia.'): string {
    if (!is_string($value) || !preg_match('/^([0-9]{4})-([0-9]{2})-([0-9]{2})$/D',$value,$p) || !checkdate((int)$p[2],(int)$p[3],(int)$p[1])) fail(400,$error);
    return $value;
}
function makeCycle(PDO $db, string $start): void {
    $plan=query($db,'SELECT id FROM workout_plans WHERE start_date=? ORDER BY active DESC,id DESC LIMIT 1',[$start])->fetchColumn();
    $source=getProgram($db,$plan===false?null:(int)$plan)['programs'];
    $all=[];
    foreach ($source as $day=>$record) {
        $p=$record['value'];
        $all[$day]=['title'=>$p['title']];
        foreach (['W','M'] as $g) {
            $movements=[];
            foreach ($p[$g]['rows'] as $i=>$row) $movements[]=array_merge($row,['id'=>$g.$i]);
            if (trim($p[$g]['finisher'])!=='') $movements[]=['id'=>$g.'F','code'=>'FINISHER','name'=>$p[$g]['finisher'],'dose'=>$p[$g]['note'],'finisher'=>true];
            $all[$day][$g]=$movements;
        }
    }
    query($db,'INSERT INTO tracking_cycles(start,programs) VALUES(?,?) ON CONFLICT(start) DO NOTHING',[$start,packed($all)]);
}
function checkedClient(mixed $v): array {
    $id=$v['id']??null;
    if (!is_string($id) || !preg_match('/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iD',$id) || !in_array($v['division']??null,['W','M'],true)) fail(400,'Netinkami kliento duomenys.');
    return ['id'=>$id,'name'=>trim(textValue($v['name']??null,80,true)),'division'=>$v['division'],'notes'=>textValue($v['notes']??null,600)];
}
function roster(PDO $db): array {
    $list=query($db,'SELECT id,name,division,notes FROM tracking_clients ORDER BY name,id')->fetchAll();
    if (class_exists('Collator')) {
        $lt=new Collator('lt');
        usort($list,fn($a,$b)=>$lt->compare($a['name'],$b['name']) ?: strcmp($a['id'],$b['id']));
    }
    return $list;
}
function cycleProgram(PDO $db,string $cycle,string $day): array {
    $raw=query($db,'SELECT programs FROM tracking_cycles WHERE start=?',[$cycle])->fetchColumn();
    if ($raw===false) fail(404,'Ciklas nerastas.');
    return json_decode($raw,true,512,JSON_THROW_ON_ERROR)[$day];
}
function deleteClient(PDO $db,array $previous): void {
    $id=$previous['id'];
    $saved=query($db,'SELECT id,name,division,notes FROM tracking_clients WHERE id=?',[$id])->fetch();
    if (!$saved) return;
    if ($saved!=$previous) fail(409,'Kliento duomenys pasikeitė kitame įrenginyje.');
    $sheets=query($db,'SELECT cycle,day,payload FROM tracking_sheets WHERE instr(payload,?)>0',[$id])->fetchAll();
    foreach ($sheets as $row) {
        $sheet=json_decode($row['payload'],true,512,JSON_THROW_ON_ERROR);
        $results=array_filter($sheet['results'],fn($key)=>!str_starts_with($key,$id.'/'),ARRAY_FILTER_USE_KEY);
        if (count($results)===count($sheet['results'])) continue;
        $sheet['results']=(object)$results;
        query($db,'UPDATE tracking_sheets SET payload=?,revision=revision+1 WHERE cycle=? AND day=?',
            [packed($sheet),$row['cycle'],$row['day']]);
    }
    query($db,'DELETE FROM tracking_clients WHERE id=?',[$id]);
}
function sheet(PDO $db,string $cycle,string $day): array {
    $row=query($db,'SELECT revision,payload FROM tracking_sheets WHERE cycle=? AND day=?',[$cycle,$day])->fetch();
    $s=$row?json_decode($row['payload'],true,512,JSON_THROW_ON_ERROR):['results'=>[],'hidden'=>[]];
    $s['results']=(object)$s['results'];
    return [(int)($row['revision']??0),$s];
}
function trackingView(PDO $db,?string $cycle,string $day): array {
    $today=(new DateTimeImmutable('now',new DateTimeZone('Europe/Vilnius')))->format('Y-m-d');
    $cycles=query($db,'SELECT start FROM tracking_cycles ORDER BY start DESC')->fetchAll(PDO::FETCH_COLUMN);
    if (!$cycles) {
        makeCycle($db,$today);
        $cycles=query($db,'SELECT start FROM tracking_cycles ORDER BY start DESC')->fetchAll(PDO::FETCH_COLUMN);
    }
    if ($cycle===null) {
        $cycle=end($cycles);
        foreach ($cycles as $s) if ($s<=$today) { $cycle=$s; break; }
    }
    return ['cycles'=>$cycles,'cycle'=>$cycle,'day'=>$day,'program'=>cycleProgram($db,$cycle,$day),'clients'=>roster($db),'sheet'=>sheet($db,$cycle,$day)[1]];
}
function trackChange(PDO $db,array $cmd,?string &$cycle,string &$day): void {
    $op=$cmd['type']??'';
    if ($op==='deleteClient') {
        deleteClient($db,checkedClient($cmd['previous']??null));
        return;
    }
    if ($op==='cycle') {
        $cycle=cycleDate($cmd['start']??null);
        makeCycle($db,$cycle);
        return;
    }
    if ($op==='client') {
        $v=checkedClient($cmd['client']??null);
        $previous=isset($cmd['previous'])?checkedClient($cmd['previous']):null;
        $saved=query($db,'SELECT id,name,division,notes FROM tracking_clients WHERE id=?',[$v['id']])->fetch() ?: null;
        if ($previous && ($previous['id']!==$v['id'] || $previous['division']!==$v['division'])) fail(400,'Kliento grupė nekeičiama.');
        if ($saved==$v) return;
        if ($saved!=$previous) fail(409,'Kliento duomenys pasikeitė kitame įrenginyje.');
        query($db,'INSERT INTO tracking_clients(id,name,division,notes) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,notes=excluded.notes',array_values($v));
        return;
    }
    if ($op!=='sheet') fail(400,'Nežinomas veiksmas.');
    $cycle=cycleDate($cmd['cycle']??null); $day=checkedDay($cmd['day']??null);
    $p=cycleProgram($db,$cycle,$day);
    $groups=[];
    foreach (['W','M'] as $g) foreach ($p[$g] as $move) $groups[$move['id']]=$g;
    $clients=array_column(roster($db),'division','id');
    [$revision,$s]=sheet($db,$cycle,$day);
    $results=$cmd['results']??null; $visibility=$cmd['visibility']??null;
    if (!is_array($results) || !array_is_list($results) || count($results)>10000 || !is_array($visibility) || !array_is_list($visibility) || count($visibility)>24) fail(400,'Patikrink lentelės duomenis.');
    foreach ($results as $edit) {
        $id=$edit['client']??null; $move=$edit['movement']??null; $week=$edit['week']??null;
        if (!is_string($id) || !is_string($move) || !isset($groups[$move],$clients[$id]) || $groups[$move]!==$clients[$id] || !in_array($week,[1,2,3,4],true)) fail(400,'Pasirink šios grupės klientą ir pratimą.');
        $key="$id/$move/$week"; $before=textValue($edit['before']??null,64); $v=trim(textValue($edit['value']??null,64));
        $current=$s['results']->{$key}??'';
        if ($current!==$before && $current!==$v) fail(409,'Tas pats rezultatas pakeistas kitame įrenginyje.');
        if ($v==='') unset($s['results']->{$key}); else $s['results']->{$key}=$v;
    }
    $hidden=array_fill_keys($s['hidden'],true);
    foreach ($visibility as $edit) {
        $move=$edit['movement']??null;
        if (!is_string($move) || !isset($groups[$move]) || !is_bool($edit['hidden']??null)) fail(400,'Nežinomas pratimas.');
        if ($edit['hidden']) $hidden[$move]=true; else unset($hidden[$move]);
    }
    $s['hidden']=array_keys($hidden);
    query($db,'INSERT INTO tracking_sheets(cycle,day,revision,payload) VALUES(?,?,?,?) ON CONFLICT(cycle,day) DO UPDATE SET revision=excluded.revision,payload=excluded.payload',[$cycle,$day,$revision+1,packed($s)]);
}
