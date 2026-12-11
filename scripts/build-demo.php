<?php
// Build the public, key-free demo as plain files in dist/demo/ (no PHP, no API keys, no server calls).
// Fictional demo jokes only; voices come from data/demo-voice (scripts/record-demo-voices.php), and lines
// without a recording use the browser's voice. Host dist/demo/ on any static host.
//   php scripts/build-demo.php
// Optional: DEMO_PUBLIC_URL=https://… php scripts/build-demo.php  (the page shows a QR code to that URL)
require __DIR__ . '/../lib/bootstrap.php';
$dist = NF_ROOT . '/dist/demo';

function rrmdir(string $d): void
{
    if (!is_dir($d)) return;
    foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($d, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::CHILD_FIRST) as $f) {
        $f->isDir() ? rmdir($f->getPathname()) : unlink($f->getPathname());
    }
    rmdir($d);
}
function put(string $rel, string $from): void
{
    global $dist;
    $to = "$dist/$rel";
    if (!is_dir(dirname($to))) mkdir(dirname($to), 0775, true);
    copy($from, $to);
}

rrmdir($dist); // only dist/demo, which this script owns
mkdir($dist, 0775, true);

putenv('NF_STATIC_BUILD=1');
ob_start();
include NF_ROOT . '/public/index.php';
$html = ob_get_clean();
file_put_contents("$dist/index.html", $html);

$pub = NF_ROOT . '/public';
foreach (['assets/css/style.css', 'assets/js/app.js', 'assets/js/audio.js', 'assets/vendor/qrcode-generator-2.0.4.js'] as $rel) put($rel, "$pub/$rel");
foreach (glob("$pub/assets/sfx/*.mp3") as $f) put('assets/sfx/' . basename($f), $f);

$manifest = json_decode((string)@file_get_contents(NF_ROOT . '/data/demo-voice/manifest.json'), true) ?: [];
foreach (array_unique($manifest) as $rel) put($rel, NF_ROOT . '/data/demo-voice/' . basename($rel));

// Safety: the demo must not contain keys or call the paid endpoints.
$leak = [];
foreach (['OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'ELEVENLABS_API_KEY', 'NEWSAPI_KEY', 'ACCESS_CODE'] as $name) {
    $v = env($name); // env() also resolves the short aliases (OPENAI_KEY, …)
    if (strlen($v) >= 6 && str_contains($html, $v)) $leak[] = $name;
}
if ($leak) { rrmdir($dist); exit('ABORTED: secret found in the page (' . implode(', ', array_unique($leak)) . ")\n"); }

$files = iterator_count(new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dist, FilesystemIterator::SKIP_DOTS)));
printf("Built %s: %d files, %d of the demo lines have a recorded voice.\n", $dist, $files, count($manifest));
