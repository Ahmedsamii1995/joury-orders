# Joury Flower — دفتر الطلبات

Static app for Ahmed's flower shop: record orders, follow sales, cost, net profit and the split with the nursery.
Arabic, RTL, mobile first, installable (PWA), works offline.

Live: https://ahmedsamii1995.github.io/joury-orders/ (GitHub Pages, branch `main`, root folder)

## Files
- `index.html`, `app.js`, `app.css`, `sw.js` — the app (no build step, no dependencies).
- `manifest.webmanifest`, `icon-*.png`, `apple-touch-icon.png`, `logo.jpg` — install assets.
- `backend/Code.gs` — the Google Apps Script web app that reads and writes the Google Sheet. It is **not** served by Pages; it lives in the Apps Script project and is deployed as a web app. The deployed URL is the `API` constant at the top of `app.js`.

## Data
Orders live in Ahmed's own Google Sheet (tab `Orders`), through the Apps Script endpoint. The app holds no data of its own; the browser keeps a local copy only for offline use.

## Build stamp
`BUILD` at the top of `app.js` is printed at the bottom of the الحساب tab. Bump it on every deploy.

## Deploy
1. Commit the changed files to `main`; GitHub Pages publishes within a minute or two.
2. If `backend/Code.gs` changed: paste it into the Apps Script editor, save, then Deploy → Manage deployments → Edit → New version. The web app URL stays the same.
3. The service worker is network-first for HTML/JS/CSS, so a phone picks up the new build on the next open.

## Access
A passcode set by the owner on first open (hashed in Script Properties). Failed attempts are throttled server side.
