# NewsFlip: notes for Claude

AI comedy studio for the Slapathon hackathon (Ahmet & Cesar): an AI comedian turns everyday frustrations and
suitable current news into short interactive comedy (setup → pause → punchline → audience reaction → comeback),
plus a "Talk live" microphone conversation. Product spec: `NEWSFLIP_PROJECT.md`. User-facing docs: `README.md`.

## Stack (user's explicit choice: keep it)

Plain PHP 8.1+ (curl extension) + HTML/CSS/vanilla JS. **No Node, npm, Composer, build step or framework.**
Third-party browser code is vendored in `public/assets/vendor/` (qrcode-generator 2.0.4, @elevenlabs/client 1.39.0).

## Run

```bash
./scripts/serve.sh      # fixed port 8005, listens on 0.0.0.0 so phones on the same Wi-Fi can open it
php tests/run.php       # offline checks, run after every change (32 checks, all passing)
```

- Port 8005 is fixed and registered in SwiftBar. Never pick another port by hand.
- `serve.sh` sets `PHP_CLI_SERVER_WORKERS=4` (one slow AI call must not freeze the page) and
  `max_execution_time=90` (AI + TTS calls can exceed PHP's 30 s default).
- Chrome on the dev Mac redirects `localhost:8005` / `127.0.0.1:8005` to another app (old cached redirect).
  Test with the LAN address or the Tailscale URL instead.
- Private HTTPS (needed for the microphone on phones): `tailscale serve --bg 8005` →
  https://a-macbook-air.tailfd506f.ts.net (tailnet only). Currently **off**; stop with
  `tailscale serve --https=443 off`. Tailscale Funnel (public) was never enabled: ask before enabling it.

## Layout

```
public/                 web root (only this folder is served)
  index.php             page: layout, QR code, window.NF_CONFIG for the browser
  router.php            404 for hidden files and unknown paths
  api/*.php             health, news, jokes, react, voice, agent-session, transcript
  assets/js/app.js      show state machine (run tokens for cancel, single audio owner), live talk
  assets/js/audio.js    sound effects: assets/sfx/*.mp3, synthetic Web Audio fallback
lib/bootstrap.php       env loading + aliases, constants, helpers, budgets, cache, lan_url()
lib/providers.php       NewsAPI, OpenAI/Anthropic joke writer, ElevenLabs TTS + agent credentials, fixtures
lib/prompts.php         joke + comeback prompts and JSON schemas
data/fixtures.json      18 fictional demo jokes, comebacks, intro lines
scripts/                serve.sh, make-sfx.php, create-agent.php, update-agent-prompt.php, agent-prompt.txt
cache/  logs/           runtime only, outside the web root, git-ignored (cache is safe to delete)
AOB/                    user's private notes: don't edit unless asked
```

## Secrets and config

- Keys live only in `.env.local` (git-ignored, claude-ignored, outside the web root, never sent to the browser).
  **Never read, print or commit its values.** Append new non-secret settings with `>>` if needed.
- The user's key names are the short ones: `OPENAI_KEY`, `ELEVENLABS_KEY`, `NEWSAPI_KEY`.
  `NF_ENV_ALIASES` in `lib/bootstrap.php` maps them to `OPENAI_API_KEY` etc.
- Current non-secret settings: `LLM_PROVIDER=openai`, `LLM_MODEL=gpt-5.4-mini`, voice "Callum"
  (`ELEVENLABS_VOICE_ID=N2lVS1w4EtoT3dr4eOWO`), agent `agent_2501m8x0qaz5e2tst0x77mhmxe45`,
  `PUBLIC_URL` = the Tailscale URL (QR code points there; remove it to fall back to the Wi-Fi address).
- Every key is optional: with none, the app runs in DEMO mode (fixture jokes, browser voice, synthetic SFX).
  Any AI failure or exhausted budget falls back to fixtures. The show must never stop on an error.

## Rules to keep

- Satire label on every joke; real-news jokes link to the original article; tragedy words are filtered.
- No real-person or cloned voices (don't use the user's own ElevenLabs "Ahmet" voice).
- `voice.php` speaks only server-written text (no open TTS proxy); article IDs come from the server cache only;
  POSTs need a same-origin check.
- Spending caps: `MAX_JOKES_PER_SESSION` (20), `MAX_AGENT_SESSIONS` (30), `MAX_PAID_CALLS_PER_HOUR` (300).
  Refund the budget when a paid call fails.
- Live-talk transcripts: `logs/live-talk-YYYY-MM-DD.txt`, Pacific time, text only, footer shows a notice while
  recording (California is two-party consent). Toggle: `SAVE_LIVE_TRANSCRIPTS`.
- Live comedian answers stay short and punchy (`scripts/agent-prompt.txt`, push with
  `php scripts/update-agent-prompt.php`).

## Not yet tested

Anthropic joke writer (no key), a person actually talking to the live agent end to end, Safari.

## Git

Private repo: https://github.com/aobasar/NewsFlip (branch `main`, remote over SSH).
Author `Ahmet Basar <9959180+aobasar@users.noreply.github.com>` (never the real email); ask before committing
or pushing. `.claude-sessions` and `.devserver` are excluded locally in `.git/info/exclude`.
