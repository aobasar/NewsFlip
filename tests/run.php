<?php
// Offline unit checks: php tests/run.php   (no network, no paid calls)
require __DIR__ . '/../lib/providers.php';
$fail = 0; $n = 0;
function ok(bool $c, string $name) { global $fail, $n; $n++; echo ($c ? "  ok   " : "  FAIL ") . $name . "\n"; if (!$c) $fail++; }

$f = fixtures();
ok(count($f['jokes']) === 18, '18 fixture jokes');
foreach (array_keys(NF_CATEGORIES) as $c) ok(count(array_filter($f['jokes'], fn($j) => $j['category'] === $c)) === 3, "3 fixtures for $c");
ok(count(array_unique(array_column($f['jokes'], 'id'))) === 18, 'fixture IDs unique');
foreach (NF_REACTIONS as $r) ok(!empty($f['comebacks'][$r]), "comebacks for $r");
foreach (array_keys(NF_STYLES) as $s) ok(isset($f['intros'][$s]), "intro for $s");
foreach (array_keys(NF_STYLES) as $s) ok(!empty($f['segues'][$s]['next']) && !empty($f['segues'][$s]['newTopic']), "segues for $s");
foreach (['early', 'about', 'outro'] as $k) ok(!empty($f['talk'][$k]), "talk lines: $k");
$dv = json_decode((string)@file_get_contents(NF_ROOT . '/data/demo-voice/manifest.json'), true) ?: [];
ok(!array_diff(array_merge(...array_values($f['talk'] ?? [])), array_keys($dv)), 'talk lines all have a demo recording');
ok(validate_joke_output(['eligible' => true, 'reason' => 'x', 'sourceSummary' => 'x', 'setup' => 'a', 'punchline' => 'b', 'effect' => 'none', 'segue' => str_repeat('a', 130)]) !== null, 'validation: rejects overlong segue');
ok(count(array_filter($f['jokes'], fn($j) => in_array($j['tone'] ?? null, NF_TONES, true))) === 18, 'every fixture joke has a valid tone');
ok(expressive_text('Hi', 'standup', 'comeback', '', 'laugh') === '[laughs] Hi', 'expressive: comeback to a laugh laughs');
ok(expressive_text('Hi', 'deadpan', 'punchline', 'excited') === '[flatly] Hi', 'expressive: deadpan style stays flat');
ok(expressive_text('Hi', 'sports', 'punchline', 'whisper') === '[excitedly] Hi', 'expressive: sports never whispers');

$j = fixture_joke('money', ['demo-money-01', 'demo-money-02']);
ok($j['id'] === 'demo-money-03' && $j['mode'] === 'demo' && $j['source'] === null, 'fixture skips excluded IDs, labelled demo');
$j = fixture_joke('money', ['demo-money-01', 'demo-money-02', 'demo-money-03']);
ok($j['category'] === 'money', 'fixture cycles when all used');

ok(!news_is_safe(['title' => 'Three killed in highway crash', 'description' => '']), 'safety: rejects tragedy');
ok(news_is_safe(['title' => 'Grocery prices climb again', 'description' => 'Shoppers pay more for eggs']), 'safety: allows everyday story');
ok(news_is_safe(['title' => 'Warehouse workers', 'description' => 'reward program']), 'safety: whole words only ("war" in "reward")');

$valid = ['eligible' => true, 'reason' => 'fine', 'sourceSummary' => 'x', 'setup' => 'a', 'punchline' => 'b', 'effect' => 'rimshot'];
ok(validate_joke_output($valid) === null, 'validation: accepts good joke');
ok(validate_joke_output(['eligible' => false, 'reason' => 'tragedy']) === null, 'validation: accepts ineligible');
ok(validate_joke_output(['eligible' => true, 'reason' => 'x'] + array_diff_key($valid, ['setup' => 1])) !== null, 'validation: rejects missing setup');
ok(validate_joke_output(['effect' => 'explosion'] + $valid) !== null, 'validation: rejects unknown effect');
ok(validate_joke_output(['setup' => str_repeat('a', 200)] + $valid) !== null, 'validation: rejects overlong setup');
ok(validate_joke_output('not json') !== null, 'validation: rejects non-object');

putenv('NF_TEST_A='); $_ENV['OPENAI_KEY'] = $_ENV['OPENAI_KEY'] ?? '';
ok(env('NF_DOES_NOT_EXIST', 'dflt') === 'dflt', 'env default when missing');
ok(str_contains(clamp_text("<b>hi</b>\n there", 50), 'hi there'), 'clamp_text strips tags/whitespace');

// Public hosting: access code (temporarily set for these checks only)
$saved = getenv('ACCESS_CODE');
putenv('ACCESS_CODE=test-code-123');
$_COOKIE = [];
ok(access_required() && !access_granted(), 'access: locked without cookie');
ok(provider_status()['demoOnly'] && !provider_status()['llm'] && !provider_status()['agent'], 'access: locked server uses no paid services');
$_COOKIE['nf_access'] = access_cookie_value(time() + 60);
ok(access_granted(), 'access: valid cookie unlocks');
$_COOKIE['nf_access'] = access_cookie_value(time() - 1);
ok(!access_granted(), 'access: expired cookie refused');
$_COOKIE['nf_access'] = (time() + 60) . '.' . str_repeat('0', 64);
ok(!access_granted(), 'access: forged cookie refused');
$_COOKIE = [];
putenv($saved === false ? 'ACCESS_CODE' : "ACCESS_CODE=$saved");

$k = 'test-' . bin2hex(random_bytes(4));
ok(counter_hit('test-counter', $k, 2, 'p1') && counter_hit('test-counter', $k, 2, 'p1') && !counter_hit('test-counter', $k, 2, 'p1'), 'counter: stops at the limit');
ok(counter_hit('test-counter', $k, 2, 'p2'), 'counter: resets in a new period');
@unlink(NF_ROOT . '/cache/test-counter.json');

putenv('NF_STATIC_BUILD=1');
ok(provider_status()['demoOnly'] && !provider_status()['voice'], 'static build: no paid services');
putenv('NF_STATIC_BUILD');

echo "\n$n checks, $fail failed\n";
exit($fail ? 1 : 0);
