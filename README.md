# NewsFlip | AI Comedy Studio

**Flip the mood, not the facts.** An AI comedian turns everyday frustrations and suitable current news
into short interactive comedy: setup, pause, punchline, audience reaction, comeback.
Slapathon hackathon project (Ahmet & Cesar). Plain PHP + HTML/CSS/JS, no build step.

## Run

```bash
./scripts/serve.sh
```

What it runs (keep the two in sync):

```bash
PHP_CLI_SERVER_WORKERS=4 php -d max_execution_time=90 -S 0.0.0.0:8005 -t public public/router.php
```

- Mac: http://localhost:8005 (if Chrome redirects elsewhere, use http://127.0.0.1:8005 or the LAN address)
- Phones on the same Wi-Fi: scan the QR code in the bottom-right corner.
- Private HTTPS for your own devices (also enables the microphone on phones):
  `tailscale serve --bg 8005` → `https://<machine>.<tailnet>.ts.net/` · stop with `tailscale serve --https=443 off`

Requires PHP 8.1+ with the curl extension (macOS: `brew install php`).

## Configuration

All keys go in `.env.local` (git-ignored, outside the web root, never sent to the browser).
See `.env.example` for every setting. Everything is optional:

| Keys present | What you get |
|---|---|
| none | DEMO: 18 fictional jokes, browser voice, synthetic sound effects |
| `NEWSAPI_KEY` | real headlines in the ticker |
| + `OPENAI_API_KEY` or `ANTHROPIC_API_KEY` | AI jokes written from real articles, with source link; AI comebacks |
| + `ELEVENLABS_API_KEY` + `ELEVENLABS_VOICE_ID` | ElevenLabs voice for the scripted show |
| + `ELEVENLABS_AGENT_ID` | "Talk live" microphone conversation (setup: `docs/elevenlabs-agent.md`) |

Short names `OPENAI_KEY`, `ELEVENLABS_KEY`, `ANTHROPIC_KEY` are accepted too.
`LLM_PROVIDER` defaults to whichever LLM key exists.

## How it works

```
public/index.php          page (layout, QR code, config for the browser)
public/assets/js/app.js   show state machine: intro → setup → pause → punchline → reaction → comeback
public/assets/js/audio.js plays the generated clips in public/assets/sfx/ (synthetic fallback)
public/api/*.php          health, news, jokes, react, voice, agent-session
lib/                      env + helpers, provider adapters (NewsAPI, OpenAI/Anthropic, ElevenLabs), prompts
data/fixtures.json        18 fictional demo jokes, comebacks, intro lines
```

Safety and cost controls:
- Articles are screened for tragedy/violence words, then the AI can still reject them as unsuitable.
- Jokes always carry a SATIRE label; real-news jokes link to the original article; demo jokes say they are fictional.
- The voice endpoint only speaks text the server wrote (no open text-to-speech proxy).
- Article IDs resolve from the server cache, never from client URLs. Cross-site POSTs are rejected.
- Per-visitor caps (`MAX_JOKES_PER_SESSION`, `MAX_AGENT_SESSIONS`) and a global `MAX_PAID_CALLS_PER_HOUR`.
- Generated audio is cached in `cache/tts/` so a repeated line is paid for once.

## Live talk transcripts

Every "Talk live" session is appended, line by line, to `logs/live-talk-YYYY-MM-DD.txt` (Pacific time, text only,
no audio). The footer shows a notice while it records. Watch it live: `tail -f logs/live-talk-$(date +%F).txt`.
Turn off with `SAVE_LIVE_TRANSCRIPTS=false` in `.env.local`. `logs/` is outside the web root and git-ignored.

## Tests

```bash
php tests/run.php        # offline unit checks (fixtures, safety filter, output validation)
```

## Status

| Part | Status |
|---|---|
| Layout 1280x800 / 1440x900, QR code | tested in Chrome |
| Scripted show, stop/next/auto-continue, reactions | tested in Chrome (demo + live keys) |
| NewsAPI headlines + article-based jokes | tested with real key |
| OpenAI joke writer + comebacks (`gpt-5.4-mini`) | tested with real key |
| ElevenLabs TTS | tested with real key (MP3 returned, played in show) |
| Anthropic joke writer | written, not tested (no key) |
| ElevenLabs live agent ("Talk live") | agent created (`scripts/create-agent.php`), signed URL verified; voice chat not yet tested by a person |
| Safari | not tested |

Sound effects: AI-generated clips in `public/assets/sfx/` (ElevenLabs Sound Effects, regenerate with
`php scripts/make-sfx.php --force`). If a file is missing, a synthetic Web Audio version plays instead.
Vendored libraries: `qrcode-generator` 2.0.4 (MIT, Kazuhiko Arase), `@elevenlabs/client` 1.39.0 (MIT).
