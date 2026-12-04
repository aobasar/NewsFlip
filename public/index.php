<?php
require_once __DIR__ . '/../lib/bootstrap.php';
$ps = provider_status();
$lan = lan_url();
$config = [
    'version' => NF_VERSION,
    'lanUrl' => $lan,
    'providers' => $ps,
    'categories' => NF_CATEGORIES,
    'styles' => NF_STYLES,
    'pauseMs' => env_int('PUNCHLINE_PAUSE_MS', 1100),
    'reactionTimeoutMs' => env_int('REACTION_TIMEOUT_MS', 9000),
    'introLines' => json_decode((string)file_get_contents(NF_ROOT . '/data/fixtures.json'), true)['intros'] ?? [],
];
$liveAny = $ps['llm'] || $ps['voice'] || $ps['agent'];
$pillText = $liveAny ? 'LIVE AI' : ($ps['news'] ? 'DEMO · NEWS' : 'DEMO');
$viaTailscale = str_contains($lan, '.ts.net');
header('Cache-Control: no-store');
?><!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>NewsFlip | AI Comedy Studio</title>
<meta name="description" content="NewsFlip turns everyday frustrations into short interactive AI comedy. Flip the mood, not the facts.">
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>🎙️</text></svg>">
<link rel="stylesheet" href="assets/css/style.css?v=<?= filemtime(__DIR__ . "/assets/css/style.css") ?>">
</head>
<body>
<div class="app" id="app" data-state="idle">

  <header class="topbar">
    <div class="brand" aria-label="NewsFlip">
      <span class="brand-news">News</span><span class="brand-flip">Flip</span><span class="brand-dot">.</span>
    </div>
    <div class="tagline">Flip the mood, not the facts</div>
    <div class="topbar-right">
      <span class="pill pill-onair" id="onAir" hidden>● ON AIR</span>
      <span class="pill <?= $liveAny ? 'pill-live' : 'pill-demo' ?>" id="modePill"
            title="<?= $liveAny ? 'Some real AI services are connected' : 'No AI keys: fictional jokes and browser voice' ?>">
        <?= $pillText ?>
      </span>
    </div>
  </header>

  <main class="layout">
    <!-- ============================ STAGE ============================ -->
    <section class="panel stage" aria-labelledby="showTitle">
      <div class="stage-head">
        <span class="stage-status" id="stageStatus">● READY</span>
        <span class="eyebrow">AI comedian</span>
      </div>

      <div class="stage-hero">
        <div class="mic" aria-hidden="true">🎙️</div>
        <h1 id="showTitle">The NewsFlip Show</h1>
        <div class="topic-line" id="topicLine">Pick a topic to begin</div>
        <div class="wave" id="wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
      </div>

      <div class="captions" aria-live="polite" aria-atomic="false">
        <p class="cap-setup" id="capSetup">What annoys you today?</p>
        <p class="cap-punch" id="capPunch"></p>
        <p class="cap-extra" id="capExtra"></p>
      </div>

      <div class="source" id="sourceBox" hidden>
        <span class="satire-tag">SATIRE</span>
        <span class="source-text" id="sourceText"></span>
        <a id="sourceLink" href="#" target="_blank" rel="noopener noreferrer">Original article ↗</a>
      </div>

      <ol class="phases" id="phases" aria-label="Performance progress">
        <li data-phase="intro">Intro</li>
        <li data-phase="setup">Setup</li>
        <li data-phase="pause">Pause</li>
        <li data-phase="punchline">Punchline</li>
        <li data-phase="reaction">Reaction</li>
      </ol>

      <div class="status-line" id="statusLine" role="status">Ready to perform</div>

      <div class="controls">
        <button class="btn btn-primary" id="btnStart" type="button"><span aria-hidden="true">▶</span> Start show</button>
        <button class="btn" id="btnLive" type="button" title="Talk to the comedian with your microphone"><span aria-hidden="true">🎤</span> Talk live</button>
        <button class="btn" id="btnNext" type="button" disabled>Next joke</button>
        <button class="btn" id="btnStop" type="button" disabled><span aria-hidden="true">■</span> Stop</button>
      </div>

      <div class="options">
        <label class="check"><input type="checkbox" id="optVoice" checked> Voice</label>
        <label class="check"><input type="checkbox" id="optFx" checked> Effects</label>
        <label class="check"><input type="checkbox" id="optIntro" checked> Intro</label>
        <label class="check"><input type="checkbox" id="optAuto" checked> Auto-continue</label>
        <label class="slider">Voice vol <input type="range" id="volVoice" min="0" max="1" step="0.05" value="0.9"></label>
        <label class="slider">FX vol <input type="range" id="volFx" min="0" max="1" step="0.05" value="0.6"></label>
      </div>
    </section>

    <!-- ============================ SIDE ============================= -->
    <aside class="side">
      <section class="panel" aria-labelledby="topicsTitle">
        <h2 id="topicsTitle">What annoys you today?</h2>
        <div class="eyebrow">Choose your comedy topic</div>
        <div class="topics" id="topics" role="radiogroup" aria-label="Comedy topic">
          <?php foreach (NF_CATEGORIES as $id => $c): ?>
          <button type="button" class="topic" role="radio" aria-checked="false" data-category="<?= $id ?>">
            <span class="topic-icon" aria-hidden="true"><?= $c['icon'] ?></span>
            <span class="topic-label"><?= htmlspecialchars($c['label']) ?></span>
          </button>
          <?php endforeach; ?>
        </div>
      </section>

      <section class="panel" aria-labelledby="reactTitle">
        <h2 id="reactTitle">Audience reactions</h2>
        <div class="reactions" id="reactions">
          <button type="button" class="react" data-reaction="laugh"    title="Shortcut: L"><span aria-hidden="true">😂</span> Laugh</button>
          <button type="button" class="react" data-reaction="applause" title="Shortcut: C"><span aria-hidden="true">👏</span> Clap</button>
          <button type="button" class="react" data-reaction="boo"      title="Shortcut: B"><span aria-hidden="true">👎</span> Boo</button>
          <button type="button" class="react" data-reaction="crickets" title="Shortcut: K"><span aria-hidden="true">🦗</span> Crickets</button>
          <button type="button" class="react" data-reaction="rimshot"  title="Shortcut: R"><span aria-hidden="true">🥁</span> Rimshot</button>
          <button type="button" class="react" data-reaction="silence"  title="Shortcut: M"><span aria-hidden="true">😐</span> Silence</button>
        </div>
        <div class="react-status" id="reactStatus">Waiting for the show to begin.</div>
      </section>

      <section class="panel bottom-card">
        <div class="style-box">
          <label class="eyebrow" for="styleSelect">Comedian style</label>
          <select id="styleSelect">
            <?php foreach (NF_STYLES as $id => $label): ?>
            <option value="<?= $id ?>"><?= htmlspecialchars($label) ?></option>
            <?php endforeach; ?>
          </select>
          <ul class="providers" id="providers" aria-label="Service status">
            <li data-on="<?= $ps['llm'] ? 1 : 0 ?>">AI jokes</li>
            <li data-on="<?= $ps['news'] ? 1 : 0 ?>">News</li>
            <li data-on="<?= $ps['voice'] ? 1 : 0 ?>">Voice</li>
            <li data-on="<?= $ps['agent'] ? 1 : 0 ?>">Live agent</li>
          </ul>
        </div>
        <a class="qr" href="<?= htmlspecialchars($lan) ?>" title="Open on another device on the same Wi-Fi">
          <div class="qr-code" id="qrCode" aria-hidden="true"></div>
          <div class="qr-text"><strong>Scan to join</strong><span><?= $viaTailscale ? 'Your Tailscale devices' : 'Same Wi-Fi' ?></span><code><?= htmlspecialchars(preg_replace('#^https?://|/$#', '', $lan)) ?></code></div>
        </a>
      </section>
    </aside>
  </main>

  <div class="ticker" aria-label="News ticker">
    <span class="ticker-label">BREAKING NEWS</span>
    <div class="ticker-track"><div class="ticker-move" id="tickerMove">LIFE IS EXPENSIVE. LAUGHTER IS STILL FREE. &nbsp;•&nbsp; PICK A TOPIC TO FLIP THE MOOD.</div></div>
  </div>

  <footer class="footer">
    <span>NewsFlip. Satire for entertainment: jokes are comedy, sources link to the real story.</span>
    <span id="footerStatus"><?= $liveAny ? '' : 'Demo mode: fictional jokes, browser voice, synthetic sound effects.' ?></span>
    <span>v<?= NF_VERSION ?> · Desktop demo</span>
  </footer>
</div>

<script>window.NF_CONFIG = <?= json_encode($config, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_HEX_TAG) ?>;</script>
<script src="assets/vendor/qrcode-generator-2.0.4.js"></script>
<script src="assets/js/audio.js?v=<?= filemtime(__DIR__ . "/assets/js/audio.js") ?>"></script>
<script src="assets/js/app.js?v=<?= filemtime(__DIR__ . "/assets/js/app.js") ?>"></script>
</body>
</html>
