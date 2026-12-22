<?php
declare(strict_types=1);
require __DIR__.'/../hostinger/init.php';
require __DIR__.'/../hostinger/vacations.php';

function check(bool $ok): void {
    if (!$ok) throw new RuntimeException('Unexpected vacation state');
}
function rejected(int $status, callable $action): void {
    try {
        $action();
    } catch (DomainException $error) {
        if ($error->getCode()===$status) return;
        throw $error;
    }
    throw new RuntimeException("Expected HTTP $status");
}

$db = new PDO('sqlite::memory:', null, null, [PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC]);
ensureVacations($db);
$send = fn(array $cmd, ?string $coach=null) => transact($db,fn()=>changeVacation($db,$cmd,$coach));
$link = ['type'=>'link','coach'=>'Ignas'];
rejected(403,fn()=>$send($link,'Ignas'));
$invite = $send($link);
check(vacationIdentity($db,$invite,'invite')==='Ignas');
check(vacationIdentity($db,$invite,'session')===null);
$session = vacationKey($db,'Ignas','session');
$send(['type'=>'revoke','coach'=>'Ignas']);
check(vacationIdentity($db,$invite,'invite')===null);
check(vacationIdentity($db,$session,'session')===null);

$plan = ['type'=>'save','coach'=>'Andrius','start'=>'2027-06-29','end'=>'2027-07-02',
    'cover'=>['Ignas','Vladas'],'overrides'=>['2027-07-01'=>['Tomas'],'2027-07-02'=>[]]];
rejected(403,fn()=>$send($plan,'Tomas'));
foreach ([['cover'=>['Andrius']],['cover'=>['Tomas','Tomas']],['start'=>'2026-12-30'],
          ['start'=>'2027-02-29'],['end'=>'2028-01-01'],['overrides'=>['2027-07-03'=>['Ignas']]]] as $bad) {
    rejected(400,fn()=>$send($bad+$plan));
}
$send($plan,'Andrius');
$entry = vacationRecords($db)[0];
check($entry['cover']===['Ignas','Vladas'] && $entry['overrides']->{'2027-07-01'}===['Tomas']);
rejected(409,fn()=>$send($plan));
$second = ['type'=>'save','coach'=>'Ignas','start'=>'2027-07-01','end'=>'2027-07-02','cover'=>[]];
rejected(409,fn()=>$send(['start'=>'2027-06-30']+$second,'Ignas'));
rejected(409,fn()=>$send(['cover'=>['Andrius']]+$second,'Ignas'));
$send($second,'Ignas');
$delete = ['type'=>'delete','id'=>$entry['id'],'coach'=>'Andrius','revision'=>1];
rejected(403,fn()=>$send(['coach'=>'Ignas']+$delete,'Ignas'));
$send($plan+$delete,'Andrius');
rejected(409,fn()=>$send($delete));
$send(['revision'=>2]+$delete);
check(count(vacationRecords($db))===1);
echo "Vacation checks passed.\n";
