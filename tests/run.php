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

echo "\n$n checks, $fail failed\n";
exit($fail ? 1 : 0);
