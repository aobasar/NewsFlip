<?php
// POST /api/react.php {jokeId, reaction, style} — the comedian's short comeback.
require_once __DIR__ . '/../../lib/providers.php';
require_method('POST');
require_same_origin();
$in = read_json_body();
$reaction = pick($in, 'reaction', NF_REACTIONS, '');
if ($reaction === '') json_error('bad_reaction', 'Unknown reaction.');
$style = pick($in, 'style', array_keys(NF_STYLES), 'standup');
$jokeId = is_string($in['jokeId'] ?? null) ? $in['jokeId'] : '';

nf_session();
$joke = $_SESSION['jokes'][$jokeId] ?? null; // only jokes this server produced
if (!$joke) json_error('unknown_joke', 'Joke not found in this session.', false, 404);

$line = null; $mode = 'demo'; $note = null;
$budgetNote = provider_status()['llm'] ? spend_budget('llm', true) : null;
if ($budgetNote) $note = $budgetNote;
if (provider_status()['llm'] && !$budgetNote) {
    nf_session_close();
    try {
        $line = llm_comeback($joke, $reaction, $style);
        $mode = 'ai';
    } catch (ProviderError $e) {
        $note = 'AI comeback failed, using a prewritten line: ' . $e->getMessage();
    }
    nf_session();
}
$line ??= fixture_comeback($reaction);
$_SESSION['comebacks'][$jokeId] = $line;
$_SESSION['comebackReactions'][$jokeId] = $reaction; // sets the comeback's tone of voice
json_out(['jokeId' => $jokeId, 'reaction' => $reaction, 'line' => $line, 'mode' => $mode, 'note' => $note]);
