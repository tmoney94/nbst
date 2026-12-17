# No, But Seriously Though

GitHub Pages site for `nobutseriouslythough.com`. Publish from the `main` branch, folder `/` (root).

`index.html` at the repository root is the built page GitHub Pages serves. Styles and scripts are the hashed files in `assets/`. `src/main.js` and `src/styles.css` are the editable source modules and are not the files the live page loads.

## Episodes

The page loads `./data/episodes.json` from the repository root. `.github/workflows/update-episodes.yml` runs every 6 hours and on manual dispatch. It reads YouTube’s public channel RSS feed with `scripts/update-episodes.mjs` (no npm install) and commits `data/episodes.json` on `main` when the list changes. A Vite rebuild is not required for a new episode to show up.

```bash
node scripts/update-episodes.mjs --self-test
node scripts/update-episodes.mjs --dry-run
```

## Files Pages needs

- `CNAME` — `nobutseriouslythough.com`
- `.nojekyll` — skip Jekyll so `assets/` and files that start with `_` are served
- `images/` — cover art and merch photos
- `data/episodes.json` — the six episodes the page renders
