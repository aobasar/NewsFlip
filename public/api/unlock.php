<?php
// POST /api/unlock.php {code} — on a public server (ACCESS_CODE set), turns on the paid live features for
// this browser for 12 hours. Wrong guesses are capped at 10 per visitor per hour.
require_once __DIR__ . '/../../lib/bootstrap.php';
require_method('POST');
require_same_origin();
if (!access_required()) json_out(['ok' => true, 'required' => false]);
$in = read_json_body();
if (!counter_hit('access-tries', client_key(), 10, gmdate('YmdH'))) {
    json_error('too_many_tries', 'Too many attempts. Try again in an hour.', true, 429);
}
$code = is_string($in['code'] ?? null) ? trim($in['code']) : '';
if ($code === '' || !hash_equals(env('ACCESS_CODE'), $code)) json_error('wrong_code', 'Wrong access code.', false, 403);
$expires = time() + 12 * 3600;
$https = ($_SERVER['HTTPS'] ?? '') === 'on' || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
setcookie('nf_access', access_cookie_value($expires), [
    'expires' => $expires, 'path' => '/', 'httponly' => true, 'samesite' => 'Lax', 'secure' => $https,
]);
json_out(['ok' => true, 'required' => true]);
