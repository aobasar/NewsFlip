<?php
// Push scripts/agent-prompt.txt (and the first message) to the existing NewsFlip agent.
// Run: php scripts/update-agent-prompt.php
require __DIR__ . '/../lib/bootstrap.php';
$id = env('ELEVENLABS_AGENT_ID');
if ($id === '') exit("ELEVENLABS_AGENT_ID missing\n");
$H = ['Content-Type: application/json', 'xi-api-key: ' . env('ELEVENLABS_API_KEY')];
$url = 'https://api.elevenlabs.io/v1/convai/agents/' . rawurlencode($id);

// Read current config so tool_ids are kept (a partial prompt object could otherwise drop them).
[$st, $b] = http_call('GET', $url, $H, null, 15);
$cur = json_decode($b, true);
if ($st !== 200) exit("read failed: HTTP $st\n");
$toolIds = $cur['conversation_config']['agent']['prompt']['tool_ids'] ?? [];

$body = ['conversation_config' => ['agent' => [
    'first_message' => "Welcome to NewsFlip! Pick a pain: {{topic}}, or anything else.",
    'prompt' => ['prompt' => trim(file_get_contents(__DIR__ . '/agent-prompt.txt')), 'tool_ids' => $toolIds],
]]];
[$st, $b, $err] = http_call('PATCH', $url, $H, json_encode($body, JSON_UNESCAPED_SLASHES), 30);
if ($st !== 200) exit("update failed: HTTP $st " . substr($b, 0, 300) . "\n");

[$st, $b] = http_call('GET', $url, $H, null, 15);
$a = json_decode($b, true)['conversation_config']['agent'] ?? [];
echo "updated. first_message: {$a['first_message']}\n";
echo "prompt starts: " . substr($a['prompt']['prompt'] ?? '', 0, 80) . "…\n";
echo "tool_ids kept: " . count($a['prompt']['tool_ids'] ?? []) . "\n";
