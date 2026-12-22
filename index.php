<?php
declare(strict_types=1);
require __DIR__.'/init.php';
require __DIR__.'/remember.php';
require __DIR__.'/tracking.php';
require __DIR__.'/vacations.php';

function htmlStart(string $title): void {
    header('Content-Type: text/html; charset=utf-8');
    echo '<!doctype html><html lang="lt"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><link rel="icon" type="image/png" href="/favicon.png?v='.filemtime(__DIR__.'/favicon.png').'"><link rel="stylesheet" href="/app.css?v='.filemtime(__DIR__.'/app.css').'"><title>'.$title.' · Movement LAB</title></head><body>';
}
function jsonReply(mixed $value,int $status=200): never {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo packed($value);
    exit;
}
function loginForm(string $path,string $error=''): never {
    htmlStart('Prisijungimas');
    echo '<main class="auth"><form method="post" action="'.$path.'"><img src="/movement-lab-white.png" alt="Movement LAB">';
    if ($path==='/atostogos') {
        echo '<h1>Atostogos 2027</h1><div class="vac-login">Treneri, atidaryk asmeninę nuorodą, kurią gavai iš administratoriaus.</div><label for="password">Administratoriaus slaptažodis</label>';
    } else {
        echo '<h1>Administravimas</h1><label for="password">Slaptažodis</label>';
    }
    echo '<input id="password" name="password" type="password" maxlength="256" autocomplete="current-password" required>';
    if (publicAddress()!==null) {
        $checked=($_POST['remember']??null)==='1' ? ' checked' : '';
        echo '<label class="remember"><input type="checkbox" name="remember" value="1" autocomplete="off"'.$checked.'><span>Įsiminti iki atsijungimo<small>Veiks tik šioje naršyklėje ir šiame tinkle. Rinkis asmeniniame įrenginyje.</small></span></label>';
    }
    echo '<p role="status">'.htmlspecialchars($error,ENT_QUOTES).'</p><button class="primary">Prisijungti</button></form></main></body></html>';
    exit;
}
function mountPage(string $page,string $title,mixed $data): never {
    htmlStart($title);
    echo '<div id="app" data-page="'.$page.'"></div><script id="initial" type="application/json">'.json_encode($data,JSON_THROW_ON_ERROR|JSON_HEX_TAG|JSON_HEX_AMP|JSON_HEX_APOS|JSON_HEX_QUOT).'</script><script defer src="/app.js?v='.filemtime(__DIR__.'/app.js').'"></script></body></html>';
    exit;
}
function sessionOpen(): void {
    session_name('__Host-mlab');
    ini_set('session.use_strict_mode','1');
    session_set_cookie_params(['lifetime'=>0]+OWNER_COOKIE_OPTIONS);
    session_start();
}

$path=rtrim(parse_url($_SERVER['REQUEST_URI'],PHP_URL_PATH),'/') ?: '/';
$method=$_SERVER['REQUEST_METHOD'];
$isApi=str_starts_with($path,'/api/');
header('Cache-Control: private, no-store, max-age=0');
header('X-LiteSpeed-Cache-Control: no-cache');
header('X-Robots-Tag: noindex, nofollow');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');
header("Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");

