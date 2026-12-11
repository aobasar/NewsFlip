<?php
// POST /api/jokes.php {category, style, exclude:[jokeIds], prev?: jokeId} — next joke.
// With prev (a joke this server wrote earlier in the session) the joke also carries a spoken segue.
// Order of preference: AI joke about a real article > AI topic joke > fictional fixture.
require_once __DIR__ . '/../../lib/providers.php';
require_method('POST');
require_same_origin();
$in = read_json_body();
$category = pick($in, 'category', array_keys(NF_CATEGORIES), '');
if ($category === '') json_error('bad_category', 'Unknown category.');
$style = pick($in, 'style', array_keys(NF_STYLES), 'standup');
$exclude = array_values(array_filter((array)($in['exclude'] ?? []), fn($x) => is_string($x) && strlen($x) < 64));
nf_session();
$prevId = is_string($in['prev'] ?? null) ? $in['prev'] : '';
$previous = $_SESSION['jokes'][$prevId] ?? null; // only jokes this server produced

$ps = provider_status();
$status = [
    'news' => $ps['news'] ? ($ps['llm'] ? 'pending' : 'ticker only (jokes need an AI key)') : 'not configured',
    'llm' => $ps['llm'] ? 'pending' : 'not configured',
];
$joke = null;

$budgetNote = $ps['llm'] ? spend_budget('llm', true) : null;
if ($budgetNote) $status['llm'] = 'limit reached: ' . $budgetNote;
if ($ps['llm'] && !$budgetNote) {
    $usedArticles = $_SESSION['usedArticles'] ?? [];
    $recentSetups = array_column($_SESSION['jokes'] ?? [], 'setup');
    nf_session_close(); // don't block this visitor's other requests during the slow call

    $candidates = [];
    if ($ps['news']) {
        try {
            $candidates = array_values(array_filter(news_articles($category), fn($a) => !in_array($a['id'], $usedArticles, true)));
            shuffle($candidates);
            $status['news'] = $candidates ? 'live' : 'no fresh eligible articles';
        } catch (ProviderError $e) {
            $status['news'] = 'error: ' . $e->getMessage();
        }
    }
    try {
        // Try up to two articles (the model may reject one as unsuitable), then a generic topic joke.
        foreach (array_merge(array_slice($candidates, 0, 2), [null]) as $article) {
            $out = llm_joke($category, $style, $article, $recentSetups, $previous);
            if ($article) $usedArticles[] = $article['id'];
            if (!$out['eligible']) continue;
            $joke = [
                'id' => 'ai-' . bin2hex(random_bytes(5)),
                'category' => $category,
                'mode' => $article ? 'live' : 'ai',
                'source' => $article ? [
                    'id' => $article['id'], 'title' => $article['title'], 'description' => $article['description'],
                    'publisher' => $article['publisher'], 'url' => $article['url'], 'publishedAt' => $article['publishedAt'],
                ] : null,
                'sourceSummary' => $out['sourceSummary'],
                'setup' => $out['setup'], 'punchline' => $out['punchline'], 'effect' => $out['effect'], 'satire' => true,
                'segue' => $previous ? clamp_text((string)($out['segue'] ?? ''), 120) : '',
                'tone' => in_array($out['tone'] ?? null, NF_TONES, true) ? $out['tone'] : 'surprised',
                'note' => $article ? 'Satire based on a real article. Facts are in the source link.' : 'AI-written topic joke, no news source.',
            ];
            if (!$article && $status['news'] === 'live') $status['news'] = 'articles rejected as unsuitable';
            break;
        }
        $status['llm'] = $joke ? 'live' : 'declined';
    } catch (ProviderError $e) {
        $status['llm'] = 'error: ' . $e->getMessage();
    }
    nf_session();
    $_SESSION['usedArticles'] = array_slice($usedArticles, -50);
}

if (!$joke) {
    $joke = fixture_joke($category, $exclude);
    nf_session();
}
if ($previous && trim((string)($joke['segue'] ?? '')) === '') $joke['segue'] = fixture_segue($style, ($previous['category'] ?? $category) !== $category);
$joke['segue'] ??= '';
$joke['providers'] = $status;
$joke['style'] = $style;
$_SESSION['jokes'][$joke['id']] = ['setup' => $joke['setup'], 'punchline' => $joke['punchline'], 'segue' => $joke['segue'],
    'tone' => $joke['tone'] ?? 'surprised', 'category' => $category];
$_SESSION['jokes'] = array_slice($_SESSION['jokes'], -30, null, true);
json_out($joke);
