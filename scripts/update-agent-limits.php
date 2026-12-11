<?php
// Cap Talk live on the ElevenLabs side, so no browser can keep a call open for long.
// ElevenLabs accepts 60..7200 s, so the agent's hard cap is max(60, LIVE_MAX_SECONDS + 20); the page itself
// ends the call after LIVE_MAX_SECONDS (default 15). Clients can't override the agent's cap.
// Run: php scripts/update-agent-limits.php
require __DIR__ . '/../lib/bootstrap.php';
$id = env('ELEVENLABS_AGENT_ID');
if ($id === '') exit("ELEVENLABS_AGENT_ID missing\n");
$seconds = max(60, env_int('LIVE_MAX_SECONDS', 15) + 20); // +20 s so the page's goodbye is never cut off
$H = ['Content-Type: application/json', 'xi-api-key: ' . env('ELEVENLABS_API_KEY')];
$url = 'https://api.elevenlabs.io/v1/convai/agents/' . rawurlencode($id);

$body = ['conversation_config' => [
    'conversation' => ['max_duration_seconds' => $seconds],
    'agent' => ['max_conversation_duration_message' => "That's our time! You've been a great audience. Thanks for flipping the news with me!"],
]];
[$st, $b] = http_call('PATCH', $url, $H, json_encode($body, JSON_UNESCAPED_SLASHES), 30);
if ($st !== 200) exit("update failed: HTTP $st " . substr($b, 0, 300) . "\n");

[$st, $b] = http_call('GET', $url, $H, null, 15);
$a = json_decode($b, true);
$c = $a['conversation_config'] ?? [];
echo "max_duration_seconds: " . ($c['conversation']['max_duration_seconds'] ?? '?') . "\n";
echo "goodbye line: " . ($c['agent']['max_conversation_duration_message'] ?? '?') . "\n";
echo "client may override duration: " . json_encode($a['platform_settings']['overrides']['conversation_config_override']['conversation']['max_duration_seconds'] ?? null) . "\n";
echo "prompt still set: " . (($c['agent']['prompt']['prompt'] ?? '') !== '' ? 'yes' : 'NO') . ", tools: " . count($c['agent']['prompt']['tool_ids'] ?? []) . "\n";
