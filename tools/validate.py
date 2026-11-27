#!/usr/bin/env python3
"""Checks site/content/content.json for problems.

Used three ways:
  * by the local editor server on every save,
  * by GitHub Actions before each deploy (errors stop the deploy, so a broken file never goes live),
  * by hand:  python3 tools/validate.py

Errors = the site would break or show something wrong. Warnings = worth fixing, but safe to publish.
Python 3.9+, standard library only.
"""
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(ROOT, "site")
CONTENT = os.path.join(SITE, "content", "content.json")
IMAGES = os.path.join(SITE, "content", "images")
ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]*$")
MAX_IMAGE_BYTES = 900 * 1024


def _exists_exact_case(rel_path):
    """True only if the file exists with exactly this upper/lower case (GitHub Pages is case-sensitive)."""
    parts = rel_path.split("/")
    cur = SITE
    for part in parts:
        try:
            if part not in os.listdir(cur):
                return False
        except OSError:
            return False
        cur = os.path.join(cur, part)
    return os.path.isfile(cur)


def validate(content):
    errors, warnings = [], []
    err, warn = errors.append, warnings.append

    if not isinstance(content, dict):
        return ["content.json must be a JSON object"], []

    seen = {}
    used_images = set()

    def check_id(kind, obj, label):
        i = obj.get("id")
        if not isinstance(i, str) or not ID_RE.match(i):
            err(f"{kind} “{label}” has an invalid id {i!r} (use lowercase letters, numbers and dashes)")
            return
        if i in seen:
            err(f"Duplicate id “{i}” used by {seen[i]} and {kind} “{label}”")
        seen[i] = f"{kind} “{label}”"

    def check_photo(photo, where):
        if photo is None:
            return
        if not isinstance(photo, dict) or not isinstance(photo.get("src"), str):
            err(f"{where}: photo is malformed")
            return
        src = photo["src"]
        used_images.add(src)
        if src.startswith("/") or ".." in src:
            err(f"{where}: photo path must be relative, like content/images/name.jpg (got {src})")
        elif not _exists_exact_case(src):
            err(f"{where}: photo file not found: site/{src} (check spelling and upper/lower case)")
        else:
            size = os.path.getsize(os.path.join(SITE, src))
            if size > MAX_IMAGE_BYTES:
                warn(f"{where}: photo is large ({size // 1024} KB) – re-add it through the editor to shrink it")
        if src.lower().endswith((".heic", ".heif")):
            err(f"{where}: HEIC photos don't show in most browsers – re-add it through the editor")
        for k in ("w", "h"):
            if not isinstance(photo.get(k), (int, float)) or photo.get(k) <= 0:
                err(f"{where}: photo is missing its {k} (width/height)")

    def check_hl(hl, where):
        if hl is None:
            return
        if not isinstance(hl, dict):
            err(f"{where}: highlight is malformed")
            return
        shape = hl.get("shape")
        keys = ("x", "y", "w", "h") if shape == "rect" else ("x", "y") if shape == "dot" else None
        if keys is None:
            err(f"{where}: highlight shape must be 'rect' or 'dot' (got {shape!r})")
            return
        vals = {}
        for k in keys:
            v = hl.get(k)
            if not isinstance(v, (int, float)) or isinstance(v, bool):
                err(f"{where}: highlight {k} must be a number")
                return
            vals[k] = v
            if v < 0 or v > 100:
                err(f"{where}: highlight {k}={v} is outside 0–100")
        if shape == "rect":
            if vals["w"] <= 0 or vals["h"] <= 0:
                err(f"{where}: highlight box has zero size")
            if vals["x"] + vals["w"] > 100.5 or vals["y"] + vals["h"] > 100.5:
                warn(f"{where}: highlight box runs off the edge of the photo")

    house = content.get("house") or {}
    if not isinstance(house.get("name"), str) or not house.get("name").strip():
        warn("House name is empty")
    bp = house.get("blueprint")
    if bp:
        check_photo(bp, "Floor plan")
    else:
        warn("No floor plan yet – item pages will skip the 'Where in the house' map")

    areas = content.get("areas") or []
    spots = content.get("spots") or []
    items = content.get("items") or []
    guides = content.get("guides") or []
    todo = content.get("todo") or []
    for name, lst in (("areas", areas), ("spots", spots), ("items", items), ("guides", guides), ("todo", todo)):
        if not isinstance(lst, list):
            err(f"'{name}' must be a list")
            return errors, warnings

    area_ids = set()
    for a in areas:
        label = a.get("name") or a.get("id") or "?"
        check_id("Room", a, label)
        area_ids.add(a.get("id"))
        if not (a.get("name") or "").strip():
            err(f"Room {a.get('id')!r} has no name")
        check_hl(a.get("highlight"), f"Room “{label}” (floor plan)")
        if bp and not a.get("highlight"):
            warn(f"Room “{label}” isn't marked on the floor plan yet")
        if not a.get("zh"):
            warn(f"Room “{label}” has no Chinese name (ask Claude to fill translations)")

    spot_photos = {}
    for s in spots:
        label = s.get("name") or s.get("id") or "?"
        check_id("Spot", s, label)
        if not (s.get("name") or "").strip():
            err(f"Spot {s.get('id')!r} has no name")
        if s.get("areaId") not in area_ids:
            err(f"Spot “{label}” belongs to a room that doesn't exist ({s.get('areaId')!r})")
        photos = s.get("photos") or []
        pids = set()
        for p in photos:
            check_photo(p, f"Spot “{label}”")
            if isinstance(p, dict):
                if p.get("id") in pids:
                    err(f"Spot “{label}” has two photos with the id {p.get('id')!r}")
                pids.add(p.get("id"))
        spot_photos[s.get("id")] = pids
        if not photos:
            warn(f"Spot “{label}” has no photo yet")
        check_hl(s.get("planHighlight"), f"Spot “{label}” (floor plan)")
        if not s.get("zh"):
            warn(f"Spot “{label}” has no Chinese name (ask Claude to fill translations)")

    for it in items:
        label = it.get("name") or it.get("id") or "?"
        check_id("Item", it, label)
        if not (it.get("name") or "").strip():
            err(f"Item {it.get('id')!r} has no name")
        places = it.get("places") or []
        if not places:
            warn(f"Item “{label}” isn't placed anywhere yet")
        for p in places:
            sid = p.get("spotId")
            if sid not in spot_photos:
                err(f"Item “{label}” is placed in a spot that doesn't exist ({sid!r})")
                continue
            if p.get("highlight") and not spot_photos[sid]:
                warn(f"Item “{label}” has a highlight but its spot has no photo")
            if p.get("photoId") and spot_photos[sid] and p.get("photoId") not in spot_photos[sid]:
                warn(f"Item “{label}” points to a photo that was removed – it will use the spot's first photo")
            check_hl(p.get("highlight"), f"Item “{label}”")
            if p.get("needsCheck"):
                warn(f"Item “{label}”: photo was replaced – check the highlight still lines up")
            if spot_photos[sid] and not p.get("highlight"):
                warn(f"Item “{label}” has no highlight on the photo yet")
        if not it.get("zh"):
            warn(f"Item “{label}” has no Chinese name (ask Claude to fill translations)")

    item_ids = {i.get("id") for i in items}
    for g in guides:
        label = g.get("title") or g.get("id") or "?"
        check_id("How-to", g, label)
        for n in g.get("needs") or []:
            if n not in item_ids:
                warn(f"How-to “{label}” lists a 'you'll need' item that doesn't exist ({n!r})")
        for k, st in enumerate(g.get("steps") or [], 1):
            check_photo(st.get("photo"), f"How-to “{label}” step {k}")
            check_hl(st.get("highlight"), f"How-to “{label}” step {k}")
            if st.get("needsCheck"):
                warn(f"How-to “{label}” step {k}: photo was replaced – check the highlight")
        if not g.get("zh"):
            warn(f"How-to “{label}” has no Chinese title (ask Claude to fill translations)")

    for t in todo:
        label = t.get("title") or t.get("id") or "?"
        check_id("Things-to-do", t, label)
        for p in t.get("places") or []:
            url = p.get("url") or ""
            if url and not re.match(r"^https?://", url):
                warn(f"Things-to-do “{label}”: link for “{p.get('name')}” should start with https://")

    # Orphans: image files that nothing uses (safe to delete).
    if os.path.isdir(IMAGES):
        for dirpath, _, files in os.walk(IMAGES):
            for f in files:
                if f.startswith("."):
                    continue
                rel = os.path.relpath(os.path.join(dirpath, f), SITE).replace(os.sep, "/")
                if rel not in used_images:
                    warn(f"Unused photo file: site/{rel} (use 'Clean up unused photos' in the editor)")

    # Things that should never be published.
    blob = json.dumps(content, ensure_ascii=False).lower()
    for pat, what in ((r"\b(door|lock|lockbox|alarm|safe)\s*(code|pin)\b", "a door/lock/alarm code"),):
        if re.search(pat, blob):
            warn(f"Content mentions {what} – remember the site is public")

    return errors, warnings


