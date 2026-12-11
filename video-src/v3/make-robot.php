<?php
// One cartoon robot comedian for the video (OpenAI image API, user-approved 2026-12-04). Key from .env.local, never printed.
require __DIR__ . '/../../lib/bootstrap.php';
$key = env('OPENAI_API_KEY');
if ($key === '') exit("no OpenAI key\n");
$model = $argv[1] ?? 'gpt-image-1';
$prompt = 'A cute, funny cartoon robot stand-up comedian, original character design, emoji style, full body, '
  . 'round silver-and-red robot head with big expressive LED eyes and a cheeky grin, one eye winking, a small antenna '
  . 'with a red light, wearing a tiny red bow tie, holding a vintage microphone in one hand and pointing at itself '
  . 'with the other hand proudly, bold clean outlines, glossy flat colours, no text, no logo, isolated on a transparent background';
[$st, $body, $err] = http_call('POST', 'https://api.openai.com/v1/images/generations',
    ['Content-Type: application/json', 'Authorization: Bearer ' . $key],
    json_encode(['model' => $model, 'prompt' => $prompt, 'size' => '1024x1024', 'background' => 'transparent',
                 'output_format' => 'png', 'quality' => 'medium', 'n' => 1]), 180);
if ($st !== 200 || $err) exit("FAIL HTTP $st $err " . substr(preg_replace('/sk-[A-Za-z0-9_-]+/', '[key]', $body), 0, 300) . "\n");
$j = json_decode($body, true);
$b64 = $j['data'][0]['b64_json'] ?? '';
if (!$b64) exit("no image in response\n");
file_put_contents(__DIR__ . '/robot.png', base64_decode($b64));
echo "ok robot.png (model $model)\n";
