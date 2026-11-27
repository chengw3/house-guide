#!/usr/bin/env python3
"""Local editor for the House Guide. Runs only on this Mac (127.0.0.1), never on the public site.

    python3 tools/editor_server.py          (or double-click "Open Editor.command")

Then use the editor in the browser window that opens. Ctrl+C in Terminal stops it.
Standard library only (Python 3.9+). Uses macOS `sips` to convert iPhone HEIC photos.
"""
import hashlib
import http.server
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.parse
import webbrowser

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import validate as V  # noqa: E402

ROOT = V.ROOT
SITE = V.SITE
CONTENT = V.CONTENT
IMAGES = V.IMAGES
BACKUPS = os.path.join(ROOT, "tools", ".backups")
MAX_UPLOAD = 60 * 1024 * 1024
ALLOWED_PREFIXES = ("/editor/", "/site/")


def file_version():
    try:
        with open(CONTENT, "rb") as f:
            return hashlib.sha256(f.read()).hexdigest()[:16]
    except OSError:
        return ""


def write_content(data):
    """Validate, back up the old file, then write atomically (never leaves a half-written file)."""
    text = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    os.makedirs(BACKUPS, exist_ok=True)
    if os.path.exists(CONTENT):
        old = sorted(f for f in os.listdir(BACKUPS) if f.startswith("content-"))
        newest = os.path.getmtime(os.path.join(BACKUPS, old[-1])) if old else 0
        if time.time() - newest > 600:  # autosave runs often; keep one backup per 10 minutes
            stamp = time.strftime("%Y%m%d-%H%M%S")
            shutil.copy2(CONTENT, os.path.join(BACKUPS, f"content-{stamp}.json"))
            old = sorted(f for f in os.listdir(BACKUPS) if f.startswith("content-"))
        for f in old[:-60]:
            os.remove(os.path.join(BACKUPS, f))
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(CONTENT), suffix=".tmp")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(tmp, CONTENT)


