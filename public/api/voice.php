<?php
// POST /api/voice.php {jokeId?, part: intro|segue|setup|punchline|comeback|early|about|outro, category?, i?, style, expressive?}
// early/about/outro are the comedian's fixed off-script lines (fixtures.json "talk"), picked by index i.
// expressive (default true): on Eleven v3/v4 models the line gets an audio tag for its tone (see delivery_tag).
// Speaks only text this server wrote (no open text-to-speech proxy). Returns audio/mpeg.
require_once __DIR__ . '/../../lib/providers.php';
require_method('POST');
require_same_origin();
if (!provider_status()['voice']) json_error('voice_unconfigured', 'ElevenLabs voice is not configured.', false, 503);
$in = read_json_body();
$part = pick($in, 'part', ['intro', 'segue', 'setup', 'punchline', 'comeback', 'early', 'about', 'outro'], '');
$style = pick($in, 'style', array_keys(NF_STYLES), 'standup');
if ($part === '') json_error('bad_part', 'Unknown part.');

nf_session();
if ($part === 'intro') {
    $category = pick($in, 'category', array_keys(NF_CATEGORIES), '');
    if ($category === '') json_error('bad_category', 'Unknown category.');
    $text = intro_line($style, $category);
    $tone = $reaction = '';
} elseif (in_array($part, ['early', 'about', 'outro'], true)) {
    $text = fixtures()['talk'][$part][is_int($in['i'] ?? null) ? $in['i'] : -1] ?? null;
    if (!$text) json_error('unknown_text', 'Nothing to speak for that line.', false, 404);
    $tone = $reaction = '';
} else {
    $jokeId = is_string($in['jokeId'] ?? null) ? $in['jokeId'] : '';
    $joke = $_SESSION['jokes'][$jokeId] ?? null;
    $text = match ($part) {
        'segue' => $joke['segue'] ?? null,
        'setup' => $joke['setup'] ?? null,
        'punchline' => $joke['punchline'] ?? null,
        'comeback' => $_SESSION['comebacks'][$jokeId] ?? null,
    };
    if (!$text) json_error('unknown_text', 'Nothing to speak for that joke.', false, 404);
    $tone = (string)($joke['tone'] ?? '');
    $reaction = (string)($_SESSION['comebackReactions'][$jokeId] ?? '');
}
if (($in['expressive'] ?? true) !== false && tts_supports_tags()) $text = expressive_text($text, $style, $part, $tone, $reaction);

// Free first: a demo line the static demo already recorded (scripts/record-demo-voices.php, same model and
// spoken text; recorded with the configured voice) plays from data/demo-voice and costs nothing.
// Then the disk cache: the same line in the same voice is only paid for once.
$cacheDir = NF_ROOT . '/cache/tts';
if (!is_dir($cacheDir)) mkdir($cacheDir, 0775, true);
$demo = NF_ROOT . '/data/demo-voice/' . sha1(env('ELEVENLABS_TTS_MODEL_ID') . '|' . $text) . '.mp3';
$file = is_file($demo) ? $demo
    : $cacheDir . '/' . sha1(env('ELEVENLABS_VOICE_ID') . '|' . env('ELEVENLABS_TTS_MODEL_ID') . "|$style|$text") . '.mp3';
if (!is_file($file)) {
    spend_budget('voice');
    nf_session_close();
    try {
        file_put_contents($file, elevenlabs_tts($text, $style));
    } catch (ProviderError $e) {
        refund_budget('voice');
        json_error($e->errCode, $e->getMessage(), $e->retryable, 502);
    }
}
nf_session_close();
header('Content-Type: audio/mpeg');
header('Content-Length: ' . filesize($file));
header('Cache-Control: no-store');
readfile($file);
