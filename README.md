# FinPlannr

Mobile-first collaborative household finance workspace built with Next.js App Router, Tailwind CSS, and Supabase (Postgres + Auth + RLS).

## 1. Environment Setup

Copy `.env.example` to `.env.local` and fill in your Supabase project credentials:

```bash
cp .env.example .env.local
```

Required variables in `.env.local`:

- `NEXT_PUBLIC_SUPABASE_URL`: Your Supabase project URL.
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`: Your Supabase anonymous/publishable key.
- `SUPABASE_SERVICE_ROLE_KEY` (optional): Enables full `auth.users` deletion via the Supabase Admin API when a user deletes their account on hosted Supabase.

In Supabase Authentication settings, ensure Google OAuth (or your configured provider) allows `<your-app-origin>/auth/callback` as a redirect URL.

## 2. Database Migrations

Apply the SQL migrations in order against your Supabase Postgres database (via `psql`, Supabase CLI, or the Supabase SQL Editor):

1. `supabase/migrations/0001_init_finplannr.sql` (schema, RLS policies, default category seeding, and household/invite RPCs)
2. `supabase/migrations/0002_household_leave_and_delete.sql` (owner self-delete guard, `leave_household()`, and `delete_my_account()` RPCs)
3. `supabase/migrations/0003_entries_active_unique_and_idempotent_seed.sql` (partial unique indexes on active entries and idempotent default seeding)
4. `supabase/migrations/0004_grant_table_privileges.sql` (explicit `authenticated`/`anon` grants for SQL Editor runs)
5. `supabase/migrations/0005_onboarding_profile.sql` (workspace `mode`, `onboarding_meta`, and guided onboarding RPCs)
6. `supabase/migrations/0006_solo_seed_entries.sql` (solo-mode default cashflow entries without spouse items)
7. `supabase/migrations/0007_cashflow_v2_one_time_and_defaults.sql` (one-time cashflow flag and updated defaults)
8. `supabase/migrations/0008_lean_categories_and_split_anak_hewan.sql` (lean default categories and split children/pets groups)
9. `supabase/migrations/0009_financial_goals.sql` (`financial_goals` table and household RLS)
10. `supabase/migrations/0010_ownership_scope_and_recurring.sql` (`wallets`/`transactions` ownership scope columns and `recurring_bills` table)
11. `supabase/migrations/0011_wallet_visibility_and_rls.sql` (`record_recurring_bill_payment` and `undo_recurring_bill_payment` atomic RPCs)
12. `supabase/migrations/0012_three_tier_wallet_privacy.sql` (3-tier wallet privacy `shared`/`balance_only`/`personal` with household-scoped RLS)
13. `supabase/migrations/0013_harden_wallet_rls_and_atomic_rpcs.sql` (tightened `transactions` INSERT/UPDATE RLS, transfer visibility, wallet ownership checks inside RPCs, and atomic `delete_wallet_transaction`/`update_wallet_transaction` RPCs)

Example with `psql` (run `0001` through `0013` in order):

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/0001_init_finplannr.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/0002_household_leave_and_delete.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/0003_entries_active_unique_and_idempotent_seed.sql
```

## 3. Cross-Household RLS & Invite Integration Test

Run `supabase/tests/rls_and_invites.sql` against a database that has all migrations applied. The script executes inside a `begin; ... rollback;` transaction so synthetic test rows are not persisted:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_and_invites.sql
```

This verifies:
- Household creation and 15 seeded default category groups
- Single-household membership constraint and cross-household RLS isolation
- Invite token redemption, expiry/reuse guards, and owner-only transfer/removal rules
- Audit column foreign keys (`updated_by`, `deleted_by`)

## 4. Local Development & Verification Commands

```bash
npm install
npm run dev
```

Automated checks:

```bash
npx vitest run
npx tsc --noEmit
npm run lint
npm run build
```

Note: In restricted sandbox environments, run the production build with `SANDBOX_WORKER_THREADS=1 npm run build`.

## 5. Mobile PWA Add-to-Home-Screen Verification Checklist

### Chrome on Android
- [ ] Open the deployed HTTPS URL in Chrome and confirm `/manifest.json` resolves cleanly with `192x192` and `512x512` icons (`/icons/icon-192.png`, `/icons/icon-512.png`).
- [ ] Trigger **Add to Home screen** / **Install app** from Chrome's menu or install prompt.
- [ ] Launch from the home screen icon and confirm `standalone` display mode (no browser address bar) with `#1E40AF` theme color.
- [ ] Verify Google OAuth login completes via `/auth/callback` and lands on `/` (`Beranda`) or `/onboarding/create-household`.
- [ ] Confirm all 5 slots of the bottom navigation bar (`Beranda`, `Cashflow`, `+`, `Kekayaan`, `Check Up`) and header `Keluarga` link meet `>= 44px` tap targets with zero horizontal scroll overflow.
- [ ] Tap `+` to open `AddTransactionSheet` (`Input manual`, `Tarik tunai`, `Bayar Kartu Kredit`) and verify `inputMode="numeric"` brings up the numeric keypad on Rupiah inputs.

### Safari on iOS
- [ ] Open the deployed HTTPS URL in Safari, tap **Share** -> **Add to Home Screen**, and confirm the `FinPlannr` app icon and title appear.
- [ ] Launch the installed web app from the home screen and verify standalone mode (`appleWebApp.capable`) and `viewport-fit=cover` status bar behavior.
- [ ] Scroll to the bottom of `/`, `/cashflow`, `/kekayaan`, `/resume`, `/check-up`, and `/keluarga` and verify content clears the fixed `BottomNav` and iOS home indicator (`pb-[calc(6rem+env(safe-area-inset-bottom))]`).
- [ ] Open and dismiss `AddTransactionSheet` and inline edit modals/forms; verify keyboard/focus behavior and that pinch-zoom is not blocked.
