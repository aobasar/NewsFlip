<?php
// Shared helpers for every NewsFlip endpoint.
// Keys live in .env.local (project root, outside the web root) and never reach the browser.

declare(strict_types=1);

const NF_ROOT = __DIR__ . '/..';
const NF_VERSION = '0.1';

const NF_CATEGORIES = [
    'money'    => ['label' => 'Money & Inflation', 'icon' => '💸', 'query' => '(inflation OR "grocery prices" OR "cost of living")'],
    'traffic'  => ['label' => 'Cars & Traffic',    'icon' => '🚗', 'query' => '(congestion OR commuting OR potholes OR "traffic jam")'],
    'tech'     => ['label' => 'Technology & AI',   'icon' => '🤖', 'query' => '("software update" OR "artificial intelligence" OR gadgets)'],
    'work'     => ['label' => 'Work & Meetings',   'icon' => '💼', 'query' => '("office culture" OR meetings OR productivity OR "return to office")'],
    'politics' => ['label' => 'Politics & Taxes',  'icon' => '🏛️', 'query' => '(bureaucracy OR "tax filing" OR "tax forms" OR paperwork)'],
    'daily'    => ['label' => 'Everyday Life',     'icon' => '☕', 'query' => '(subscriptions OR "shopping" OR "household bills" OR "customer service")'],
];

const NF_STYLES = [
    'standup'  => 'Stand-up',
    'deadpan'  => 'Deadpan',
    'anchor'   => 'Dramatic news anchor',
    'sports'   => 'Sports commentator',
];

const NF_REACTIONS = ['laugh', 'applause', 'boo', 'crickets', 'rimshot', 'silence', 'none'];
const NF_EFFECTS = ['none', 'rimshot', 'laugh', 'applause', 'crickets'];
const NF_TONES = ['surprised', 'excited', 'deadpan', 'whisper', 'mischievous']; // punchline delivery

// ---------------------------------------------------------------- env

function nf_load_env(): void
{
    static $loaded = false;
    if ($loaded) return;
    $loaded = true;
    foreach (['.env', '.env.local'] as $name) { // .env.local wins
        $path = NF_ROOT . '/' . $name;
        if (!is_readable($path)) continue;
        foreach (file($path, FILE_IGNORE_NEW_LINES) ?: [] as $line) {
            $line = trim($line);
            if ($line === '' || $line[0] === '#' || !str_contains($line, '=')) continue;
            [$k, $v] = array_map('trim', explode('=', $line, 2));
            if (!preg_match('/^[A-Z0-9_]+$/', $k)) continue;
            if (strlen($v) >= 2 && ($v[0] === '"' || $v[0] === "'") && $v[-1] === $v[0]) $v = substr($v, 1, -1);
            if (getenv($k) === false) $_ENV[$k] = $v; // real environment variables take priority
        }
    }
}

/** Accepted alternative names, so a key saved under a shorter name still works. */
const NF_ENV_ALIASES = [
    'OPENAI_API_KEY' => ['OPENAI_KEY'],
    'ANTHROPIC_API_KEY' => ['ANTHROPIC_KEY', 'CLAUDE_API_KEY'],
    'ELEVENLABS_API_KEY' => ['ELEVENLABS_KEY', 'ELEVEN_API_KEY', 'XI_API_KEY'],
    'NEWSAPI_KEY' => ['NEWS_API_KEY'],
];

function env(string $key, string $default = ''): string
{
    nf_load_env();
    foreach (array_merge([$key], NF_ENV_ALIASES[$key] ?? []) as $name) {
        $v = getenv($name);
        if ($v === false) $v = $_ENV[$name] ?? '';
        $v = trim((string)$v);
        if ($v !== '') return $v;
    }
    return $default;
}

function env_int(string $key, int $default): int
{
    $v = env($key);
    return ctype_digit($v) ? (int)$v : $default;
}

function env_bool(string $key, bool $default): bool
{
    $v = strtolower(env($key));
    if ($v === '') return $default;
    return in_array($v, ['1', 'true', 'yes', 'on'], true);
}

// ------------------------------------------------------- providers

function llm_provider(): string
{
    $p = strtolower(env('LLM_PROVIDER'));
    if (in_array($p, ['anthropic', 'openai'], true)) return $p;
    // Not set: use whichever key exists (Anthropic first if both).
    return env('ANTHROPIC_API_KEY') === '' && env('OPENAI_API_KEY') !== '' ? 'openai' : 'anthropic';
}

/** Which real services are configured. Never includes the keys themselves. */
function provider_status(): array
{
    $llm = llm_provider();
    $llmReady = $llm === 'anthropic'
        ? env('ANTHROPIC_API_KEY') !== ''
        : (env('OPENAI_API_KEY') !== '' && env('LLM_MODEL') !== ''); // OpenAI has no safe default model here
    $locked = !access_granted();
    $demoOnly = env_bool('DEMO_MODE', false) || nf_static_build() || $locked;
    return [
        'demoOnly' => $demoOnly,
        'locked'   => $locked,
        'news'     => !$demoOnly && env('NEWSAPI_KEY') !== '',
        'llm'      => !$demoOnly && $llmReady,
        'llmProvider' => $llm,
        'voice'    => !$demoOnly && env('ELEVENLABS_API_KEY') !== '' && env('ELEVENLABS_VOICE_ID') !== '',
        'agent'    => !$demoOnly && env('ELEVENLABS_API_KEY') !== '' && env('ELEVENLABS_AGENT_ID') !== '',
    ];
}

