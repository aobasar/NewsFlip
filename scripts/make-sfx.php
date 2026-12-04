<?php
// One-time generator for the studio sound effects (ElevenLabs Sound Effects API).
// Run: php scripts/make-sfx.php [--force]   Files land in public/assets/sfx/<name>.mp3
require __DIR__ . '/../lib/bootstrap.php';
$force = in_array('--force', $argv, true);
$fx = [
    'laugh'    => ['Live comedy club audience laughing loudly together, warm genuine crowd laughter', 3.0],
    'applause' => ['Enthusiastic audience applause and cheering in a small theater', 3.0],
    'boo'      => ['Small comedy club crowd booing playfully, groaning boo', 2.5],
    'crickets' => ['Crickets chirping in an awkwardly silent room, comedic silence', 3.0],
    'rimshot'  => ['Drum rimshot ba dum tss comedy sting, snare snare cymbal', 1.5],
    'drumroll' => ['Short snare drum roll building suspense', 1.5],
    'intro'    => ['Short upbeat late night talk show intro jingle with brass and drums', 3.0],
    'silence'  => ['Awkward silence in a theater, one person coughs once', 2.0],
];
$key = env('ELEVENLABS_API_KEY');
if ($key === '') exit("ELEVENLABS_API_KEY missing\n");
foreach ($fx as $name => [$prompt, $secs]) {
    $file = __DIR__ . "/../public/assets/sfx/$name.mp3";
    if (is_file($file) && !$force) { echo "skip $name (exists)\n"; continue; }
    [$st, $body, $err] = http_call('POST', 'https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128',
        ['Content-Type: application/json', 'xi-api-key: ' . $key],
        json_encode(['text' => $prompt, 'duration_seconds' => $secs, 'prompt_influence' => 0.5]), 60);
    if ($st !== 200 || $err) { echo "FAIL $name: HTTP $st $err " . substr($body, 0, 200) . "\n"; continue; }
    file_put_contents($file, $body);
    printf("ok   %-9s %6d bytes\n", $name, strlen($body));
}