def run(cmd, timeout=120):
    try:
        p = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, timeout=timeout)
        return p.returncode, (p.stdout + p.stderr).strip()
    except FileNotFoundError:
        return 127, f"{cmd[0]} is not installed"
    except subprocess.TimeoutExpired:
        return 124, f"{' '.join(cmd)} timed out"


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def log_message(self, fmt, *args):  # keep Terminal quiet except for errors
        if args and str(args[1] if len(args) > 1 else "").startswith(("4", "5")):
            super().log_message(fmt, *args)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    # --- safety: only answer to localhost, and only same-origin editor requests may change files ---
    def _host_ok(self):
        host = (self.headers.get("Host") or "").split(":")[0]
        return host in ("127.0.0.1", "localhost")

    def _json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n > MAX_UPLOAD:
            raise ValueError("File too large")
        return self.rfile.read(n)

    def do_GET(self):
        if not self._host_ok():
            return self.send_error(403)
        path = urllib.parse.urlparse(self.path).path
        if path in ("/", "/editor"):
            self.send_response(302)
            self.send_header("Location", "/editor/")
            return self.end_headers()
        if path == "/api/content":
            try:
                with open(CONTENT, encoding="utf-8") as f:
                    text = f.read()
                json.loads(text)
            except json.JSONDecodeError as e:
                return self._json(500, {"error": f"content.json is not valid JSON (line {e.lineno}, column {e.colno}: {e.msg}). "
                                                 f"Restore a backup from tools/.backups or ask Claude to fix it."})
            except OSError:
                return self._json(200, {"content": None})
            return self._json(200, {"content": json.loads(text), "version": file_version()})
        if path == "/api/check":
            with open(CONTENT, encoding="utf-8") as f:
                errors, warnings = V.validate(json.load(f))
            return self._json(200, {"errors": errors, "warnings": warnings})
        if path == "/api/orphans":
            with open(CONTENT, encoding="utf-8") as f:
                return self._json(200, {"files": V.orphan_images(json.load(f))})
        if path == "/api/status":
            code, _ = run(["git", "rev-parse", "--is-inside-work-tree"], 15)
            info = {"git": code == 0}
            if code == 0:
                _, remote = run(["git", "remote", "get-url", "origin"], 15)
                _, changes = run(["git", "status", "--porcelain", "--", "site"], 15)
                info.update(remote=remote if "fatal" not in remote else "", changes=len([l for l in changes.splitlines() if l.strip()]))
            return self._json(200, info)
        if not path.startswith(ALLOWED_PREFIXES):
            return self.send_error(404)
        return super().do_GET()

    def do_POST(self):
        if not self._host_ok() or self.headers.get("X-House-Editor") != "1":
            return self.send_error(403)
        url = urllib.parse.urlparse(self.path)
        qs = urllib.parse.parse_qs(url.query)
        try:
            if url.path == "/api/content":
                data = json.loads(self._body().decode("utf-8"))
                base = self.headers.get("X-Base-Version")
                if base and base != file_version():
                    return self._json(409, {"error": "content.json was changed outside the editor (for example by Claude). "
                                                     "Reload this page to get the latest version - your last few seconds of edits may need redoing."})
                errors, warnings = V.validate(data)
                write_content(data)
                return self._json(200, {"ok": True, "errors": errors, "warnings": warnings, "version": file_version()})

            if url.path == "/api/image":
                raw = self._body()
                name = re.sub(r"[^a-z0-9-]+", "-", (qs.get("name", ["photo"])[0]).lower()).strip("-")[:60] or "photo"
                ext = qs.get("ext", ["jpg"])[0]
                if ext not in ("jpg", "png"):
                    return self._json(400, {"error": "Only jpg/png can be saved"})
                digest = hashlib.sha256(raw).hexdigest()[:8]
                rel = f"content/images/{name}-{digest}.{ext}"
                os.makedirs(IMAGES, exist_ok=True)
                with open(os.path.join(SITE, rel), "wb") as f:
                    f.write(raw)
                return self._json(200, {"src": rel, "bytes": len(raw)})

            if url.path == "/api/convert":
                raw = self._body()
                with tempfile.TemporaryDirectory() as td:
                    src, out = os.path.join(td, "in"), os.path.join(td, "out.jpg")
                    with open(src, "wb") as f:
                        f.write(raw)
                    code, msg = run(["sips", "-s", "format", "jpeg", "-s", "formatOptions", "92", src, "--out", out], 120)
                    if code != 0 or not os.path.exists(out):
                        return self._json(400, {"error": "Could not read this photo. Try exporting it as JPEG from Photos. " + msg[-200:]})
                    with open(out, "rb") as f:
                        data = f.read()
                self.send_response(200)
                self.send_header("Content-Type", "image/jpeg")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return

            if url.path == "/api/orphans/delete":
                wanted = set(json.loads(self._body().decode("utf-8")).get("files") or [])
                with open(CONTENT, encoding="utf-8") as f:
                    allowed = set(V.orphan_images(json.load(f)))
                deleted = []
                for rel in sorted(wanted & allowed):
                    os.remove(os.path.join(SITE, rel))
                    deleted.append(rel)
                return self._json(200, {"deleted": deleted})

            if url.path == "/api/publish":
                msg = (json.loads(self._body().decode("utf-8")).get("message") or "Update house guide").strip()[:200]
                with open(CONTENT, encoding="utf-8") as f:
                    errors, _ = V.validate(json.load(f))
                if errors:
                    return self._json(200, {"ok": False, "log": "Not published: fix the errors listed in Check first.\n" + "\n".join(errors)})
                log = []
                code, out = run(["git", "rev-parse", "--is-inside-work-tree"], 15)
                if code != 0:
                    return self._json(200, {"ok": False, "log": "This folder isn't connected to GitHub yet. See docs/SETUP.md (or ask Claude to set it up).\n" + out})
                for cmd in (["git", "add", "-A", "site"], ["git", "commit", "-m", msg]):
                    code, out = run(cmd)
                    log.append("$ " + " ".join(cmd) + "\n" + out)
                    if code != 0 and "nothing to commit" not in out and "nothing added" not in out:
                        return self._json(200, {"ok": False, "log": "\n\n".join(log)})
                code, out = run(["git", "push"], 180)
                log.append("$ git push\n" + out)
                ok = code == 0
                if ok:
                    log.append("Published. The live site updates in about 1–2 minutes.")
                return self._json(200, {"ok": ok, "log": "\n\n".join(log)})
        except (ValueError, json.JSONDecodeError) as e:
            return self._json(400, {"error": str(e)})
        return self.send_error(404)


def main():
    port = int(os.environ.get("PORT", "8642"))
    for p in range(port, port + 20):
        try:
            server = http.server.ThreadingHTTPServer(("127.0.0.1", p), Handler)
            break
        except OSError:
            continue
    else:
        print("No free port found.")
        return 1
    url = f"http://127.0.0.1:{server.server_address[1]}/editor/"
    print(f"\n  House Guide editor:  {url}\n  Guest site preview:  http://127.0.0.1:{server.server_address[1]}/site/\n"
          f"  Leave this window open while editing. Press Ctrl+C to stop.\n")
    if "--no-browser" not in sys.argv:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nEditor stopped.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