// ---------------------------------------------------------- output

function request_id(): string
{
    static $id = null;
    return $id ??= bin2hex(random_bytes(6));
}

function json_out(array $data, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Request-Id: ' . request_id());
    echo json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}

function json_error(string $code, string $message, bool $retryable = false, int $status = 400): never
{
    json_out(['error' => ['code' => $code, 'message' => $message, 'retryable' => $retryable, 'requestId' => request_id()]], $status);
}

function require_method(string $method): void
{
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== $method) {
        header('Allow: ' . $method);
        json_error('method_not_allowed', "Use $method.", false, 405);
    }
}

/** Reject cross-site POSTs so other websites can't spend this server's API budget. */
function require_same_origin(): void
{
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    if ($origin === '') return; // same-origin fetches from older browsers / curl tests
    $host = $_SERVER['HTTP_HOST'] ?? '';
    if (parse_url($origin, PHP_URL_HOST) . (($p = parse_url($origin, PHP_URL_PORT)) ? ":$p" : '') !== $host) {
        json_error('forbidden_origin', 'Cross-origin requests are not allowed.', false, 403);
    }
}

/** Read a small JSON body (max 4 KB). */
function read_json_body(): array
{
    $raw = file_get_contents('php://input', false, null, 0, 4097);
    if ($raw === false || strlen($raw) > 4096) json_error('payload_too_large', 'Request body too large.', false, 413);
    if (trim($raw) === '') return [];
    $data = json_decode($raw, true);
    if (!is_array($data)) json_error('bad_json', 'Body must be a JSON object.');
    return $data;
}

function pick(array $data, string $key, array $allowed, string $default): string
{
    $v = $data[$key] ?? $default;
    return is_string($v) && in_array($v, $allowed, true) ? $v : $default;
}

// ------------------------------------------------------------ http

/** Minimal cURL wrapper. Returns [status, body, error]. Never logs headers (they hold keys). */
function http_call(string $method, string $url, array $headers = [], ?string $body = null, int $timeout = 20): array
{
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_CUSTOMREQUEST  => $method,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER     => $headers,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_TIMEOUT        => $timeout,
        CURLOPT_USERAGENT      => 'NewsFlip/' . NF_VERSION,
    ]);
    if ($body !== null) curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
    $resp = curl_exec($ch);
    $status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $err = $resp === false ? curl_error($ch) : '';
    return [$status, $resp === false ? '' : (string)$resp, $err];
}

// ------------------------------------------------- session & budget

function nf_session(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) return;
    session_name('newsflip');
    session_set_cookie_params(['httponly' => true, 'samesite' => 'Lax']);
    session_start();
}

/** Close the session so slow API calls don't block this visitor's other requests. */
function nf_session_close(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) session_write_close();
}

/**
 * Per-visitor and global caps for anything that costs money.
 * $kind: 'llm' | 'voice' | 'agent'
 */
function spend_budget(string $kind, bool $soft = false): ?string
{
    $perSession = [
        'llm'   => env_int('MAX_JOKES_PER_SESSION', 20) * 2,
        'voice' => env_int('MAX_VOICE_LINES_PER_SESSION', 150),
        'agent' => env_int('MAX_AGENT_SESSIONS', 5),
    ][$kind];
    nf_session();
    $used = (int)($_SESSION['spend'][$kind] ?? 0);
    if ($used >= $perSession) {
        $msg = "This visitor reached the $kind limit for the session. Raise the cap in .env.local if needed.";
        if ($soft) return $msg;
        json_error('budget_exhausted', $msg, false, 429);
    }
    $_SESSION['spend'][$kind] = $used + 1;

    // Global hourly cap shared by every device on the Wi-Fi.
    $cap = env_int('MAX_PAID_CALLS_PER_HOUR', 300);
    $file = NF_ROOT . '/cache/usage.json';
    $fh = fopen($file, 'c+');
    if ($fh && flock($fh, LOCK_EX)) {
        $u = json_decode(stream_get_contents($fh) ?: '{}', true) ?: [];
        $hour = gmdate('YmdH');
        if (($u['hour'] ?? '') !== $hour) $u = ['hour' => $hour, 'count' => 0];
        if ($u['count'] >= $cap) {
            flock($fh, LOCK_UN); fclose($fh);
            if ($soft) return 'Hourly API limit reached for this demo server.';
            json_error('budget_exhausted', 'Hourly API limit reached for this demo server.', true, 429);
        }
        $u['count']++;
        ftruncate($fh, 0); rewind($fh); fwrite($fh, json_encode($u));
        flock($fh, LOCK_UN); fclose($fh);
    }
    return null;
}

