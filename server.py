#!/usr/bin/env python3
"""Other half: a long-distance photobooth.

`application` is a WSGI app, which Vercel and other Python hosts import. Running
this file directly starts the same app locally with only the standard library.
"""
import json
import os
import re
import secrets
import time
import traceback
from http import HTTPStatus
from socketserver import ThreadingMixIn
from wsgiref.simple_server import WSGIServer, make_server

from storage import BlobStore, DiskStore

ROOT = os.path.dirname(os.path.abspath(__file__))
STATIC = os.path.join(ROOT, "static")
DATA = os.environ.get("DATA_DIR", os.path.join(ROOT, "data"))

# Vercel refuses requests and responses over 4.5 MB.
MAX_BODY = 4_400_000
MAX_STORE = int(os.environ.get("MAX_STORE_MB", "300")) * 1024 * 1024
KEEP_SECONDS = 30 * 24 * 3600
POSES = 4

# Only these files are ever served from disk.
PAGES = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/index.html": ("index.html", "text/html; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/style.css": ("style.css", "text/css; charset=utf-8"),
}

ID_RE = re.compile(r"[A-Za-z0-9_-]{16}")
PHOTO_RE = re.compile(r"data:image/jpeg;base64,[A-Za-z0-9+/]+={0,2}")
SONG_RE = re.compile(r"data:audio/[A-Za-z0-9.+-]+;base64,[A-Za-z0-9+/]+={0,2}")


class Refused(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status
        self.message = message


_store = None


def get_store():
    global _store
    if _store is None:
        if os.environ.get("BLOB_READ_WRITE_TOKEN") or os.environ.get("BLOB_STORE_ID"):
            _store = BlobStore()
        elif os.environ.get("VERCEL"):
            raise Refused(503, "Storage is not set up yet: connect a Blob store in Vercel and redeploy.")
        else:
            _store = DiskStore(DATA)
    return _store


def load(strip_id):
    gone = Refused(404, "This link has expired or never existed.")
    if not ID_RE.fullmatch(strip_id):
        raise gone
    raw = get_store().read(f"strips/{strip_id}.json")
    if raw is None:
        raise gone
    strip = json.loads(raw)
    if time.time() - strip["created"] > KEEP_SECONDS:
        raise gone
    return strip


def read_strip(strip_id):
    strip = load(strip_id)
    friend = get_store().read(f"friends/{strip_id}.json")
    strip["friend"] = json.loads(friend) if friend else None
    return strip


def valid_photos(photos):
    return (
        isinstance(photos, list)
        and len(photos) == POSES
        and all(isinstance(p, str) and PHOTO_RE.fullmatch(p) for p in photos)
    )


def read_json(environ):
    # Requiring a JSON content type stops other websites posting here from a form.
    if environ.get("CONTENT_TYPE", "").split(";")[0] != "application/json":
        raise Refused(415, "Expected JSON.")
    try:
        length = int(environ.get("CONTENT_LENGTH", ""))
    except ValueError:
        length = -1
    if not 0 < length <= MAX_BODY:
        raise Refused(413, "That upload is too big. Try a shorter song.")
    try:
        body = json.loads(environ["wsgi.input"].read(length))
    except ValueError:
        body = None
    if not isinstance(body, dict):
        raise Refused(400, "Bad request.")
    return body


def create(body):
    photos = body.get("photos")
    captions = body.get("captions")
    song = body.get("song")
    if not valid_photos(photos):
        raise Refused(400, "Need exactly four photos.")
    if not (isinstance(captions, list) and len(captions) == POSES
            and all(isinstance(c, str) and len(c) <= 80 for c in captions)):
        raise Refused(400, "Captions must be four short lines.")
    if song is not None and not (isinstance(song, str) and SONG_RE.fullmatch(song)):
        raise Refused(400, "That file is not audio.")
    data = json.dumps({
        "created": time.time(),
        "photos": photos,
        "captions": captions,
        "song": song,
    }).encode()
    store = get_store()
    if store.sweep(KEEP_SECONDS) + len(data) > MAX_STORE:
        raise Refused(507, "The booth is full right now. Try again later.")
    strip_id = secrets.token_urlsafe(12)
    store.create(f"strips/{strip_id}.json", data)
    return {"id": strip_id}


def finish(strip_id, body):
    photos = body.get("photos")
    if not valid_photos(photos):
        raise Refused(400, "Need exactly four photos.")
    load(strip_id)
    # No room check: a strip that was started can always be finished.
    if not get_store().create(f"friends/{strip_id}.json", json.dumps(photos).encode()):
        raise Refused(409, "Someone already finished this strip.")
    return {"ok": True}


def route(method, path, environ):
    """Return (status, content type, bytes)."""
    def as_json(status, data):
        return status, "application/json", json.dumps(data).encode()

    if method in ("GET", "HEAD"):
        if path in PAGES:
            name, kind = PAGES[path]
            with open(os.path.join(STATIC, name), "rb") as f:
                return 200, kind, f.read()
        match = re.fullmatch(r"/api/strips/([^/]+)", path)
        if match:
            return as_json(200, read_strip(match[1]))
    elif method == "POST":
        if path == "/api/strips":
            return as_json(201, create(read_json(environ)))
        match = re.fullmatch(r"/api/strips/([^/]+)/friend", path)
        if match:
            return as_json(200, finish(match[1], read_json(environ)))
    raise Refused(404, "Not found.")


def share_request_headers(environ):
    """Lets Vercel's SDK find the per-request sign-in token."""
    try:
        from vercel.headers import headers_from_wsgi_environ, set_headers
    except ImportError:
        return
    set_headers(headers_from_wsgi_environ(environ))


def application(environ, start_response):
    method = environ["REQUEST_METHOD"]
    try:
        share_request_headers(environ)
        status, kind, body = route(method, environ.get("PATH_INFO") or "/", environ)
    except Refused as no:
        status, kind = no.status, "application/json"
        body = json.dumps({"error": no.message}).encode()
    except Exception:
        traceback.print_exc()  # shows up in the host's logs
        status, kind = 500, "application/json"
        body = json.dumps({"error": "Something went wrong on the server."}).encode()
    start_response(f"{status} {HTTPStatus(status).phrase}", [
        ("Content-Type", kind),
        ("Content-Length", str(len(body))),
        ("Cache-Control", "private, no-store"),
        ("X-Content-Type-Options", "nosniff"),
        ("Referrer-Policy", "no-referrer"),
    ])
    return [b""] if method == "HEAD" else [body]


class ThreadingServer(ThreadingMixIn, WSGIServer):
    daemon_threads = True


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5173"))
    host = os.environ.get("HOST", "127.0.0.1")
    print(f"other half is running at http://localhost:{port}", flush=True)
    make_server(host, port, application, server_class=ThreadingServer).serve_forever()
