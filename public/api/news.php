<?php
// GET /api/news.php?category=money — recent, safety-screened headlines for the ticker.
require_once __DIR__ . '/../../lib/providers.php';
require_method('GET');
$category = pick($_GET, 'category', array_keys(NF_CATEGORIES), '');
if ($category === '') json_error('bad_category', 'Unknown category.');
if (!provider_status()['news']) json_out(['mode' => 'demo', 'articles' => [], 'note' => 'News provider not configured.']);
try {
    $articles = array_slice(news_articles($category), 0, 8);
    json_out(['mode' => 'live', 'articles' => array_map(fn($a) => [
        'id' => $a['id'], 'title' => $a['title'], 'publisher' => $a['publisher'], 'url' => $a['url'], 'publishedAt' => $a['publishedAt'],
    ], $articles)]);
} catch (ProviderError $e) {
    json_out(['mode' => 'demo', 'articles' => [], 'note' => $e->getMessage(), 'retryable' => $e->retryable]);
}
