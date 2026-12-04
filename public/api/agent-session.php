<?php
// POST /api/agent-session.php {category, style} — short-lived credential for the live comedian.
// The ElevenLabs API key stays here; the browser only gets a signed URL or a conversation token.
require_once __DIR__ . '/../../lib/providers.php';
require_method('POST');
require_same_origin();
if (!provider_status()['agent']) json_error('agent_unconfigured', 'ElevenLabs agent is not configured.', false, 503);
$in = read_json_body();
$category = pick($in, 'category', array_keys(NF_CATEGORIES), 'daily');
$style = pick($in, 'style', array_keys(NF_STYLES), 'standup');

spend_budget('agent');
nf_session_close();

// Optional vetted headline for context (from our own cache only).
$headline = 'none';
if (provider_status()['news']) {
    try {
        $a = news_articles($category)[0] ?? null;
        if ($a) $headline = $a['title'] . ' (' . $a['publisher'] . ')';
    } catch (ProviderError) { /* live chat works without news */ }
}

try {
    $cred = elevenlabs_agent_credential();
} catch (ProviderError $e) {
    refund_budget('agent');
    json_error($e->errCode, $e->getMessage(), $e->retryable, 502);
}
json_out($cred + [
    'dynamicVariables' => [
        'topic' => NF_CATEGORIES[$category]['label'],
        'style' => NF_STYLES[$style],
        'headline' => $headline,
    ],
]);
