<?php
// One-time setup: creates the private "NewsFlip Comedian" ElevenLabs agent + its 3 client tools.
// Run: php scripts/create-agent.php   → prints the agent ID to put in .env.local as ELEVENLABS_AGENT_ID.
require __DIR__ . '/../lib/bootstrap.php';
if (env('ELEVENLABS_AGENT_ID') !== '') exit("ELEVENLABS_AGENT_ID already set; not creating another agent.\n");
$key = env('ELEVENLABS_API_KEY');
if ($key === '') exit("ELEVENLABS_API_KEY missing\n");
$H = ['Content-Type: application/json', 'xi-api-key: ' . $key];

function el(string $method, string $path, array $body): array {
    global $H;
    [$st, $b, $err] = http_call($method, "https://api.elevenlabs.io$path", $H, json_encode($body, JSON_UNESCAPED_SLASHES), 30);
    return [$st, json_decode($b, true), $err ?: substr($b, 0, 400)];
}

$tools = [
    ['play_sound_effect', 'Play a short studio sound effect after a punchline. Use sparingly.',
        ['effect' => 'One of: rimshot, laugh, applause, boo, crickets, drumroll'], ['effect']],
    ['set_topic', 'Change the comedy topic shown on screen.',
        ['topic' => 'One of: money, traffic, tech, work, politics, daily'], ['topic']],
    ['show_caption', 'Show a short punchline caption on screen (max 160 characters).',
        ['text' => 'The caption text'], ['text']],
];
$toolIds = [];
foreach ($tools as [$name, $desc, $props, $req]) {
    $properties = [];
    foreach ($props as $p => $d) $properties[$p] = ['type' => 'string', 'description' => $d];
    [$st, $d, $raw] = el('POST', '/v1/convai/tools', ['tool_config' => [
        'type' => 'client', 'name' => $name, 'description' => $desc, 'expects_response' => true,
        'parameters' => ['type' => 'object', 'properties' => $properties, 'required' => $req],
    ]]);
    if ($st !== 200 || empty($d['id'])) exit("tool $name failed: HTTP $st $raw\n");
    $toolIds[] = $d['id'];
    echo "tool  $name → {$d['id']}\n";
}

$prompt = trim(file_get_contents(__DIR__ . '/agent-prompt.txt')); // shared with update-agent-prompt.php

$agent = [
    'name' => 'NewsFlip Comedian',
    'tags' => ['newsflip'],
    'conversation_config' => [
        'agent' => [
            'first_message' => "Welcome to NewsFlip! Pick a pain: {{topic}}, or anything else.",
            'language' => 'en',
            'prompt' => ['prompt' => $prompt, 'tool_ids' => $toolIds],
            'dynamic_variables' => ['dynamic_variable_placeholders' => ['topic' => 'Everyday Life', 'style' => 'Stand-up', 'headline' => 'none']],
        ],
        'tts' => ['voice_id' => env('ELEVENLABS_VOICE_ID', 'N2lVS1w4EtoT3dr4eOWO')],
    ],
    'platform_settings' => ['auth' => [
        'enable_auth' => true,
        // Hosts allowed to start a conversation: AGENT_ALLOWED_HOSTS in .env.local (comma-separated), e.g. your LAN IP and Tailscale name.
        'allowlist' => array_map(fn($h) => ['hostname' => $h],
            array_values(array_filter(array_map('trim', explode(',', env('AGENT_ALLOWED_HOSTS', 'localhost,127.0.0.1')))))),
    ]],
];
[$st, $d, $raw] = el('POST', '/v1/convai/agents/create', $agent);
if ($st !== 200) {
    echo "create with placeholders failed (HTTP $st): $raw\nretrying without dynamic_variables block…\n";
    unset($agent['conversation_config']['agent']['dynamic_variables']);
    [$st, $d, $raw] = el('POST', '/v1/convai/agents/create', $agent);
}
if ($st !== 200 || empty($d['agent_id'])) exit("agent create failed: HTTP $st $raw\n");
echo "AGENT_ID={$d['agent_id']}\n";
