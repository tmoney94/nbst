# No, But Seriously Though

GitHub Pages site for `nobutseriouslythough.com`. Publish from the `main` branch, folder `/` (root).

`index.html` at the repository root is the built page GitHub Pages serves. Styles and scripts are the hashed files in `assets/`. `src/main.js` and `src/styles.css` are the editable source modules and are not the files the live page loads.

## Episodes

The page loads `./data/episodes.json` from the repository root. `.github/workflows/update-episodes.yml` runs every 6 hours and on manual dispatch. It reads YouTube’s public channel RSS feed with `scripts/update-episodes.mjs` (no npm install) and commits `data/episodes.json` on `main` when the list changes. A Vite rebuild is not required for a new episode to show up.

```bash
node scripts/update-episodes.mjs --self-test
node scripts/update-episodes.mjs --dry-run
```

## Social counts

The “By the numbers” strip keeps the latest verified counts in `index.html` so the page never flashes blank, then loads `./data/socials.json`. Combined audience is the sum of Facebook, Instagram, TikTok, and YouTube subscribers.

`.github/workflows/update-socials.yml` runs daily and on manual dispatch. `scripts/update-socials.mjs` refreshes YouTube subscribers and views (YouTube Data API v3 when the optional `YOUTUBE_API_KEY` secret is set, otherwise the public channel pages), the episode count from `data/episodes.json` and YouTube RSS, and Facebook/TikTok when those pages are publicly readable. Instagram stays a manual edit in `data/socials.json` because it requires login. If a platform blocks the runner or returns nothing usable, the last known count is kept and the workflow still succeeds. The workflow commits only when at least one stored number actually changed.

```bash
node scripts/update-socials.mjs --self-test
node scripts/update-socials.mjs --dry-run
```

## Files Pages needs

- `CNAME` — `nobutseriouslythough.com`
- `.nojekyll` — skip Jekyll so `assets/` and files that start with `_` are served
- `images/` — cover art and merch photos
- `data/episodes.json` — the six episodes the page renders
- `data/socials.json` — platform follower counts the stats strip loads
