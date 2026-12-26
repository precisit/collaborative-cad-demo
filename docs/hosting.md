# Hosting

`npm run build` writes `dist/`. Any server for static files can send it, over HTTPS.

```sh
JSFLOW_KEY=pk_… npm run build -- --base /examples/cad/ --formats brotli --privacy https://example.com/privacy/
```

| Option | |
|---|---|
| `--base /examples/cad/` | Makes the addresses absolute, for a server that also answers without the last slash. Without it the folder works at any address that ends with a slash |
| `--formats brotli` | Only the Brotli file of the program: 60 MB. The server must send it with `Content-Encoding: br`. `gzip` (92 MB) needs nothing of the server; the page unpacks it. Without the option you get both. Packing with Brotli takes about ten minutes the first time; the result is kept in `cad/packed` |
| `--privacy <address>` | Puts a link "Privacy notice" into the share window and the About window |
| `--share <address>` | Only for the page on jsflow.com: its one address, for search engines and for the card that a link to it shows. The card names jsflow, so leave this out on a server of your own |
| `--cad <folder>` | Another web build of SolidCraft |

## What the server has to send

| Files | Headers |
|---|---|
| `index.html` | `Cache-Control: no-cache` |
| Everything else | `Cache-Control: public, max-age=31536000, immutable`. Our own files are named after their contents. `LICENSES.txt` and the fonts are not: a day is right for those |
| `program/program-…-brotli.bin` | `Content-Encoding: br`, `Content-Type: application/octet-stream` |

**Policies.** Both pages carry their own Content-Security-Policy, so no header is needed. If your server sends one, it must allow at least as much, or the program does not start:

| | Page (`index.html`) | Frame (`program/*`) |
|---|---|---|
| Being framed | not needed | by its own address: `frame-ancestors 'self'`, no `X-Frame-Options: DENY` |
| Scripts | `'self'` | `'self' 'wasm-unsafe-eval'` |
| Workers | `'self'` | `'self' blob:` |
| Styles | `'self'` | `'self' 'unsafe-inline'` |
| Images and fonts | `'self' data:` | `'self' data: blob:` |
| Connections | `'self'`, `https://signal.jsflow.com`, `https://*.signal.jsflow.com` | `'self' blob: data:` |

Keep the exceptions of the second column to that one folder.

## A new version

Upload the new files first and `index.html` last, then clear the server's cache for `index.html`. Leave the old files for a day: a page that is still open may need them. To go back, publish the former commit the same way.

## Taking it down quickly

Replace `index.html` with a page that says so, and clear the cache for it. Nobody new can start then. Pages that are open go on working: they have what they need, and the browsers are connected to each other. To end those too, switch off the app's key at jsflow: nobody can join a room any more. The parts stay in the browsers of the people who made them. They can get them again when a page is back at the same address.
