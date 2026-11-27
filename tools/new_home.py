#!/usr/bin/env python3
"""Start a fresh guide for a different home: blank content + no photos.

    python3 tools/new_home.py "Lake House"

Keeps the app, the How-to / Things-to-do placeholders' structure, and the generic search words.
Asks before deleting anything.
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import validate as V  # noqa: E402

BLANK = {
    "schemaVersion": 1,
    "house": {"name": "House Guide", "zh": "", "blueprint": None, "frontDoor": None,
              "contact": {"label": "Text the host", "phone": ""}, "wifi": {"ssid": "", "password": ""}},
    "areas": [], "spots": [], "items": [],
    "guides": [
        {"id": "take-out-the-trash", "title": "Take out the trash", "zh": "", "keywords": ["garbage", "rubbish", "bin", "recycling"],
         "intro": "", "introZh": "", "needs": [], "steps": [{"text": "", "textZh": "", "photo": None, "highlight": None}]},
    ],
    "todo": [
        {"id": "chill", "title": "You want to CHILL", "zh": "", "keywords": ["relax", "park"], "body": "Coming soon - ask the host.", "bodyZh": "", "places": []},
        {"id": "coffee", "title": "You want COFFEE", "zh": "", "keywords": ["cafe", "coffee shop"], "body": "Coming soon - ask the host.", "bodyZh": "", "places": []},
        {"id": "shop", "title": "You want to SHOP", "zh": "", "keywords": ["shopping", "supermarket"], "body": "Coming soon - ask the host.", "bodyZh": "", "places": []},
    ],
    "synonyms": [["trash", "garbage", "rubbish", "waste", "垃圾"], ["tv", "television", "電視", "电视"], ["wifi", "wi fi", "internet", "網路", "网络"]],
}


def main():
    name = sys.argv[1] if len(sys.argv) > 1 else input("Name of the new home: ").strip() or "House Guide"
    photos = sorted(os.listdir(V.IMAGES)) if os.path.isdir(V.IMAGES) else []
    print(f"This replaces site/content/content.json with a blank guide for “{name}” and deletes {len(photos)} photo file(s).")
    if input("Type yes to continue: ").strip().lower() != "yes":
        print("Cancelled.")
        return 1
    BLANK["house"]["name"] = name
    with open(V.CONTENT, "w", encoding="utf-8") as f:
        json.dump(BLANK, f, ensure_ascii=False, indent=2)
        f.write("\n")
    for p in photos:
        full = os.path.join(V.IMAGES, p)
        if os.path.isfile(full):
            os.remove(full)
    print("Done. Double-click “Open Editor.command” to start filling it in.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
