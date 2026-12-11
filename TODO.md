# TODO — NewsFlip
<!-- format: ../Touchpoint/AOB/todo-system-spec.md · numbers never change · next: #6 -->

## now
- [ ] #2 🟡 👤 Cesar's OK to publish the team photo
      `video-src/**/team-photo.*` (Ahmet & Cesar) is git-ignored in the public repo. If he agrees,
      delete the last line of `.gitignore`, then commit and push the three photo files.
- [ ] #3 ⭕ Portfolio video credits use first names only
      The published videos (aobasar.com/projects/NewsFlip/video/) may still show both full names (with surnames).
      The sources now say "Ahmet & Cesar" (`video-src/titles/titles.html`, `video-src/v3/scenes.html`):
      rebuild the videos (`video-src/README.md`) and redeploy (`./scripts/deploy-demo.sh`) if the old title shows.

## later

## unplanned

## ideas
- [ ] #4 💭 Ask GitHub Support to purge the cached commit b66c8b5
      Replaced by 994ac86 (force push, 2026-12-10) but still opens by its full SHA. Only the account owner can ask.
- [ ] #5 💭 Local pre-commit secret check
      A git pre-commit hook (e.g. gitleaks) or a Claude Code hook that stops a commit with a key-shaped string,
      before GitHub's push protection sees it.

## done
- [x] #1 ✅ GitHub repo public: current version pushed; deploy server, agent hosts and tailnet URL moved to `.env.local` / `CLAUDE.local.md`; `dist/` and team photo ignored; README trademark note; first names only; description, website, topics; secret scanning + push protection on — 2026-12-10