def orphan_images(content):
    used = set()
    house = content.get("house") or {}
    if house.get("blueprint"):
        used.add(house["blueprint"].get("src"))
    for s in content.get("spots") or []:
        for p in s.get("photos") or []:
            used.add(p.get("src"))
    for g in content.get("guides") or []:
        for st in g.get("steps") or []:
            if st.get("photo"):
                used.add(st["photo"].get("src"))
    out = []
    if os.path.isdir(IMAGES):
        for dirpath, _, files in os.walk(IMAGES):
            for f in files:
                if f.startswith("."):
                    continue
                rel = os.path.relpath(os.path.join(dirpath, f), SITE).replace(os.sep, "/")
                if rel not in used:
                    out.append(rel)
    return sorted(out)


def main():
    gha = os.environ.get("GITHUB_ACTIONS") == "true"
    try:
        with open(CONTENT, encoding="utf-8") as f:
            content = json.load(f)
    except json.JSONDecodeError as e:
        msg = f"content.json is not valid JSON: {e.msg} at line {e.lineno}, column {e.colno}"
        print(f"::error file=site/content/content.json,line={e.lineno}::{msg}" if gha else f"ERROR  {msg}")
        return 1
    except OSError as e:
        print(f"ERROR  cannot read {CONTENT}: {e}")
        return 1
    errors, warnings = validate(content)
    for w in warnings:
        print(f"::warning file=site/content/content.json::{w}" if gha else f"warning  {w}")
    for e in errors:
        print(f"::error file=site/content/content.json::{e}" if gha else f"ERROR    {e}")
    print(f"\n{len(errors)} error(s), {len(warnings)} warning(s)")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
