<?php
declare(strict_types=1);

const REMEMBER_COOKIE = '__Host-mlab-remember';
const REMEMBER_DAYS = 30;
const OWNER_COOKIE_OPTIONS = ['path'=>'/', 'secure'=>true, 'httponly'=>true, 'samesite'=>'Strict'];

function publicAddress(): ?string {
    // Only the web server can supply the client address. Ignore forwarded headers.
    $ip = filter_var($_SERVER['REMOTE_ADDR'] ?? '', FILTER_VALIDATE_IP, FILTER_FLAG_GLOBAL_RANGE);
    return $ip === false ? null : inet_ntop(inet_pton($ip));
}

function browserToken(): ?string {
    $token = $_COOKIE[REMEMBER_COOKIE] ?? null;
    return is_string($token) && preg_match('/^[a-f0-9]{64}$/D', $token) ? $token : null;
}

function ensureRememberedBrowsers(PDO $db): void {
    $db->exec('CREATE TABLE IF NOT EXISTS remembered_browsers (
        token_hash TEXT PRIMARY KEY, binding TEXT NOT NULL, expires INTEGER NOT NULL
    )');
}

function browserBinding(string $token, string $address, string $passwordHash): string {
    return hash_hmac('sha256', $address . "\0" . $passwordHash, $token);
}

function browserIsRemembered(PDO $db, string $token, string $address): bool {
    ensureRememberedBrowsers($db);
    $row = query($db, "SELECT b.binding, c.value AS password_hash
        FROM remembered_browsers b JOIN studio_config c ON c.name='password_hash'
        WHERE b.token_hash=? AND b.expires>?", [hash('sha256', $token), time()])->fetch();
    return $row && hash_equals($row['binding'], browserBinding($token, $address, $row['password_hash']));
}

function rememberBrowser(PDO $db, string $address, string $passwordHash): void {
    ensureRememberedBrowsers($db);
    $token = bin2hex(random_bytes(32));
    $expires = time() + REMEMBER_DAYS * 86400;
    transact($db, function() use ($db, $token, $address, $passwordHash, $expires) {
        query($db, 'DELETE FROM remembered_browsers WHERE expires<=? OR token_hash=?',
            [time(), hash('sha256', browserToken() ?? '')]);
        query($db, 'INSERT INTO remembered_browsers(token_hash,binding,expires) VALUES(?,?,?)',
            [hash('sha256', $token), browserBinding($token, $address, $passwordHash), $expires]);
    });
    setcookie(REMEMBER_COOKIE, $token, ['expires'=>$expires] + OWNER_COOKIE_OPTIONS);
}

function forgetBrowser(PDO $db, string $token): void {
    ensureRememberedBrowsers($db);
    query($db, 'DELETE FROM remembered_browsers WHERE token_hash=?', [hash('sha256', $token)]);
    setcookie(REMEMBER_COOKIE, '', ['expires'=>1] + OWNER_COOKIE_OPTIONS);
}
