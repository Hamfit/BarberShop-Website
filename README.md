# Fade Society

The shop floor for a working barbershop — not a marketing page and not another
booking form. It runs the shop floor: the walk-in queue across every chair, a
cut blueprint per client, the day's books, a customer-facing display, and a
QR check-in at the door.

## What it does

**1. Run the queue, per station.** Add a name, pick a service, and the app works
out each person's wait from real service durations and how long the current
client has been in the chair. With more than one chair, each has its own line
and its own estimate — "Any chair" drops the walk-in into whichever chair frees
up first. Call the next client, reorder within a chair, mark a no-show, complete
the cut.

**2. Keep a cut blueprint per client.** Guard numbers for top, sides and nape,
fade height, beard, lineup and part are recorded once and drawn as a spec
diagram, shaded by how short the guard is. It shows on the in-chair card, so the
barber reads the spec instead of asking "same as last time?"

**3. Close the day in seconds.** Completed cuts land in the ledger with price,
tip, payment method and chair, plus average ticket, average wait and chair
utilisation. With two chairs, takings split by chair, which is how two barbers
settle up. One tap copies a summary for WhatsApp.

**4. Customer display.** `#/display` on the tablet by the mirror shows who is in
each chair and who is up next, at door-readable size, updating live.

**5. QR check-in and booking.**
- `#/checkin` — a self-service kiosk for a tablet at the door. A walk-in types a
  name, taps a service, and lands in that chair's queue. The ticket shows their
  position and wait.
- `#/book` — the page a client scans on their own phone: the service menu, then
  a WhatsApp request to the shop's number.
- Both QR codes are generated in **Shop → Share & QR**, offline, from a vendored
  MIT encoder. No QR service, no network.

**6. A salon directory for customers.** `#/salons` lists every published salon
with its cover photo, area and street address, plus its first three services
and prices. `#/salon/<id>` is the salon's public page: the full menu with a
photo and price for every service, where the shop is, and how to reach it.

A vendor creates its listing in **Shop → Public salon profile**: a description,
area, street address, cover photo and the services already on its menu. It
stays a draft until the owner ticks **List this salon in the public directory**,
and can be previewed before then. The directory starts with three sample
listings so the customer view is understandable immediately; they are labelled
**Sample** and are part of the first-run data.

Service photography lives in `assets/services/` and appears on every service
card. A new service can pick a photo, or leave it on **Match to the service
name** and the closest illustration is chosen from its name.

### Why booking hands off to WhatsApp

This app stores everything on the device it runs on. A stranger's phone cannot
write into the shop's queue without a server, so the honest split is: the
tablet at the door checks people in directly, and remote clients send a request
the shop confirms. Adding real cross-device sync means adding a backend — see
"Limits".

## Running it

No build step, no install, no accounts.

```bash
npx serve .        # or: python3 -m http.server 8000
```

Then open the printed URL. Opening `index.html` straight off disk works for
everything except the service worker and QR codes (both need http/https).

To install on a phone or shop tablet, open it in the browser and use "Add to
Home Screen". Once loaded it runs with the wifi off.

The original 2024 marketing page is preserved untouched in `legacy/`.

## Deploying on Vercel

This is a static site: nothing is compiled, so the deployment only has to serve
the repo root.

- `vercel.json` pins the framework to "Other", serves `.` as the output
directory and sets cache headers (the service worker and app scripts must
revalidate; icons and the QR encoder can be cached).
- `package.json` exists for one reason: `engines.node` of `26.x`. Vercel
disabled Node.js 20 on 1 October 2026, and an `engines` field overrides a stale
Node version in Project Settings on the next deployment. No app code runs on
Node.

There is no build command in `package.json`, so Vercel skips the build step.

## Look and feel

Photography-led rather than a form on a grey page: a full-bleed shop hero, a
portrait per barber, a photo per service, and the tools of the trade on the
booking page. Fraunces and Inter are self-hosted in `assets/fonts/` (SIL Open
Font License), so there is still no network request at runtime.

The console is built for one thumb while the other hand is busy:

- Each busy chair carries a live ring that fills as the cut runs and turns red
  when it runs over.
- Queue rows drag between positions and between chairs; the arrow buttons remain
  as the keyboard and touch fallback.
- Ledger figures count up on arrival, and the payment and per-chair splits are
  drawn as bars instead of a wall of numbers.
- Completing a cut, or a check-in at the kiosk, fires a short confetti burst. All
  motion respects `prefers-reduced-motion`.
- Booking times are chips that set a hidden field, so the WhatsApp message still
  carries the exact slot.

Images were generated for this project. They live in `assets/` and are part of
the service-worker shell, so the shop still looks right with the wifi off.

## From one shop to a platform

This build is deliberately single-shop: everything lives in one browser. Many
salons with accounts, staff devices and public pages need a backend, and
`supabase/` holds that schema (salons, membership, row-level security,
realtime). See `supabase/README.md` for the two-minute setup and what gets
wired to it.

## Data

All data lives in this browser's `localStorage` on this device — nothing is sent
anywhere. Clearing browser data deletes the shop's records, so:

- **Shop → Export backup** writes a JSON file. Import it on a new phone.
- **Shop → Load demo day** fills two chairs, clients and a morning of cuts so the
  tool can be understood in ten seconds. It replaces current data.

## Layout

| File | Role |
| --- | --- |
| `logic.js` | Pure domain maths: per-chair waits, ledger, cadence, blueprint SVG |
| `store.js` | The only module that touches persistence; repairs bad data on load |
| `app.js` | Shell: hash routing, views, event delegation |
| `styles.css` | Design system: charcoal, brass, photography, motion |
| `assets/` | Generated photography (shop, barbers, `services/`) and self-hosted fonts |
| `vendor/qrcode.js` | MIT QR encoder (Kazuhiko Arase), unmodified |
| `sw.js`, `manifest.webmanifest`, `icon.svg` | Offline shell and install |
| `legacy/` | The original 2024 page and its styles |

`logic.js` takes `(state, now)` and returns values with no DOM or storage
access, so the arithmetic money depends on can be tested on its own.

## Limits

Single device, no sync, no SMS reminders, no card processing — deliberately.
Those need a server and accounts. Two chairs on one tablet are supported; two
barbers on two phones are not, because they would each hold a separate queue.

The directory is local for the same reason. A vendor publishes its profile on
this device, and a customer opening the app here sees the listings stored on
this device — not listings from other shops' phones. Real multi-vendor
discovery needs the shared backend in `supabase/`; the profile fields
(name, description, area, address, cover, menu and prices) are the shape to
store there.
