<?php
// v3 narrator lines (approved by the user 2026-12-03: "yap", ~615 credits incl. sound effects).
require __DIR__ . '/../../lib/providers.php';
$lines = [
  'a1' => '[excited] Breaking news! Meet Ahmet and Cesar. Two buddies, one AI event, ninety minutes on the clock.',
  'a2' => 'The theme at VibeCraft was: flip it. Take something people hate... and make it fun.',
  'a3' => 'Nobody likes the news. So they gave it a comedian. [mischievously] Me.',
  'a4' => 'First hour? They were laughing too hard to work. Last fifteen minutes? They made me. [whispers] In a panic. I can tell.',
  'a5' => 'My job? You pick what annoys you. I turn it into a joke. The crowd reacts. I fire back. Real headlines too... or just talk to me live.',
  'a6' => 'My debut. Be nice.',
  'a7' => 'Thank you, VibeCraft, for a super fun night! I\'m NewsFlip, I\'ll be here all week... [whispers] they forgot to turn me off.',
];
$only = array_slice($argv, 1); $chars = 0;
foreach ($lines as $k => $t) {
    if ($only && !in_array($k, $only, true)) continue;
    $a = elevenlabs_tts($t, 'standup');
    if (!$a) { echo "$k FAILED\n"; continue; }
    file_put_contents(__DIR__ . "/voice/$k.mp3", $a); $chars += strlen($t); echo "$k ok\n";
}
echo "characters sent: $chars\n";
