# House Guide (tatami)

A static, mobile-first site that helps house guests find things (where is the colander?), plus a local-only editor for the owner. English first with Traditional Chinese subtitles. Hosted on GitHub Pages.

## Layout
- `site/`: **the only folder that is deployed.**
  - `index.html`, `app/` (guest app: `app.js` router and views, `search.js` pure search logic, `searchbox.js` combobox UI, `style.css`)
  - `shared/` (used by the site and the editor: `model.js` normalizes content and holds the schema, `highlight.js` draws highlights, `dom.js`)
  - `content/content.json` + `content/images/`: everything specific to one home
- `editor/`: local editor UI (served by `tools/editor_server.py`, never deployed). `editor/tests/` holds the in-browser self-tests.
- `tools/`: `editor_server.py` (stdlib HTTP server on 127.0.0.1; save, upload, HEIC conversion via `sips`, publish via git), `validate.py` (content checks, used by the editor and CI), `new_home.py`
- `.github/workflows/deploy.yml`: validate, then search tests, then deploy `site/` to Pages

## Data model (content.json, flat)
- `areas[]` (rooms, rect highlight on the floor plan), `spots[]` (`areaId`, `photos[]`, `planHighlight`), `items[]` (`places[]`: `{spotId, photoId, highlight, needsCheck?}`), `guides[]` (steps with an optional photo and highlight), `todo[]`, `synonyms[][]`.
- Highlights are `{shape:'rect',x,y,w,h}` or `{shape:'dot',x,y}` in **percent (0–100) of the image**.
- IDs are generated once from the name and never change on rename or move (they appear in URLs and QR links).
- Chinese is **Traditional** (`zh`, `whereZh`, `noteZh`, …). Simplified variants go in `keywords` only. Use `/fill-translations` to fill blanks.

## Rules
- No build step, no npm, no CDN scripts (Google Fonts CSS only). Plain ES modules; Python 3.9 stdlib only.
- Render user text with `textContent` / the `h()` helper, never `innerHTML`.
- Guests must never be able to edit: nothing under `site/` writes data.
- Keep guest UI legible for elderly users: body text ≥ 18px, tap targets ≥ 48px, high contrast, sentence case.
- The site is public, so never add addresses, door or lock codes, or where valuables are.

## Commands
- Run the editor: `python3 tools/editor_server.py` (or double-click `Open Editor.command`). Guest preview at `/site/`.
- Check content: `python3 tools/validate.py`
- Search tests: `node tests/search.test.mjs`, or without Node: `/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc -m tests/search.test.mjs`
- Browser self-tests (headless Chrome): `tests/run_browser_tests.sh`
