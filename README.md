# other half

A long-distance photobooth. You take the left half of four photos, send a link, and your person takes the right half. Either of you can save the finished strip.

## Run it on your computer

```bash
python3 server.py
```

Then open http://localhost:5173. No packages to install. Strips are saved in `data/`.

## Put it online

[DEPLOY.md](DEPLOY.md) walks through Vercel, where strips are saved in a private Blob store.

## Settings

All optional, read from environment variables.

| Variable | Default | Meaning |
| --- | --- | --- |
| `MAX_STORE_MB` | `300` | new strips are refused above this |
| `DATA_DIR` | `./data` | where strips are kept, when not using Blob |
| `PORT` | `5173` | local server only |
| `HOST` | `127.0.0.1` | local server only |

## Files

- `server.py` – the web app
- `storage.py` – saving to Vercel Blob or local files
- `static/app.js` – camera, countdown, sharing and saving
- `static/style.css`, `static/index.html` – the look