try {
    $vacationPage=$path==='/atostogos' || $path==='/api/atostogos';
    if (!$vacationPage && !in_array($path,['/','/admin','/admin/rezultatai','/rezultatai','/wod','/atsijungti','/api/programa','/api/rezultatai','/api/tv','/api/tv/session','/atostogos/kvietimas'],true)) fail(404,'Puslapis nerastas.');
    if ($path==='/admin' || $path==='/admin/rezultatai') { header('Location: '.($path==='/admin'?'/':'/rezultatai'),true,308); exit; }
    if (!in_array($method,['GET','POST','HEAD'],true)) fail(405,'Šis veiksmas negalimas.');
    $writing=$method==='POST';
    if ($writing && isset($_SERVER['HTTP_ORIGIN']) && $_SERVER['HTTP_ORIGIN']!=='https://'.($_SERVER['HTTP_HOST']??'')) fail(403,'Netinkama užklausos kilmė.');
    if ($path==='/atostogos/kvietimas') {
        if (!$writing) mountPage('invite','Trenerio nuoroda',null);
        $db=database();
        ensureVacations($db);
        $access=transact($db,function() use ($db) {
            $coach=vacationIdentity($db,$_POST['invite']??null,'invite');
            if ($coach===null) fail(403,'Nuoroda nebegalioja. Paprašyk administratoriaus naujos nuorodos.');
            return vacationKey($db,$coach,'session');
        });
        sessionOpen();
        session_regenerate_id(true);
        $_SESSION['vacation_access']=$access;
        header('Location: /atostogos',true,303); exit;
    }
    $tvApi=$path==='/api/tv' || $path==='/api/tv/session';
    $private=!$tvApi && $path!=='/wod';
    $protectedTimerWrite=$writing && $path==='/api/tv/session';
    $owner=false;
    $token=browserToken();
    $hasSession=isset($_COOKIE['__Host-mlab']);
    if ($private || $protectedTimerWrite || ($path==='/wod' && ($hasSession || $token!==null))) {
        if ($hasSession) {
            sessionOpen();
            $owner=($_SESSION['owner_until']??0)>time();
        }
        if ($path==='/atsijungti') {
            if (!$writing) fail(405,'Atsijungimui naudok mygtuką.');
            $coachLogout=!$owner && isset($_SESSION['vacation_access']) && $token===null;
            if ($hasSession) {
                $_SESSION=[]; session_destroy();
                setcookie('__Host-mlab','',['expires'=>1]+OWNER_COOKIE_OPTIONS);
            }
            if ($token!==null) forgetBrowser(database(),$token);
            header('Location: '.($coachLogout?'/atostogos':'/'),true,303); exit;
        }
        $address=publicAddress();
        if (!$owner && $token!==null && $address!==null) {
            $db=database();
            $owner=resumeBrowser($db,$token,$address,!$isApi);
        }
        $vacationAccess=$vacationPage ? ($_SESSION['vacation_access']??null) : null;
        $coach=null;
        if ($vacationPage && !$owner && $vacationAccess!==null) {
            $db??=database();
            ensureVacations($db);
            $coach=vacationIdentity($db,$vacationAccess,'session');
        }
        $authorized=$owner || ($vacationPage && $coach!==null);
        if (($private || $protectedTimerWrite) && !$authorized && $isApi) jsonReply(['error'=>$vacationPage?'Prisijunk iš naujo per savo nuorodą.':'Prisijunk prie administravimo.'],401);
        if ($private && !$authorized && !$writing) loginForm($path);
        if ($private && !$authorized) {
            $db??=database();
            $candidate=$_POST['password']??'';
            if (!is_string($candidate) || strlen($candidate)>256) fail(400,'Patikrink slaptažodį.');
            $bucket=hash('sha256',$_SERVER['REMOTE_ADDR']??'local');
            $allowed=transact($db,function() use ($db,$bucket){
                $now=time();
                query($db,'DELETE FROM login_attempts WHERE expires<=?',[$now]);
                $count=query($db,'SELECT attempts FROM login_attempts WHERE bucket=?',[$bucket])->fetchColumn();
                if ($count!==false && $count>=12) return false;
                query($db,'INSERT INTO login_attempts(bucket,attempts,expires) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1',[$bucket,$now+900]);return true;
            });
            if (!$allowed) { http_response_code(429); loginForm($path,'Per daug bandymų. Pabandyk po 15 minučių.'); }
            $hash=query($db,"SELECT value FROM studio_config WHERE name='password_hash'")->fetchColumn();
            if (!$hash || !password_verify($candidate,$hash)) { http_response_code(401); loginForm($path,'Slaptažodis netinka.'); }
            query($db,'DELETE FROM login_attempts WHERE bucket=?',[$bucket]);
            if (($_POST['remember']??null)==='1' && $address!==null) {
                // Never issue an unrestricted session alongside a network-bound login.
                rememberBrowser($db,$address,$hash);
            } else {
                if (!$hasSession) sessionOpen();
                session_regenerate_id(true); $_SESSION['owner_until']=time()+43200;
            }
            header('Location: '.$path,true,303); exit;
        }
        if ($hasSession) session_write_close();
    }
    if ($writing && $path==='/api/tv') fail(405,'Viešas ekranas skirtas tik peržiūrai.');
    $db??=database();
    $planId=null;
    if (($path==='/' || $path==='/api/programa') && isset($_GET['plan'])) {
        $planId=filter_var($_GET['plan'],FILTER_VALIDATE_INT,['options'=>['min_range'=>1]]);
        if ($planId===false) fail(400,'Netinkama treniruočių programa.');
    }
    if ($writing && $isApi) {
        if (!str_starts_with(strtolower($_SERVER['CONTENT_TYPE']??''),'application/json')) fail(415,'Reikalinga JSON užklausa.');
        $body=file_get_contents('php://input',false,null,0,3500001);
        if (strlen($body)>3500000) fail(413,'Užklausa per didelė.');
        $cmd=json_decode($body,true);
        if (!is_array($cmd)) fail(400,'Patikrink įvestus duomenis.');
    }
    if ($vacationPage) {
        if (!$isApi && $writing) fail(405,'Netinkamas veiksmas.');
        ensureVacations($db);
        if ($writing) {
            $link=transact($db,function() use ($db,$cmd,$owner,$coach,$vacationAccess) {
                if (!$owner && ($coach===null || vacationIdentity($db,$vacationAccess,'session')!==$coach)) {
                    fail(403,'Prisijunk iš naujo per savo nuorodą.');
                }
                return changeVacation($db,$cmd,$coach);
            });
        }
        $view=vacationView($db,$coach);
        if (isset($link)) $view['invite']=$link;
        if ($isApi) jsonReply($view);
        mountPage('vacations','Atostogos 2027',$view);
    }
    if ($path==='/api/tv/session' && $writing) {
        if (array_keys($cmd)!==['day']) fail(400,'Netinkama treniruotė.');
        $day=checkedDay($cmd['day']);
        transact($db,function() use ($db,$day) {
            $state=getProgram($db); $r=$state['screen']; $s=$r['value'];
            if ($s['day']!==$day || ($s['paused']??false) || ($s['endsAt']===null && $s['remaining']!==HOUR_MS) || ($s['endsAt']!==null && $s['endsAt']>$state['now'])) return;
            saveScreen($db,['day'=>$day,'remaining'=>HOUR_MS,'endsAt'=>$state['now']+HOUR_MS],$r['revision']);
        });
        http_response_code(204); exit;
    }
    if ($path==='/api/programa') {
        $state=$writing?transact($db,fn()=>workoutCommand($db,$cmd,$planId)):getProgram($db,$planId);
        jsonReply(withPlanList($db,$state));
    }
    if ($path==='/api/rezultatai' || $path==='/rezultatai') {
        if (!$isApi && $writing) fail(405,'Netinkamas veiksmas.');
        $day=checkedDay($_GET['day']??'a'); $cycle=isset($_GET['cycle'])?cycleDate($_GET['cycle']):null;
        if ($writing) transact($db,function() use ($db,$cmd,&$cycle,&$day){trackChange($db,$cmd,$cycle,$day);});
        $v=trackingView($db,$cycle,$day);
        if ($isApi) jsonReply($v);
        mountPage('results','Klientų rezultatai',$v);
    }
    if ($writing || $path==='/api/tv/session') fail(405,'Netinkamas veiksmas.');
    if ($path==='/') mountPage('admin','Administravimas',withPlanList($db,getProgram($db,$planId)));
    $state=getProgram($db);
    if ($path==='/api/tv') jsonReply(tvSnapshot($state));
    mountPage($owner?'ownerTV':'tv','TV ekranas',$owner?withPlanList($db,$state):tvSnapshot($state));
} catch (Throwable $e) {
    $known=$e instanceof DomainException;
    $status=$known?$e->getCode():500;
    $msg=$known?$e->getMessage():'Nepavyko pasiekti studijos duomenų.';
    if (!$known) error_log('Movement LAB: '.get_class($e).' in '.basename($e->getFile()).'('.$e->getLine().')');
    if ($isApi) jsonReply(['error'=>$msg],$status);
    http_response_code($status); htmlStart('Movement LAB');
    echo '<main class="auth"><p>'.htmlspecialchars($msg,ENT_QUOTES).'</p></main></body></html>';
}
