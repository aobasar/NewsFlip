# NewsFlip | AI Comedy Studio

**Flip the mood, not the facts.** An AI comedian turns everyday frustrations and suitable current news
into short interactive comedy: setup, pause, punchline, audience reaction, comeback.
Made by Ahmet & Cesar ("The FlipSide Jokers") at VibeCraft: ThanksVibeMas, A Holiday Slopathon & Project Showcase (Dec 2, 2026). Plain PHP + HTML/CSS/JS, no build step.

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

Audience reaction: with **Auto reaction** on (the default), the audience reaction is picked when the
punchline starts (weighted random: mostly laugh or applause, sometimes boo or crickets, nudged by the joke's
`effect` hint), so the comeback text and voice are prepared while the punchline is spoken. The crowd sound
plays 0.5 s after the punchline, and the comeback starts about 1.2 s later while the crowd fades out.
Press a reaction button (or its shortcut key) during that moment to override the pick; the comeback for
your reaction is then written while the crowd sound plays. No rimshot plays automatically after the punchline.
Turn Auto reaction off to wait for a button instead (`REACTION_TIMEOUT_MS`, default 9 s).

Between jokes the comedian says a short **segue** ("In other news…"). The AI writes it together with the next
joke (no extra AI call, it gets the previous joke as context); demo jokes use the canned lines in
`data/fixtures.json` (`segues`, per style, with "new topic" variants). The next joke's segue and setup audio
are prepared while the current joke runs, so the show flows without a gap.

**Crowd:** each audience sound has several takes (`chuckle-*`, `laugh*`, `biglaugh-*`, `applause*`, `groan`), never the
same take twice in a row, with ±5 % speed and a little volume variation. The size follows the joke (an excited
punchline gets a big laugh, a deadpan one a chuckle; a boo is sometimes a groan). A chuckle follows most segues and
good comebacks and runs on under the next line at 30 %. A quiet room tone (`room.mp3`, audience murmur) plays under
the whole show with the Effects switch.

**Background music** (`public/assets/sfx/music.mp3`, a 30 s loop made with `php scripts/make-sfx.php music`)
plays from Start to Stop and ducks to about 20 % of its volume while the comedian talks and 45 % under crowd
sounds. Music checkbox and volume slider in the options. In Talk live it plays only under the comedian's voice
(about 10 %) and is silent while the microphone listens; the room tone stays off there.

The **intro** explains the show in a few playful lines per style; the topic is shown on screen.

**Expressive voice:** with `ELEVENLABS_TTS_MODEL_ID=eleven_v4_turbo` (or another Eleven v3/v4 model) each spoken
line gets an audio tag for its tone, e.g. `[curious]` for the setup, the AI's chosen punchline tone (`surprised`,
`excited`, `deadpan`, `whisper`, `mischievous`; demo jokes have a `tone` field), and a comeback that matches the
audience: `[laughs]` after a laugh, `[mock offended]` after a boo, `[awkwardly]` after crickets. Deadpan style stays
`[flatly]`; sports never whispers. Tags go only to the voice, never to the captions (`delivery_tag()` in
`lib/providers.php`). The "Expressive voice" checkbox turns it off for comparison.

Safety and cost controls:
- Articles are screened for tragedy/violence words, then the AI can still reject them as unsuitable.
- Jokes always carry a SATIRE label; real-news jokes link to the original article; demo jokes say they are fictional.
- The voice endpoint only speaks text the server wrote (no open text-to-speech proxy).
- Article IDs resolve from the server cache, never from client URLs. Cross-site POSTs are rejected.
- Per-visitor caps (`MAX_JOKES_PER_SESSION`, `MAX_VOICE_LINES_PER_SESSION`, `MAX_AGENT_SESSIONS`) and a global `MAX_PAID_CALLS_PER_HOUR`.
  Demo lines that already have a recording play for free. If the ElevenLabs voice fails, the line is shown as text
  instead of switching to the robotic browser voice.
- Generated audio is cached in `cache/tts/` so a repeated line is paid for once.

## Live talk transcripts

