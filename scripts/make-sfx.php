<?php
// One-time generator for the studio sound effects (ElevenLabs Sound Effects API).
// Run: php scripts/make-sfx.php [--force] [name ...]   Files land in public/assets/sfx/<name>.mp3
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
    // Crowd variety: the page picks a different take each time (and varies speed and volume a little).
    'chuckle-1'  => ['Small comedy club audience chuckling softly, a few light laughs, short', 2.0],
    'chuckle-2'  => ['A handful of people in a theater giggling quietly at a witty remark', 2.0],
    'laugh-2'    => ['Comedy club crowd laughing heartily together, natural warm laughter', 3.0],
    'laugh-3'    => ['Live audience laughing with a few people clapping, genuine amused laughter', 3.0],
    'biglaugh-1' => ['Big comedy club audience roaring with laughter, loud wave of laughter that fades', 3.5],
    'biglaugh-2' => ['Theater audience bursting into big laughter and cheering, laughter dies down', 3.5],
    'applause-2' => ['Warm audience applause with a couple of whistles in a small comedy club', 3.0],
    'groan'      => ['Comedy club audience groaning at a bad pun, playful collective groan', 2.0],
    // Room tone: quiet audience murmur under the whole show (looped, ducked under speech).
    'room'       => ['Quiet comedy club room tone before a show, soft audience murmur, distant glasses clinking, no laughter, no music', 20.0, true],
    // Background bed under the show (looped in the browser, ducked under speech).
    'music'    => ['Light upbeat late night comedy club lounge jazz loop, walking upright bass, brushed drums, soft piano comping, no vocals, steady tempo', 30.0, true],
];
$key = env('ELEVENLABS_API_KEY');
if ($key === '') exit("ELEVENLABS_API_KEY missing\n");
$only = array_values(array_filter(array_slice($argv, 1), fn($a) => $a[0] !== '-'));
foreach ($fx as $name => $spec) {
    [$prompt, $secs] = $spec;
    $loop = $spec[2] ?? false;
    if ($only && !in_array($name, $only, true)) continue;
    $file = __DIR__ . "/../public/assets/sfx/$name.mp3";
    if (is_file($file) && !$force) { echo "skip $name (exists)\n"; continue; }
    [$st, $body, $err] = http_call('POST', 'https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128',
        ['Content-Type: application/json', 'xi-api-key: ' . $key],
        json_encode(['text' => $prompt, 'duration_seconds' => $secs, 'prompt_influence' => 0.5] + ($loop ? ['loop' => true] : [])), 120);
    if ($st !== 200 || $err) { echo "FAIL $name: HTTP $st $err " . substr($body, 0, 200) . "\n"; continue; }
    file_put_contents($file, $body);
    printf("ok   %-9s %6d bytes\n", $name, strlen($body));
}
