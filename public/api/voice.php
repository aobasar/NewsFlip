<?php
// POST /api/voice.php {jokeId?, part: intro|setup|punchline|comeback, category?, style}
// Speaks only text this server wrote (no open text-to-speech proxy). Returns audio/mpeg.
require_once __DIR__ . '/../../lib/providers.php';
require_method('POST');
require_same_origin();
if (!provider_status()['voice']) json_error('voice_unconfigured', 'ElevenLabs voice is not configured.', false, 503);
$in = read_json_body();
$part = pick($in, 'part', ['intro', 'setup', 'punchline', 'comeback'], '');
$style = pick($in, 'style', array_keys(NF_STYLES), 'standup');
if ($part === '') json_error('bad_part', 'Unknown part.');

nf_session();
if ($part === 'intro') {
    $category = pick($in, 'category', array_keys(NF_CATEGORIES), '');
    if ($category === '') json_error('bad_category', 'Unknown category.');
    $text = intro_line($style, $category);
} else {
    $jokeId = is_string($in['jokeId'] ?? null) ? $in['jokeId'] : '';
    $joke = $_SESSION['jokes'][$jokeId] ?? null;
    $text = match ($part) {
        'setup' => $joke['setup'] ?? null,
        'punchline' => $joke['punchline'] ?? null,
        'comeback' => $_SESSION['comebacks'][$jokeId] ?? null,
    };
    if (!$text) json_error('unknown_text', 'Nothing to speak for that joke.', false, 404);
}

// Disk cache: the same line in the same voice is only paid for once.
$cacheDir = NF_ROOT . '/cache/tts';
if (!is_dir($cacheDir)) mkdir($cacheDir, 0775, true);
$file = $cacheDir . '/' . sha1(env('ELEVENLABS_VOICE_ID') . '|' . env('ELEVENLABS_TTS_MODEL_ID') . "|$style|$text") . '.mp3';
if (!is_file($file)) {
    spend_budget('voice');
    nf_session_close();
    try {
        file_put_contents($file, elevenlabs_tts($text, $style));
    } catch (ProviderError $e) {
        json_error($e->errCode, $e->getMessage(), $e->retryable, 502);
    }
}
nf_session_close();
header('Content-Type: audio/mpeg');
header('Content-Length: ' . filesize($file));
header('Cache-Control: no-store');
readfile($file);
