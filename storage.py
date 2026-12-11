"""Where strips live: Vercel Blob when a store is connected, otherwise local files.

Both stores only ever create files, never change them, so there is no stale copy
to read back.
"""
import os
import threading
import time


class DiskStore:
    def __init__(self, root):
        self.root = root
        self.lock = threading.Lock()

    def read(self, key):
        try:
            with open(os.path.join(self.root, key), "rb") as f:
                return f.read()
        except FileNotFoundError:
            return None

    def create(self, key, data):
        """Write a new file. Returns False if it already exists."""
        path = os.path.join(self.root, key)
        with self.lock:
            if os.path.exists(path):
                return False
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path + ".tmp", "wb") as f:
                f.write(data)
            os.replace(path + ".tmp", path)
        return True

    def sweep(self, max_age):
        """Delete old files and return how many bytes the rest take up."""
        used = 0
        for folder, _, names in os.walk(self.root):
            for name in names:
                path = os.path.join(folder, name)
                if time.time() - os.path.getmtime(path) > max_age:
                    os.remove(path)
                else:
                    used += os.path.getsize(path)
        return used


class BlobStore:
    """A private Vercel Blob store."""

    def __init__(self):
        # Imported here so running locally needs nothing installed.
        from vercel.blob import BlobError, BlobNotFoundError
        from vercel.blob import sync as blob

        self.blob = blob
        self.error = BlobError
        self.not_found = BlobNotFoundError

    def exists(self, key):
        # head_blob asks the API itself, so a cached "missing" cannot hide a new file.
        try:
            self.blob.head_blob(key)
        except self.not_found:
            return False
        return True

    def read(self, key):
        if not self.exists(key):
            return None
        return self.blob.get_blob(key, access="private").body

    def create(self, key, data):
        try:
            self.blob.put_blob(key, data, access="private", content_type="application/json")
        except self.error:
            if self.exists(key):
                return False
            raise
        return True

    def sweep(self, max_age):
        used = 0
        old = []
        for item in self.blob.query_blobs():
            if time.time() - item.uploaded_at.timestamp() > max_age:
                old.append(item.pathname)
            else:
                used += item.size
        if old:
            self.blob.delete_blob(old)
        return used
