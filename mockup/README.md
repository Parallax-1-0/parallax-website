# Landing page mockup

The approved mockup of the new Parallax Fund landing page, and the plan for building it. It is not the live site. **Delete this whole folder before the new site merges to `main`**, because GitHub Pages serves every file there.

- **See it:** open `index.html` in a browser.
- **Change it:** edit the parts, then run `python3 mockup/build.py`.
- **Plan:** [`BUILD_PLAN.md`](BUILD_PLAN.md)

## What is where

| Path | What it holds |
|---|---|
| `sections/` | One folder per section, in page order: `opening`, `how`, `build`, `candles`, `pods`, `end` |
| `cursor/` | The solid arrow cursor |
| `base.css` | Colors, type and shared layout |
| `px.js` | The shared drawing loop, and the glide that keeps drawings smooth while you scroll |
| `build.py` | Joins the parts into `index.html` |
| `stills/` | Pictures used in the plan |
| `tools/` | Checks, listed below |

## Checks

These need Node 22 or later and Google Chrome on a Mac. Run them from this folder.

- **Screenshots, errors and sideways scrolling:** `node tools/screenshots.mjs index.html NAME --at "#how@0.5"`. Pictures go to `shots/`. Add `--size 390x844` for a phone, or `--calm` for reduced motion.
- **Opening smoothness, from the first scroll to the violet screen:** `node tools/smooth-opening.mjs index.html`
- **"Map the connections" to "Write the thesis" smoothness:** `node tools/smooth-how.mjs index.html`
