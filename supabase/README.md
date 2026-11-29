# Platform backend (Supabase)

The console in the repo root is a **single-shop, on-device** app. Turning it into
a platform for many salons needs accounts and a shared database; this folder is
that backend.

## Setup (about two minutes)

1. Create a project at <https://supabase.com/dashboard> (free plan is enough).
2. Open **SQL Editor**, paste all of `supabase/schema.sql`, run it once.
3. Open **Project Settings → API** and copy:
   - **Project URL** (`https://xxxx.supabase.co`)
   - **Publishable key** (or the legacy `anon` key)
4. Give those two values to the assistant, or create a `config.js` in the repo
   root yourself:

```js
window.FADE_SOCIETY_CONFIG = {
  supabaseUrl: 'https://YOUR-PROJECT.supabase.co',
  supabaseKey: 'YOUR-PUBLISHABLE-KEY'
};
```

The publishable key is meant to be public: Row Level Security, not key secrecy,
is what protects each salon's data. Never put the `service_role` key in this
repo or in any browser file.

5. In **Authentication → Providers**, keep Email enabled. For a faster first
   run, turn **Confirm email** off; turn it back on before real customers sign
   up.

## Tenant model

| Table | Holds | Public read |
| --- | --- | --- |
| `salons` | slug, name, currency, hours, owner | via `public_salons` view (name/menu only) |
| `salon_members` | user ↔ salon, `owner` / `barber` | no |
| `stations` | chairs/barbers in the salon | yes (names) |
| `services` | menu, minutes, price | yes (active rows) |
| `clients` | client book, cadence, blueprint JSON | no |
| `queue_entries` | live walk-in queue, per station | no |
| `visits` | completed cuts and money | no |
| `booking_requests` | requests from the public page | insert only |

Every salon-owned row has `salon_id`, RLS is on for every table, and membership
is checked by `is_salon_member()` — a security-definer function so policies
cannot recurse. A user cannot read or write another salon's rows even if the
frontend forgets a filter.

`create_salon(name, slug, currency, phone)` creates the salon, the owner
membership, one station and a starter menu atomically. It is the only way a
salon is born.

## Realtime

`queue_entries`, `visits` and `booking_requests` are added to the
`supabase_realtime` publication with `replica identity full`, so a second
barber's phone sees queue changes as they happen instead of holding its own
copy.

## What gets built once the keys exist

1. `supabase-client.js` — vendored client, config read from `config.js`.
2. Auth screens: sign in, sign up, choose a salon slug (`create_salon`).
3. Salon-scoped console: the existing views, but every read/write through
   Supabase instead of `localStorage`, keyed by `salon_id`.
4. Public page `#/s/<slug>` — menu from `services`, booking request insert.
5. Staff invite by email (owner only), and a live queue subscription.
6. One-time import of a salon's existing `localStorage` export into its new
   cloud salon.

## Limits to know

- The free plan pauses a project after a week without activity and has no
  automatic backups; export data or move to Pro before real shops depend on it.
- Deleting a user cascades their owned salons (`owner_id` is `on delete
  cascade`). Ownership transfer is not built yet.
