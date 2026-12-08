# Fluid Diary

A small iPhone web app (PWA) for keeping a bladder diary: what she drinks, when she goes, how much, and how urgent it felt.

## Put it on the iPhone
1. Host this folder on any static site host (Vercel, Netlify, GitHub Pages) and open its link in **Safari**.
2. Tap **Share**, then **Add to Home Screen**. It opens full screen like an app and works with no internet.

## What it does
- **Drank:** time (defaults to now, can be changed), amount in cc (or oz) with quick buttons, and the type of drink.
- **Went:** time, voided volume (blank for a leak only), urge 0 to 3 and leakage amount 1 to 3, using the scales on her doctor's bladder diary form, plus comments.
- **Daily summary:** wake time, bedtime, pads used. History tracks the 3-day diary (at least one weekday and one weekend day).
- **Today:** totals in and out, plus a timeline. Tap an entry to edit or delete it.
- **History:** a 7-day chart and daily totals.
- **Drink reminders:** a countdown that restarts with each drink. It alarms when the app is open. A reminder that goes a full interval with no drink is recorded as *missed*. **Add to Calendar** puts the reminder times in the iPhone Calendar as daily alerts, so they go off while the app is closed.
- **Share with doctor:** CSV spreadsheet or a printable diary.
- **Backup / restore** as a JSON file. Data stays on the phone only.

After changing any file, bump `VERSION` in `sw.js` so phones pick up the update.

## Keeping her entries safe
- A red banner appears when the app is opened in Safari instead of the Home Screen icon (they keep separate data on iPhone).
- Every save is checked. If the phone refuses it, she gets an alert right away.
- A second copy of the diary is kept in IndexedDB. If the main copy is ever empty, it is restored automatically; Settings → Backup → **Recover** adds back anything missing.
- The service worker keeps opening the saved app if the site ever answers with an error, a redirect or a sign-in page.
- The Vercel project must stay public (Deployment Protection off), or the app is blocked behind a Vercel login.

## Online backup (Supabase)
- Supabase project `fluid-diary` (ref `qdhwccrisinjclgixiym`), separate from the business project.
- Sign-in is email + password (no email is sent; Supabase's built-in mailer only reaches team members). The publishable key in `index.html` is public by design.
- Table `public.diaries`: one row per account (`user_id`, `data` jsonb, `updated_at`). Row Level Security allows each signed-in account to read, add and change only its own row; anonymous visitors get nothing.
- The app syncs a few seconds after each change, on open, when back online and every 2 minutes. Merging keeps every entry from both sides, the newest edit wins, and deletions are kept as tombstones so they don't come back.
