---
name: fill-translations
description: Fill in missing Traditional Chinese names and extra search words (English + Chinese) for the House Guide content. Use when the owner says "fill translations", "add Chinese", or after they add new rooms, spots, things, how-tos or things-to-do in the editor.
---

# Fill translations for the House Guide

Content lives in `site/content/content.json` (schema in `site/shared/model.js` → `normalizeContent`).

## What to do

1. Read `site/content/content.json`.
2. For every entry in `areas`, `spots`, `items`, `guides`, `todo` (and `house`):
   - If `zh` is empty: add a natural **Traditional Chinese (繁體, Taiwan usage)** name, what a guest would actually call the object, not a literal word-for-word translation. Keep brand names in English.
   - Add to `keywords` (do not remove existing ones), skipping duplicates:
     - 2–5 English words or phrases guests might type: synonyms, US/UK variants, common misspellings, the plain-word version ("whisk" for "Egg Beater").
     - 1–3 Traditional Chinese alternatives.
     - The **Simplified** form of the Chinese name and alternatives, when it differs from the Traditional one (mainland guests often type Simplified).
   - Spots: if `where` is filled but `whereZh` is empty, translate it. Items: same for `note` → `noteZh`. Guides: `intro` → `introZh`, and each step's `text` → `textZh` when `text` is filled. Things to do: `body` → `bodyZh`.
3. **Never overwrite** a non-empty `zh`, `whereZh`, `noteZh`, `introZh`, `textZh` or `bodyZh`: the owner may have edited it. Only fill blanks, unless the owner explicitly asks to redo them.
4. Do not change ids, names, highlights, photos or the order of anything.
5. Write the file back as UTF-8 JSON with 2-space indent and real Chinese characters (`ensure_ascii=False`), a trailing newline, same key order.
6. Run `python3 tools/validate.py` and fix any errors you introduced.
7. Tell the owner how many entries you filled and list a few examples, then remind them: **reload the editor page** (if it's open) before making more edits, so it doesn't save over these changes.

## Example

`{"name": "Colander", "zh": "", "keywords": []}` →
`{"name": "Colander", "zh": "濾盆", "keywords": ["drainer", "pasta drainer", "瀝水籃", "洗菜籃", "滤盆", "沥水篮"]}`