Every "Talk live" session is appended, line by line, to `logs/live-talk-YYYY-MM-DD.txt` (Pacific time, text only,
no audio). The footer shows a notice while it records. Watch it live: `tail -f logs/live-talk-$(date +%F).txt`.
Turn off with `SAVE_LIVE_TRANSCRIPTS=false` in `.env.local`. `logs/` is outside the web root and git-ignored.

## Talk live crowd

After most comedian replies (about 4 in 5, not the greeting or the goodbye) the page plays studio laughter itself:
laugh, big laugh, chuckle, sometimes a groan. The microphone is muted while it plays (at most 2.5 s, then the crowd
fades), so the comedian never hears the laughter as someone talking, and it is told afterwards that the audience
laughed. The comedian can also pick a sound itself (`play_sound_effect`: chuckle, laugh, biglaugh, applause, groan,
rimshot, boo, crickets, drumroll); then the page adds none. Its voice acts with audio tags (expressive mode on its
v4 voice); tags are stripped from captions and transcripts. Push prompt + tool + voice settings with
`php scripts/update-agent-live.php`.

## Talk live time limit

Each live talk lasts `LIVE_MAX_SECONDS` (default 15; set to 60 in this setup): the page counts down, then asks the comedian for a one-line
goodbye and hangs up. As a backstop the agent itself ends every call after LIVE_MAX_SECONDS + 20 s (at least 60, ElevenLabs' minimum), set with
`php scripts/update-agent-limits.php`; browsers can't override it.

## Putting it on the web

**Public demo, no API at all (recommended for sharing):**

```bash
php scripts/record-demo-voices.php        # dry run: lines to record + ElevenLabs credits
php scripts/record-demo-voices.php --go   # one-time recording into data/demo-voice/
php scripts/build-demo.php                # plain files in dist/demo/ → upload to any static host
```

The demo plays the 18 fictional jokes with the recorded voice (lines without a recording use the browser voice),
the real sound effects, and Auto reaction. It has no Talk live, no news and no server: visitors cost nothing.
Press a reaction button before the show and the comedian gives a quick tour; press one before the punchline and
it answers the heckle; after three jokes it wraps up its set and says what the full version does.
Optional `DEMO_PUBLIC_URL=https://… php scripts/build-demo.php` adds a QR code to that address.

**Full PHP version on a public server:** set `ACCESS_CODE` in `.env.local`. Visitors without the code get the
free demo (fixtures, browser voice); judges type the code under the comedian style box to unlock AI, voice, news
and Talk live for 12 hours (10 wrong guesses per hour per visitor). Talk live is then also capped per day:
`MAX_AGENT_SESSIONS_PER_DAY` (10) and `MAX_AGENT_SESSIONS_PER_IP` (3). Behind a proxy (e.g. Cloudflare) the
per-IP cap needs the real client IP in `REMOTE_ADDR`. Also set spending limits at the providers (OpenAI project
budget, a separate ElevenLabs key with a credit limit): they hold even if this code has a bug.

## Tests

```bash
php tests/run.php        # offline unit checks (fixtures, safety filter, output validation, access code, caps)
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
| Static demo (`dist/demo`) | tested in Chrome: show runs, recorded voices play, no API requests |
| Access code / unlock form, Talk live countdown | unit-tested; not yet tried in a browser |

Sound effects: AI-generated clips in `public/assets/sfx/` (ElevenLabs Sound Effects, regenerate with
`php scripts/make-sfx.php --force`). If a file is missing, a synthetic Web Audio version plays instead.
Vendored libraries: `qrcode-generator` 2.0.4 (MIT, Kazuhiko Arase), `@elevenlabs/client` 1.39.0 (MIT).

**Trademarks:** OpenAI is a trademark of OpenAI OpCo, LLC. Anthropic and Claude are trademarks of Anthropic, PBC.
ElevenLabs is a trademark of Eleven Labs, Inc. Chrome is a trademark of Google LLC. Safari is a trademark of Apple Inc.,
registered in the U.S. and other countries and regions. NewsAPI and Tailscale are trademarks of their respective owners. NewsFlip is an independent hackathon project and is not affiliated with, sponsored or endorsed
by any of them. Jokes are satire, written by AI.