/** Give one unit back when the paid call never happened (failed attempts shouldn't use up the cap). */
function refund_budget(string $kind): void
{
    nf_session();
    $_SESSION['spend'][$kind] = max(0, (int)($_SESSION['spend'][$kind] ?? 0) - 1);
    nf_session_close();
}

// ----------------------------------------------------------- cache

function cache_get(string $name, int $maxAge): ?array
{
    $f = NF_ROOT . '/cache/' . $name . '.json';
    if (!is_file($f) || filemtime($f) < time() - $maxAge) return null;
    $d = json_decode((string)file_get_contents($f), true);
    return is_array($d) ? $d : null;
}

function cache_put(string $name, array $data): void
{
    $f = NF_ROOT . '/cache/' . $name . '.json';
    file_put_contents($f . '.tmp', json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
    rename($f . '.tmp', $f);
}

// ------------------------------------------------------------- misc

// ----------------------------------------------------- public hosting

/** True while scripts/build-demo.php renders the static, key-free demo page. */
function nf_static_build(): bool
{
    return getenv('NF_STATIC_BUILD') === '1';
}

/**
 * ACCESS_CODE set (for a public server): paid features (AI, voice, news, live talk) only work in browsers
 * that entered the code; everyone else gets the free demo. Unset: everything works (local use).
 */
function access_required(): bool
{
    return env('ACCESS_CODE') !== '';
}

function access_cookie_value(int $expires): string
{
    return $expires . '.' . hash_hmac('sha256', "newsflip-access|$expires", env('ACCESS_CODE'));
}

function access_granted(): bool
{
    if (!access_required()) return true;
    $c = $_COOKIE['nf_access'] ?? '';
    if (!is_string($c) || !preg_match('/^(\d{10})\.[0-9a-f]{64}$/', $c, $m)) return false;
    return (int)$m[1] > time() && hash_equals(access_cookie_value((int)$m[1]), $c);
}

/** This visitor, as a hash (raw IP addresses are never written to disk). */
function client_key(): string
{
    return substr(hash('sha256', ($_SERVER['REMOTE_ADDR'] ?? '') . '|' . env('ACCESS_CODE')), 0, 16);
}

/** Count one use of $key in cache/<file>.json; false (and not counted) once $limit is reached in $period. */
function counter_hit(string $file, string $key, int $limit, string $period): bool
{
    if (!is_dir(NF_ROOT . '/cache')) mkdir(NF_ROOT . '/cache', 0775, true);
    $fh = fopen(NF_ROOT . "/cache/$file.json", 'c+');
    if (!$fh || !flock($fh, LOCK_EX)) return false; // fail closed: these guard money
    $d = json_decode(stream_get_contents($fh) ?: '{}', true) ?: [];
    if (($d['_period'] ?? '') !== $period) $d = ['_period' => $period];
    $n = (int)($d[$key] ?? 0);
    $ok = $n < $limit;
    if ($ok) {
        $d[$key] = $n + 1;
        ftruncate($fh, 0); rewind($fh); fwrite($fh, json_encode($d));
    }
    flock($fh, LOCK_UN); fclose($fh);
    return $ok;
}

/** URL other devices on the same Wi-Fi can open. */
function lan_url(): string
{
    $override = env('PUBLIC_URL');
    if ($override !== '') return rtrim($override, '/') . '/';
    $port = (int)($_SERVER['SERVER_PORT'] ?? 8005);
    $host = $_SERVER['HTTP_HOST'] ?? '';
    $hostOnly = preg_replace('/:\d+$/', '', $host);
    if ($hostOnly && filter_var($hostOnly, FILTER_VALIDATE_IP) && !str_starts_with($hostOnly, '127.')) {
        return "http://$hostOnly:$port/";
    }
    // Opened through a tunnel/proxy hostname (e.g. Tailscale *.ts.net): share that address as-is.
    if ($hostOnly && !filter_var($hostOnly, FILTER_VALIDATE_IP) && $hostOnly !== 'localhost' && preg_match('/^[a-z0-9.-]+$/i', $host . '')) {
        $proto = ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https' || str_ends_with($hostOnly, '.ts.net') ? 'https' : 'http';
        return "$proto://$hostOnly/";
    }
    $ip = trim((string)@shell_exec('ipconfig getifaddr en0 2>/dev/null'));
    if ($ip === '') $ip = trim((string)@shell_exec('ipconfig getifaddr en1 2>/dev/null'));
    if ($ip === '' || !filter_var($ip, FILTER_VALIDATE_IP)) return "http://localhost:$port/";
    return "http://$ip:$port/";
}

function clamp_text(string $s, int $max): string
{
    $s = trim(preg_replace('/\s+/u', ' ', strip_tags($s)) ?? '');
    return mb_strlen($s) > $max ? rtrim(mb_substr($s, 0, $max - 1)) . '…' : $s;
}
