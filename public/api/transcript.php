<?php
// POST /api/transcript.php — append live-talk events to logs/live-talk-YYYY-MM-DD.txt (Pacific time).
// Body: {event: start|message|reaction|end, session, role?, text?, conversationId?, topic?, style?}
// Text only: no audio is stored. Files live outside the web root and are git-ignored.
require_once __DIR__ . '/../../lib/bootstrap.php';
require_method('POST');
require_same_origin();
if (!env_bool('SAVE_LIVE_TRANSCRIPTS', true)) json_out(['saved' => false]);
$in = read_json_body();
$event = pick($in, 'event', ['start', 'message', 'reaction', 'end'], '');
$session = preg_replace('/[^a-z0-9]/i', '', (string)($in['session'] ?? '')) ?: 'unknown';
$session = substr($session, 0, 8);
if ($event === '') json_error('bad_event', 'Unknown event.');

nf_session(); // cap lines per visitor so the endpoint can't fill the disk
$lines = (int)($_SESSION['transcriptLines'] ?? 0);
if ($lines >= 2000) json_out(['saved' => false, 'note' => 'transcript line limit reached']);
$_SESSION['transcriptLines'] = $lines + 1;
nf_session_close();

date_default_timezone_set('America/Los_Angeles');
$one = fn($s, $max) => clamp_text(str_replace(["\r", "\n"], ' ', (string)$s), $max);
$time = date('H:i:s');
$tag = "#$session";
$line = match ($event) {
    'start' => "\n=== " . date('Y-m-d H:i:s T') . " $tag LIVE SESSION STARTED"
        . ' | topic: ' . $one($in['topic'] ?? '', 40) . ' | style: ' . $one($in['style'] ?? '', 40)
        . ' | conversation: ' . $one($in['conversationId'] ?? '-', 80) . " ===",
    'message' => "[$time $tag] " . (($in['role'] ?? '') === 'agent' ? 'COMEDIAN' : 'AUDIENCE') . ': ' . $one($in['text'] ?? '', 1000),
    'reaction' => "[$time $tag] (audience button: " . $one($in['text'] ?? '', 20) . ')',
    'end' => "=== " . date('Y-m-d H:i:s T') . " $tag SESSION ENDED ===",
};
$file = NF_ROOT . '/logs/live-talk-' . date('Y-m-d') . '.txt';
file_put_contents($file, $line . "\n", FILE_APPEND | LOCK_EX);
json_out(['saved' => true]);
