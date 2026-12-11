# FinPlannr v1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build FinPlannr v1 — a mobile-first, PWA-installable family financial planner web app with Google OAuth, household sharing, monthly/annual cashflow, wallets & manual transactions, balance sheet (`Neraca`), monthly snapshots, and Financial Check Up (8 ratios).

**Architecture:** Next.js App Router (TypeScript + Tailwind CSS) hosted on Vercel, backed by Supabase Auth (Google OAuth) and Supabase Postgres with Row Level Security (`household_id` isolation). Financial math and formatting live in pure TypeScript modules tested with Vitest; UI follows `DESIGN.md` (`H · Cobalt Crisp` + symmetrical 5-slot bottom nav) under `antislop` (Mode: During).

**Tech Stack:** Next.js 15+ (App Router), TypeScript, Tailwind CSS, Vitest, `@supabase/ssr`, `@supabase/supabase-js`, `Plus Jakarta Sans`.

**Spec:** `docs/superpowers/specs/2026-12-11-finplannr-design.md`

## Global Constraints

- Mobile-first viewport (tested at 375px+ for Chrome Android & Safari iOS) with PWA manifest (`display: standalone`).
- Never store bank account numbers, credit card numbers, NIK, or bank passwords.
- Visual direction `H · Cobalt Crisp`: `#F8F9FA` bg, `#FFFFFF` cards (`1px solid #E5E7EB`), `#1E40AF` cobalt primary accent, `#059669` emerald safe, `#D97706` amber warn, `#DC2626` destructive/negative cashflow alert; `Plus Jakarta Sans` + `tabular-nums`; no decorative emojis; symmetrical 5-slot bottom nav (`Beranda · Cashflow · [+] · Kekayaan · Check Up`).
- Rupiah integer amounts (`bigint` / `number`), formatted as `12.000.000` with numeric keyboard (`inputMode="numeric"`).
- Optimistic concurrency (`version` integer) on mutable `entries` and `wallets`; stale writes rejected with user notification (F3).
- Zero-divisor or `Net Worth <= 0` (for Ratios 2 & 7) returns `"belum bisa dihitung"` and is excluded from the Check Up score denominator (F6).
- Pure `Tabungan & Investasi` excludes `Premi Asuransi` for Saving Ratio; `Cashflow Tahunan` is year-scoped and excluded from monthly ratios.

## Review Focus

