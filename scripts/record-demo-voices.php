<?php
// Record the voice for every line of the static demo once (ElevenLabs, costs credits), so the public demo
// plays mp3 files and never calls an API. Lines: demo jokes (setup + punchline), comebacks, segues, intros,
// and the off-script talk lines (early reaction, idle tour, demo outro).
//   php scripts/record-demo-voices.php        dry run: what would be recorded and roughly what it costs
//   php scripts/record-demo-voices.php --go   record the missing lines
// Output: data/demo-voice/<sha1>.mp3 + manifest.json ({"line text": "voice/<sha1>.mp3"}).
// Lines already in cache/tts (same voice, model and style) are copied, not paid for again.
require __DIR__ . '/../lib/providers.php';
$go = in_array('--go', $argv, true);
$f = fixtures();

// plain line (what the page shows and looks up) => [style for voice settings, text actually spoken]
$tagged = tts_supports_tags();
$lines = [];
$add = function (string $text, string $style, string $part, string $tone = '', string $reaction = '') use (&$lines, $tagged) {
    $lines[$text] = [$style, $tagged ? expressive_text($text, $style, $part, $tone, $reaction) : $text];
};
foreach ($f['jokes'] as $j) { $add($j['setup'], 'standup', 'setup'); $add($j['punchline'], 'standup', 'punchline', $j['tone'] ?? ''); }
foreach ($f['comebacks'] as $reaction => $pool) foreach ($pool as $line) $add($line, 'standup', 'comeback', '', $reaction);
foreach ($f['segues'] as $style => $kinds) foreach ($kinds as $pool) foreach ($pool as $line) $add($line, $style, 'segue');
foreach (array_keys(NF_STYLES) as $style) foreach (array_keys(NF_CATEGORIES) as $cat) $add(intro_line($style, $cat), $style, 'intro');
foreach ($f['talk'] ?? [] as $part => $pool) foreach ($pool as $line) $add($line, 'standup', $part);

$out = NF_ROOT . '/data/demo-voice';
if (!is_dir($out)) mkdir($out, 0775, true);
$manifestFile = "$out/manifest.json";
$manifest = [];

// Files are named after the spoken text (model included), so a new tone or model records again.
$fileFor = fn(string $spoken) => sha1(env('ELEVENLABS_TTS_MODEL_ID') . '|' . $spoken) . '.mp3';
$todo = []; $cached = 0; $done = 0;
foreach ($lines as $text => [$style, $spoken]) {
    $name = $fileFor($spoken);
    if (is_file("$out/$name")) { $manifest[$text] = "voice/$name"; $done++; continue; }
    $tts = NF_ROOT . '/cache/tts/' . sha1(env('ELEVENLABS_VOICE_ID') . '|' . env('ELEVENLABS_TTS_MODEL_ID') . "|$style|$spoken") . '.mp3';
    if (is_file($tts)) { copy($tts, "$out/$name"); $manifest[$text] = "voice/$name"; $cached++; continue; }
    $todo[$text] = [$style, $spoken];
}
$chars = array_sum(array_map(fn($x) => mb_strlen($x[1]), $todo));
$rate = preg_match('/turbo|flash/', env('ELEVENLABS_TTS_MODEL_ID')) ? 0.5 : 1.0;
printf("%d lines: %d already recorded, %d copied from cache, %d to record (%d characters, model %s).\n",
    count($lines), $done, $cached, count($todo), $chars, env('ELEVENLABS_TTS_MODEL_ID') ?: 'default');
printf("Cost: about %d ElevenLabs credits.\n", (int)ceil($chars * $rate));

if ($go && $todo) {
    if (!provider_status()['voice']) exit("ElevenLabs voice is not configured.\n");
    $i = 0;
    foreach ($todo as $text => [$style, $spoken]) {
        $i++;
        try {
            file_put_contents("$out/" . $fileFor($spoken), elevenlabs_tts($spoken, $style));
            $manifest[$text] = 'voice/' . $fileFor($spoken);
            echo "  [$i/" . count($todo) . "] ok\n";
        } catch (ProviderError $e) {
            echo "  [$i/" . count($todo) . "] FAILED: " . $e->getMessage() . "\n";
        }
        usleep(300000);
    }
} elseif ($todo) {
    echo "Dry run: nothing recorded. Add --go to record.\n";
}
if (!$go) exit("Dry run: the current recordings and manifest are unchanged.\n");
// Keep only current lines in the manifest, and delete recordings nothing points to any more.
$manifest = array_intersect_key($manifest, $lines);
file_put_contents($manifestFile, json_encode($manifest, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
foreach (glob("$out/*.mp3") as $mp3) {
    if (!in_array('voice/' . basename($mp3), $manifest, true)) unlink($mp3);
}
echo count($manifest) . " of " . count($lines) . " lines have a recording.\n";
