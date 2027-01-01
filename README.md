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

## Sales reports (build 13, Jan 1 2027)
The `المبيعات` tab (view-reports) shows sales by month, by year and over a custom range, computed in the browser from the orders the app already loads (no backend change):
- month / year / range toggle; in month and year modes arrows step between periods, clamped to the first period with an order and to today;
- revenue, cost, delivery, packaging, net, his share and the nursery's share for the period;
- comparison with the period before (amount and percent, up or down);
- a 12-bar month strip for the selected year (tap a bar to open that month), and in year mode a month-by-month list for that year (tap a month to open it);
- range mode: pick من and إلى as month + year (swapped if he picks them backwards), with quick chips for the last 3 / 6 / 12 months and the current year. It shows the same cards and table for the span and compares against the same number of months immediately before it. The month list below covers only the months of the span that have orders, and says how many are empty;
- an all-time line at the bottom (first order to last, total orders, revenue, his share).

Cancelled orders are left out, same as the totals elsewhere in the app. Share and nursery rows are rounded so the two add up to the rounded net.

## Build stamp
`BUILD` at the top of `app.js` is printed at the bottom of the الحساب tab. Bump it on every deploy.

## Deploy
1. Commit the changed files to `main`; GitHub Pages publishes within a minute or two.
2. If `backend/Code.gs` changed: paste it into the Apps Script editor, save, then Deploy → Manage deployments → Edit → New version. The web app URL stays the same.
3. The service worker is network-first for HTML/JS/CSS, so a phone picks up the new build on the next open.

## One order, one row (build 14, Jan 1 2027)
A queued order could be POSTed more than once: `flushQueue` had no in-flight guard, and opening the app / coming back online / a background sync all call it, so two requests could carry the same queued order. The Apps Script `add` then appended a second row with the same id.
- Client: `S.flushing` makes the queue single-flight — one write in flight, the next item goes after it answers.
- Backend: `appendOrder_` checks the id first; if the row is already there it returns it with `duplicate: true` instead of appending. A retried or double-sent order can never become a second row, including from an older cached copy of the app.

## Access
A passcode set by the owner on first open (hashed in Script Properties). Failed attempts are throttled server side.
