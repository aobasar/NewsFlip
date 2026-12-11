<?php
// Make Talk live more of a show: the agent acts with audio tags (expressive mode on its v4 voice) and gets the
// bigger set of crowd sounds in its play_sound_effect tool. Also pushes scripts/agent-prompt.txt.
// Run: php scripts/update-agent-live.php
require __DIR__ . '/../lib/bootstrap.php';
$id = env('ELEVENLABS_AGENT_ID');
if ($id === '') exit("ELEVENLABS_AGENT_ID missing\n");
$H = ['Content-Type: application/json', 'xi-api-key: ' . env('ELEVENLABS_API_KEY')];
$api = 'https://api.elevenlabs.io/v1/convai';

[$st, $b] = http_call('GET', "$api/agents/" . rawurlencode($id), $H, null, 15);
if ($st !== 200) exit("read agent failed: HTTP $st\n");
$agent = json_decode($b, true);
$toolIds = $agent['conversation_config']['agent']['prompt']['tool_ids'] ?? [];

// 1. Sound-effect tool: the new crowd sounds.
$effects = 'chuckle, laugh, biglaugh, applause, groan, rimshot, boo, crickets, drumroll';
foreach ($toolIds as $tid) {
    [$st, $b] = http_call('GET', "$api/tools/$tid", $H, null, 15);
    $cfg = json_decode($b, true)['tool_config'] ?? null;
    if (($cfg['name'] ?? '') !== 'play_sound_effect') continue;
    $cfg['description'] = 'Play an audience or studio sound right after a punchline. Vary it; about every other joke.';
    $cfg['parameters']['properties']['effect']['description'] = "One of: $effects";
    // json_decode(…, true) turns empty JSON objects into [], which the API refuses.
    if (empty($cfg['dynamic_variables']['dynamic_variable_placeholders'])) $cfg['dynamic_variables']['dynamic_variable_placeholders'] = new stdClass();
    [$st, $b] = http_call('PATCH', "$api/tools/$tid", $H, json_encode(['tool_config' => $cfg], JSON_UNESCAPED_SLASHES), 30);
    echo "play_sound_effect tool: " . ($st === 200 ? 'updated' : "FAILED HTTP $st " . substr($b, 0, 300)) . "\n";
}

// 2. Prompt + expressive voice.
$body = ['conversation_config' => [
    'agent' => ['prompt' => ['prompt' => trim(file_get_contents(__DIR__ . '/agent-prompt.txt')), 'tool_ids' => $toolIds]],
    'tts' => ['expressive_mode' => true],
]];
[$st, $b] = http_call('PATCH', "$api/agents/" . rawurlencode($id), $H, json_encode($body, JSON_UNESCAPED_SLASHES), 30);
if ($st !== 200) exit("agent update failed: HTTP $st " . substr($b, 0, 400) . "\n");

[$st, $b] = http_call('GET', "$api/agents/" . rawurlencode($id), $H, null, 15);
$c = json_decode($b, true)['conversation_config'] ?? [];
echo "expressive_mode: " . json_encode($c['tts']['expressive_mode'] ?? null) . ", model: " . ($c['tts']['model_id'] ?? '?') . "\n";
echo "prompt has VOICE rules: " . (str_contains($c['agent']['prompt']['prompt'] ?? '', 'audio tags') ? 'yes' : 'NO') . ", tools kept: " . count($c['agent']['prompt']['tool_ids'] ?? []) . "\n";
echo "max duration still: " . ($c['conversation']['max_duration_seconds'] ?? '?') . " s\n";