- Concurrent edit conflict (`version` mismatch) on `entries` or `wallets` when Partner A and Partner B edit the same row simultaneously (must reject stale write, not silently overwrite).
- Zero-denominator and negative/zero `Kekayaan bersih` edge cases in `calculateRatios()` (must return `status: 'uncomputable'` with `"belum bisa dihitung"` and adjust `scoreDenominator`).
- Credit card payment (`cc_payment`) from a Bank wallet (must reduce Bank `wallet.balance` AND reduce `Kartu Kredit` debt without creating an `expense` entry).
- Expired or already-used invitation token acceptance (must be rejected cleanly; single-household-per-user constraint enforced).
- Cross-household RLS isolation (User A in Household 1 must get 0 rows / 403 when querying or mutating Household 2's `entries`, `wallets`, or `transactions`).

---

### Task 1: Project Scaffold, `DESIGN.md`, PWA Manifest & Vitest Setup

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.ts`, `vitest.config.ts`, `DESIGN.md`, `public/manifest.json`, `src/app/layout.tsx`, `src/app/globals.css`, `src/lib/format/rupiah.ts`
- Test: `src/lib/format/__tests__/rupiah.test.ts`

**Interfaces:**
- Produces: `formatRupiah(amount: number): string`, `parseRupiahInput(raw: string): number`, `DESIGN.md` tokens in `globals.css`.

- [ ] **Step 1: Initialize Next.js + TypeScript + Tailwind + Vitest**
  Run `npx create-next-app@latest . --typescript --tailwind --eslint --app --src-dir --import-alias "@/*"` (non-interactive) and install `@supabase/supabase-js`, `@supabase/ssr`, `vitest`, `@vitejs/plugin-react` as needed.
- [ ] **Step 2: Write `DESIGN.md` locking `H · Cobalt Crisp` tokens**
  Document palette (`#F8F9FA`, `#FFFFFF`, `#E5E7EB`, `#0F172A`, `#64748B`, `#1E40AF`, `#059669`, `#D97706`, `#DC2626`), typography (`Plus Jakarta Sans` + `tabular-nums`), radii (`12px` cards, `9px` buttons/nav `+`), and 5-slot bottom nav.
- [ ] **Step 3: Write failing test for Rupiah formatting & parsing**
  ```ts
  // src/lib/format/__tests__/rupiah.test.ts
  expect(formatRupiah(12000000)).toBe('12.000.000');
  expect(formatRupiah(-150000)).toBe('-150.000');
  expect(parseRupiahInput('12.000.000')).toBe(12000000);
  expect(parseRupiahInput('abc')).toBe(0);
  ```
- [ ] **Step 4: Run Vitest to verify it fails, then implement `src/lib/format/rupiah.ts`**
- [ ] **Step 5: Configure `public/manifest.json` (PWA) and `src/app/layout.tsx` (`Plus Jakarta Sans`, viewport, manifest link)**
- [ ] **Step 6: Run `npx vitest run` & `npm run build` to verify pass, then commit**

---

### Task 2: Pure Financial Engine (8 Ratios, Resume Buckets & Copy)

**Files:**
- Create: `src/lib/finance/types.ts`, `src/lib/finance/ratios.ts`, `src/lib/finance/resume.ts`, `src/lib/finance/seed-categories.ts`
- Test: `src/lib/finance/__tests__/ratios.test.ts`, `src/lib/finance/__tests__/resume.test.ts`

**Interfaces:**
- Consumes: none.
- Produces:
  - `calculateResume(entries: CashflowEntry[], neraca: NeracaSummary): ResumeResult`
  - `calculateRatios(input: FinancialRatioInput): CheckUpResult`
  - `DEFAULT_CATEGORIES` (all 8 monthly cashflow groups, annual cashflow groups, and 5 neraca groups from spreadsheet).

- [ ] **Step 1: Write failing tests for all 8 ratios, zero-divisor (`"belum bisa dihitung"`), `Likuiditas > 12x`, `Net Worth <= 0`, and pure-savings exclusion of `Premi Asuransi`**
- [ ] **Step 2: Run `npx vitest run src/lib/finance` and verify FAIL**
- [ ] **Step 3: Implement `types.ts`, `ratios.ts` (with sorted `Kurang` items first + casual encouraging copy per ratio), `resume.ts`, and `seed-categories.ts`**
- [ ] **Step 4: Run `npx vitest run src/lib/finance` and verify PASS**
- [ ] **Step 5: Commit**

---

### Task 3: Supabase Schema, RLS Policies & Household Seed Migration

**Files:**
- Create: `supabase/migrations/0001_init_finplannr.sql`, `src/lib/supabase/client.ts`, `src/lib/supabase/server.ts`, `src/lib/supabase/middleware.ts`
- Test: `supabase/tests/rls_and_invites.sql` (or Vitest integration test script against local/test Supabase)

**Interfaces:**
- Produces: Tables `households`, `household_members`, `invitations`, `categories`, `snapshots`, `entries`, `wallets`, `transactions`; RLS helper `current_user_household_id()`; RPC `accept_invitation(p_token text)`, `seed_household_defaults(p_household_id uuid)`.

- [ ] **Step 1: Write `0001_init_finplannr.sql` with all 8 tables, `ON DELETE SET NULL` audit FKs, `version` columns, `unique(user_id)` on `household_members`, and strict RLS policies**
- [ ] **Step 2: Write RPC `accept_invitation` (validates unused + unexpired `expires_at > now()`, inserts member, marks `used_at`/`used_by` atomically) and `seed_household_defaults`**
- [ ] **Step 3: Implement Supabase browser/server/middleware clients**
- [ ] **Step 4: Verify SQL syntax / migration & commit**

---

### Task 4: Auth, In-App Browser Guard, Create/Join Household & Family Management

**Files:**
- Create: `src/app/login/page.tsx`, `src/app/auth/callback/route.ts`, `src/app/onboarding/create-household/page.tsx`, `src/app/invite/[token]/page.tsx`, `src/app/keluarga/page.tsx`, `src/components/InAppBrowserBanner.tsx`, `src/lib/actions/household.ts`
- Test: `src/lib/actions/__tests__/household.test.ts`

**Interfaces:**
- Consumes: Supabase clients (`Task 3`), `seed_household_defaults`.
- Produces: Google OAuth flow, invite link generation (7-day single-use), invite acceptance/rejection UI (F4), Owner transfer & account deletion flow (F7).

- [ ] **Step 1: Write failing unit tests for invite token validation, in-app browser User-Agent detection, and owner-transfer-before-leave guard**
- [ ] **Step 2: Run tests to verify FAIL**
- [ ] **Step 3: Implement `InAppBrowserBanner`, `/login`, `/auth/callback`, `/onboarding/create-household`, `/invite/[token]`, and `/keluarga` (including Owner transfer & Delete Account/Household)**
- [ ] **Step 4: Run tests & `npm run build` to verify PASS, then commit**

---

### Task 5: App Shell (5-Slot Symmetrical Bottom Nav + `+` Action Sheet)

**Files:**
- Create: `src/components/AppShell.tsx`, `src/components/BottomNav.tsx`, `src/components/AddTransactionSheet.tsx`, `src/components/RupiahInput.tsx`
- Test: `src/components/__tests__/RupiahInput.test.tsx`

**Interfaces:**
- Consumes: `formatRupiah`, `parseRupiahInput` (`Task 1`).
- Produces: `AppShell` wrapping authenticated routes with 5-slot nav (`Beranda`, `Cashflow`, `[+]`, `Kekayaan`, `Check Up`), top-right `Keluarga` link, and `+` bottom sheet (`Input manual`, `Tarik tunai`, `Bayar Kartu Kredit`).

- [ ] **Step 1: Write failing test for `RupiahInput` formatting & numeric keyboard attributes**
- [ ] **Step 2: Implement `RupiahInput`, `BottomNav`, `AddTransactionSheet`, and `AppShell` per `H · Cobalt Crisp` tokens**
- [ ] **Step 3: Run tests & verify PASS, then commit**

---

### Task 6: Cashflow (Monthly & Annual) with Auto-Save, Undo & Optimistic Concurrency

**Files:**
- Create: `src/app/cashflow/page.tsx`, `src/components/cashflow/CashflowView.tsx`, `src/components/cashflow/AddEntrySheet.tsx`, `src/lib/actions/entries.ts`
- Test: `src/lib/actions/__tests__/entries.test.ts`

**Interfaces:**
- Consumes: `categories`, `entries`, `snapshots` (`Task 3`), `RupiahInput` (`Task 5`).
- Produces: `upsertEntryWithVersion(...)` (rejects on `version` mismatch F3), `softDeleteEntry(...)` (with undo & `deleted_by`), `toggleHideCategory(...)`, Monthly/Annual tabs.

- [ ] **Step 1: Write failing test for `upsertEntryWithVersion` conflict rejection and `is_mortgage` flag**
- [ ] **Step 2: Run tests to verify FAIL**
- [ ] **Step 3: Implement `entries.ts` server actions, `CashflowView` (auto-save per item, collapsible groups, hide default group, delete confirmation + undo toast), and `AddEntrySheet` (with quick suggestions & KPR toggle)**
- [ ] **Step 4: Run tests & `npm run build` to verify PASS, then commit**

---

### Task 7: Wallets, Manual Transactions, Cash Withdrawal, CC Payment & Neraca

**Files:**
- Create: `src/app/kekayaan/page.tsx`, `src/app/transaksi/baru/page.tsx`, `src/components/kekayaan/NeracaView.tsx`, `src/components/kekayaan/AdjustBalanceSheet.tsx`, `src/lib/actions/wallets.ts`, `src/lib/actions/transactions.ts`
- Test: `src/lib/actions/__tests__/transactions.test.ts`

**Interfaces:**
- Consumes: `wallets`, `transactions`, `entries` (`Task 3`), `upsertEntryWithVersion` (`Task 6`).
- Produces:
  - `recordTransaction(...)` (`income`, `expense`, `transfer` Tarik Tunai + admin fee, `cc_payment` Bayar Kartu Kredit)
  - `adjustWalletBalance(...)` (logs `"Tidak tercatat"` delta)
  - `NeracaView` syncing live `wallets` into `Aset Lancar` for the active month.

- [ ] **Step 1: Write failing tests for all 5 transaction effects (income, cash/debit/QRIS expense, credit card expense, Tarik Tunai + admin fee, Bayar Kartu Kredit without double-counting expense) and Sesuaikan Saldo**
- [ ] **Step 2: Run tests to verify FAIL**
- [ ] **Step 3: Implement `wallets.ts`, `transactions.ts`, `/transaksi/baru` (supporting `manual`, `tarik-tunai`, `bayar-cc` modes), and `/kekayaan` (`NeracaView` + `AdjustBalanceSheet`)**
- [ ] **Step 4: Run tests & verify PASS, then commit**

---

### Task 8: Beranda, Resume, Financial Check Up & Monthly Snapshot Copy

**Files:**
- Create: `src/app/page.tsx` (Beranda), `src/app/resume/page.tsx`, `src/app/check-up/page.tsx`, `src/components/beranda/OnboardingChecklist.tsx`, `src/lib/actions/snapshots.ts`
- Test: `src/lib/actions/__tests__/snapshots.test.ts`

**Interfaces:**
- Consumes: `calculateResume`, `calculateRatios` (`Task 2`), `entries`, `wallets`, `transactions`, `snapshots`.
- Produces: `copyPreviousMonthSnapshot(householdId, targetYear, targetMonth)` (persists closing wallet total into past month snapshot if needed, copies `cashflow_monthly` & `neraca` entries), Beranda (with 3-step empty state & negative cashflow alert F5), Resume, and Check Up screens.

- [ ] **Step 1: Write failing test for `copyPreviousMonthSnapshot` (copies monthly cashflow + neraca, excludes annual, preserves past month wallet total)**
- [ ] **Step 2: Run tests to verify FAIL**
- [ ] **Step 3: Implement `snapshots.ts`, `OnboardingChecklist`, Beranda (`/`), `/resume`, and `/check-up`**
- [ ] **Step 4: Run full test suite (`npx vitest run`) and `npm run build` to verify PASS, then commit**

---

### Task 9: Final Verification (antislop Delivery Gate + Mobile & RLS Checks)

- [ ] **Step 1: Run `npx vitest run` and verify 100% pass**
- [ ] **Step 2: Run `npm run build` and verify clean production build**
- [ ] **Step 3: Run `antislop` + `antislop-ui` Delivery Gate checklist on all pages/components (no AI slop, real empty/loading/error states, 375px mobile viewport check)**
- [ ] **Step 4: Document manual Supabase RLS cross-household test & Chrome Android / Safari iOS PWA verification steps**
