<?php
// Video-only comic sound effects (ElevenLabs Sound Effects, 40 credits/s; approved 2026-12-03).
require __DIR__ . '/../../lib/bootstrap.php';
$fx = [
  'stamp'   => ['Heavy rubber stamp slamming down hard on paper on a wooden desk, single loud thud', 1.0],
  'bells'   => ['Sleigh bells jingle shake, short festive Christmas jingle', 1.0],
  'marker'  => ['Felt marker pen quickly striking through a word on a whiteboard, one squeaky stroke', 0.7],
  'boing'   => ['Cartoon spring boing sound effect, comedic bouncy', 0.8],
  'typewriter' => ['Old mechanical typewriter typing quickly, several key clacks', 1.2],
  'keyboard'=> ['Frantic panicked keyboard mashing, very fast typing on a laptop keyboard', 1.5],
  'scratch' => ['Vinyl record scratch, comedic sudden stop', 0.8],
  'click'   => ['Single light switch clicking off in a quiet room', 0.5],
];
$key = env('ELEVENLABS_API_KEY'); $secs = 0;
foreach ($fx as $name => [$prompt, $d]) {
    $file = __DIR__ . "/fx/$name.mp3";
    if (is_file($file)) { echo "skip $name\n"; continue; }
    [$st, $body, $err] = http_call('POST', 'https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128',
        ['Content-Type: application/json', 'xi-api-key: ' . $key],
        json_encode(['text' => $prompt, 'duration_seconds' => $d, 'prompt_influence' => 0.6]), 120);
    if ($st !== 200 || $err) { echo "FAIL $name: HTTP $st\n"; continue; }
    file_put_contents($file, $body); $secs += $d; echo "ok $name\n";
}
echo "seconds generated: $secs\n";
