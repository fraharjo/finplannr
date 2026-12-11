# FinPlannr — Design Document (v1)

**Date:** 2026-12-11  
**Author:** Fadli & Antigravity  
**Status:** Draft for approval  

---

## 1. Intent & Why

Currently, family financial check-ups live in a 4-sheet spreadsheet (`CASHFLOW`, `NERACA`, `RESUME`, `FINANCIAL CHECK UP`). Filling it from a phone is painful, two people (husband and wife) cannot reliably update it together from their own devices, and month-over-month progress is lost.

**FinPlannr** moves this workflow into a mobile-first web app (installable as a PWA on Android and iOS) so two family members can collaboratively record planned cashflow, track actual wallet balances and daily manual transactions, and see an instant **Financial Check Up** (8 health ratios with encouraging, non-judgmental Indonesian copy).

**Success criteria for v1:**
- Both partners can log in with Google on their own phones (Chrome Android / Safari iOS), join the same household, and edit shared data without overwriting each other silently.
- All 8 financial ratios and Resume numbers match the agreed formulas.
- Monthly snapshots preserve historical months while letting the next month start by copying the previous month's structure/plan.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals (v1 Scope)
1. **Auth & Household Collaboration:** Google OAuth login; create a household (`Owner`) or join via a single-use 7-day invite link (`Member`); 1 account belongs to at most 1 household; all household data is shared and visible to all members.
2. **Cashflow (Monthly & Annual):** Default categories seeded from the spreadsheet; add/edit/delete custom items (`pos`) with confirmation + undo + audit trail (`deleted_by`); hide default groups (never hard-delete built-in groups); mark installment items as `is_mortgage` (KPR/rumah) for Non-KPR ratio calculation; auto-save per item with Rupiah formatting (`12.000.000`, numeric keyboard).
3. **Wallets & Manual Transactions:** Track cash on hand, bank accounts, and e-wallets (no account numbers). Wallet balances automatically populate **Aset Lancar** in the Balance Sheet (`Neraca`). Support **Input Manual** (income, cash/debit/QRIS expense, credit card expense), **Tarik Tunai** (bank -> cash transfer, not counted as expense; admin fee counted as expense), and **Sesuaikan Saldo** (difference recorded as `"Tidak tercatat"`).
4. **Neraca (Balance Sheet):** Aset Lancar (auto-linked from Wallets + other liquid assets like gold/deposits), Aset Investasi, Aset Tidak Lancar, Utang Jangka Pendek (including credit card debt), and Utang Jangka Panjang.
5. **Monthly Snapshots:** Copy previous month's snapshot (`cashflow` items + `neraca` items) into a new month, editing only what changed.
6. **Dashboard (`Beranda`), `Resume`, & `Financial Check Up`:**
   - Empty state shows a 3-step onboarding checklist instead of zeros.
   - `Beranda`: Remaining monthly cashflow + highlighted realization, Net Worth summary (Assets vs Debt), 4 key health ratios, latest transaction, and quick actions (`Resume`, `Check Up`).
   - `Resume`: Net worth breakdown by asset/debt type + monthly cashflow group percentages vs benchmarks (`Tabungan min 10%`, `Rumah tangga maks 45%`, `Cicilan maks 30%`, `Lifestyle maks 10%`, `Sosial 5%`).
   - `Financial Check Up`: Score (`X dari Y`, adjusting denominator when any ratio is `"belum bisa dihitung"`), ratios needing attention sorted to the top, and encouraging casual Indonesian commentary per ratio.
7. **Account & Household Management:** Leave household or delete account/household data (if `Owner` leaves while another member remains, ownership must be transferred first).

### Non-Goals (Deferred to v1.5 / v2)
- **Scan Struk AI:** Deferred to v1.5/v2 to ship v1 faster with zero AI API cost/rate-limiting.
- Bank/e-wallet API connections (open banking).
- Offline mode / background sync.
- Private/personal items hidden from partner.
- AI financial advisor / goal-tracking modules / custom user-created dashboard cards.

### Anti-Goals
- **Zero sensitive banking PII:** Never store bank account numbers, credit card numbers, NIK, or bank passwords.
- **No "AI Slop" UI:** No generic purple/indigo gradients, neon glows, glassmorphism-everywhere, or filler metrics.

---

## 3. Constraints & Non-Functional Requirements

- **Platforms:** Mobile-first responsive web app, tested on Chrome Android and Safari iOS, configured as an installable **PWA** (manifest + app icons + standalone display).
- **Concurrent Editing (F3):** Optimistic concurrency using a `version` integer on mutable rows (`entries`, `wallets`). If Partner A and Partner B edit the same row concurrently, the stale write is rejected with a clear toast/prompt to refresh.
- **Zero-Divisor Safety (F6):** Any ratio whose denominator is `0` displays `"belum bisa dihitung"` (never `NaN`, `Infinity`, or error) and is excluded from the Check Up score denominator.
- **Security (RLS):** Supabase Row Level Security enforces that authenticated users can only read/write rows belonging to their `household_id`. Must be verified with cross-household test accounts.
- **In-App Browser Guard:** If opened inside a chat app's in-app browser (WhatsApp/Instagram), show a non-blocking banner instructing the user to open the link in Chrome or Safari (required for reliable Google OAuth).

---

## 4. Approaches Considered

### Approach 1: Next.js (App Router) + Supabase (Auth & Postgres RLS) + PWA *(Chosen)*
- **How it works:** Single Next.js TypeScript codebase hosted on Vercel, backed by Supabase Auth (Google) and Supabase Postgres with RLS, plus a minimal PWA manifest for Add-to-Home-Screen on Android & iOS.
- **Trade-offs:** Requires internet connection (acceptable per v1 scope); iOS Safari requires manual *Share → Add to Home Screen*. Zero app-store fees or native build overhead, 100% aligned with PRD, and ready for future API routes (Scan Struk AI in v2).

### Approach 2: Next.js + Supabase + Capacitor (Hybrid Native Wrapper) *(Rejected for v1)*
- **Trade-offs:** Adds Xcode/Android Studio build pipelines, App Store/Play Store review cycles, and \$99/yr + \$25 developer fees for marginal gain when v1 targets family web/PWA usage. Can be added later without rewriting business logic.

### Approach 3: Local-Only (IndexedDB / LocalStorage) *(Ruled Out)*
- **Why ruled out:** Cannot support real-time two-device collaboration between husband and wife or invite links.

---

## 5. Architecture & Data Model

### Core Tables (Supabase Postgres)
1. `households` (`id`, `name`, `created_at`)
2. `household_members` (`id`, `household_id`, `user_id`, `role` [`owner` | `member`], `display_name`, `avatar_url`, `joined_at`) — unique constraint on `user_id` (1 user = max 1 household).
3. `invitations` (`id`, `household_id`, `token` [unique], `created_by` [`ON DELETE SET NULL`], `expires_at` [+7 days], `used_at`, `used_by` [`ON DELETE SET NULL`]).
4. `categories` (`id`, `household_id`, `section` [`cashflow_monthly` | `cashflow_annual` | `neraca`], `group_key`, `group_label`, `resume_bucket` [`income` | `savings` | `insurance` | `household` | `social` | `lifestyle` | `debt_installment` | `asset_liquid` | `asset_invest` | `asset_nonliquid` | `debt_short` | `debt_long`], `is_default`, `is_hidden`, `sort_order`).
5. `snapshots` (`id`, `household_id`, `year`, `month` [1..12], `created_at`) — unique on `(household_id, year, month)`.
6. `entries` (`id`, `snapshot_id` [nullable for `cashflow_annual`], `year` [int, used for `cashflow_annual`], `household_id`, `category_id`, `name`, `amount` [bigint Rupiah], `is_mortgage` [boolean], `is_deleted` [boolean], `deleted_by` [`ON DELETE SET NULL`], `deleted_at`, `version` [int], `updated_at`, `updated_by` [`ON DELETE SET NULL`]).
7. `wallets` (`id`, `household_id`, `name`, `type` [`cash` | `bank` | `ewallet`], `balance` [bigint], `version` [int], `updated_at`).
8. `transactions` (`id`, `household_id`, `snapshot_id`, `wallet_id`, `target_wallet_id` [nullable, for cash withdrawal], `target_entry_id` [nullable, for credit card bill payment], `entry_id` [nullable, optional link to planned cashflow item for realization tracking], `kind` [`income` | `expense` | `transfer` | `cc_payment` | `adjustment`], `payment_method` [`cash` | `debit` | `qris` | `credit_card` | `bank_transfer`], `merchant_or_note`, `amount` [bigint], `admin_fee` [bigint], `tx_date`, `created_by` [`ON DELETE SET NULL`], `created_at`).

### Key Behavioral Flows & Builder Calls
- **Source of Truth for Check Up & Resume (Confirmed):** The 8 Financial Check Up ratios and `Resume` percentages are calculated from **planned Cashflow `entries`** and **`Neraca`**, matching the spreadsheet. Daily `transactions` track **actual realization** on `Beranda` (e.g., `Realisasi makan 2.500.000 dari 4.000.000`) and keep `wallets.balance` / `Kartu Kredit` debt up to date without overwriting `entries`. Linking an `entry_id` on a transaction is optional (defaults to uncategorized realization if omitted).
- **Wallet Sync & Historical Months `[Builder Call]`:** For the **active (current) month**, `Aset Lancar (Dompet)` dynamically sums live `wallets.balance`. When a month is copied/closed into a new month, the previous month's end-of-month wallet total is persisted into that past snapshot's `entries` so historical `Neraca` and `Check Up` views remain immutable.
- **Credit Card Payment Flow (Confirmed):** Spending via `credit_card` increments the `Kartu Kredit` short-term debt `entry` and logs an `expense` transaction. Paying a credit card bill (`kind = 'cc_payment'`) transfers from a Bank `wallet` (decreasing `wallets.balance`) to the `Kartu Kredit` debt `entry` (decreasing debt) **without** recording a second expense.
- **Tarik Tunai:** Transfers `amount` from Bank wallet to Cash wallet (not an expense); optional `admin_fee` is deducted from Bank wallet and recorded as an expense.
- **Sesuaikan Saldo:** Compares user-entered actual wallet balance against tracked balance and logs the delta as a `"Tidak tercatat"` adjustment transaction.
- **Cashflow Tahunan Scope `[Builder Call]`:** `cashflow_annual` (`THR`, `Bonus`, annual expenses) is scoped per **calendar year** (`year` column, `snapshot_id = null`) rather than duplicated per month. Monthly snapshot copy only copies `cashflow_monthly` and `neraca` (excluding auto-synced live wallet rows).
- **Departing/Deleted Members `[Builder Call]`:** Foreign keys `updated_by`, `deleted_by`, and `created_by` use `ON DELETE SET NULL` so household history stays intact. An `Owner` cannot leave or delete their account while another member remains without transferring ownership first (F7).

---

## 6. Financial Formulas & Agreed Rules

From the PRD + spreadsheet, with the two open questions resolved:
1. **Pure Savings for Saving Ratio:** `Tabungan & Investasi` (`Tabungan + Reksadana + Saham + Deposito`) excludes pure insurance premiums (`Premi Asuransi`). Insurance cash value (if any) lives in `Neraca` Aset Lancar.
2. **Annual Income Excluded from Monthly Ratios:** `THR`, `Bonus`, and annual expenses stay in **Cashflow Tahunan** and do not inflate monthly ratio denominators. When received into a Wallet/Investment, they naturally improve Net Worth & Liquidity.

### The 8 Financial Check Up Ratios
| # | Ratio | Formula | Benchmark (Safe) |
|---|---|---|---|
| 1 | Likuiditas (Dana darurat) | `Aset lancar / Pengeluaran bulanan tanpa tabungan & investasi` | `≥ 6 kali` (ideal `6–12x`; if `> 12x`, stays `Aman` with gentle tip to invest excess) `[Builder Call]` |
| 2 | Aset likuid vs kekayaan bersih | `Aset lancar / Kekayaan bersih` | `Min 15%` |
| 3 | Tabungan | `(Tabungan & investasi murni) / Penghasilan bulanan` | `Min 10%` |
| 4 | Utang vs aset | `Total utang / Total aset` | `Maks 35%` |
| 5 | Cicilan utang | `Cicilan bulanan / Penghasilan bulanan` | `Maks 30%` |
| 6 | Cicilan non-KPR | `(Cicilan bulanan - Cicilan KPR) / Penghasilan bulanan` | `Maks 15%` |
| 7 | Aset investasi vs kekayaan bersih | `Aset investasi / Kekayaan bersih` | `Min 50%` |
| 8 | Solvabilitas | `Kekayaan bersih / Total aset` | `Min 50%` |

- **Evaluation Tiers `[Builder Call]`:** Each ratio is 2-state (`Aman` vs `Kurang` / `Gas benerin`). Any ratio with a `0` denominator (or `Kekayaan bersih <= 0` for Ratios 2 & 7) displays `"belum bisa dihitung"` and is excluded from the `X dari Y` score denominator.

### Default Seeded Categories & Resume Bucket Mapping (from Spreadsheet)
- **Cashflow Bulanan (`cashflow_monthly`):**
  - `Penghasilan` (`income`): Gaji Suami, Gaji Istri, Penghasilan Lain-Lain.
  - `Tabungan & Investasi` (`savings`): Tabungan (Regular), Tabungan Kesehatan, Tabungan Rumah/Kendaraan, Tabungan Pendidikan Anak, Reksadana, Pembelian Saham, Deposito. *(Counted in Saving Ratio.)*
  - `Premi Asuransi` (`insurance`): Asuransi Jiwa, Asuransi Kesehatan, Asuransi Kendaraan, Asuransi Rumah, Asuransi Kecelakaan, Asuransi Lain-lain. *(Excluded from Saving Ratio per agreed rule; included in total monthly expenses.)*
  - `Pengeluaran Rumah Tangga` (`household`): Makan Keluarga, Listrik, Telepon, Air/PAM, Langganan TV & Wifi, Gas, Iuran Kebersihan/Keamanan, Laundry, Gaji PRT/Supir/Satpam, Bensin, Tol, Parkir, Kendaraan Umum, Perawatan Kendaraan, Arisan, Lain-lain.
  - `Kebutuhan Anak/Hewan` (`household`): Uang Sekolah, Les Tambahan, Makan Siang, Jajan, Transportasi/Antar Jemput, Pakaian & Printilan, Kesehatan (Obat & Dokter), Susu, Pampers, Mainan, Pulsa HP Anak.
  - `Keluarga / Sosial` (`social` — benchmark `min 5%` in Resume): Bantuan Keluarga/Orangtua, Bantuan Adik/dll, Hadiah Perkawinan/Ultah, Arisan, Sedekah/Zakat/Perpuluhan, Lain-lain.
  - `Pribadi / Lifestyle` (`lifestyle` — benchmark `maks 10%`): Hobi, Fashion, Aktivitas/Gym, Kosmetik/Skincare, Salon/Pijat, Entertainment (Netflix/Spotify), Handphone, Makan di luar/Ngopi, Rokok, Koran/Buku, Top-up E-Wallet, Subscriber, Lain-lain.
  - `Cicilan / Angsuran` (`debt_installment` — benchmark `maks 30%`): Rumah/Apartemen (`is_mortgage = true`), Kendaraan, Kartu Kredit, KTA, Lain-lain.
- **Cashflow Tahunan (`cashflow_annual`):**
  - `Penghasilan Tahunan`: Bonus, Insentif, Uang Cuti, THR.
  - `Pengeluaran Tahunan`: Asuransi Kendaraan, Asuransi Rumah, Asuransi Jiwa, Belanja Hari Raya, Uang Tahunan Sekolah Anak, Liburan, PBB, STNK/Pajak Kendaraan, Zakat Fitrah, Qurban, Lain-lain.
- **Neraca (`neraca`):**
  - `Aset Lancar` (`asset_liquid`): Dompet (Kas di tangan, Bank, E-Wallet — auto-synced), Deposito, Nilai Tunai Asuransi, Emas/Logam Berharga.
  - `Aset Investasi` (`asset_invest`): Reksadana Pasar Uang, Reksadana Pendapatan Tetap, Reksadana Campuran, Reksadana Saham, Obligasi, ORI, SBN/Sukuk, Portofolio Saham.
  - `Aset Tidak Lancar` (`asset_nonliquid`): Perhiasan, Piutang, Barang Pribadi, Rumah (ditempati), Rumah (tidak ditempati), Tanah, Apartemen, Nilai Bersih Bisnis, Mobil, Motor.
  - `Utang Jangka Pendek` (`debt_short`): Kartu Kredit, Pinjaman Pribadi, Pinjaman Mobil, Pinjaman KTA, Pinjaman Lainnya.
  - `Utang Jangka Panjang` (`debt_long`): Pinjaman Rumah, Pinjaman Apartemen, Pinjaman Lunak Perusahaan, Pinjaman Lainnya.

---

## 7. Visual Direction (`H · Cobalt Crisp`) & UI Architecture

Following `impeccable` (Operate mode) and `antislop` (Mode 1: During):
- **Palette:**
  - Canvas background: `#F8F9FA`
  - Card surface: `#FFFFFF` with `1px solid #E5E7EB` (no heavy drop shadows, no glassmorphism)
  - Primary text: `#0F172A`, Secondary text: `#64748B`
  - Primary Accent (brand/CTA/active tab): **Cobalt** `#1E40AF` (used strictly on primary CTAs, active nav state, and `+` action button)
  - Semantic Status: **Emerald** `#059669` (`Aman`), **Amber** `#D97706` (`Kurang` / warning), **Red** `#DC2626` (destructive / negative cashflow alert)
- **Typography:** `Plus Jakarta Sans` across UI, with `font-variant-numeric: tabular-nums` on all Rupiah amounts and percentages. No decorative emojis in UI chrome.
- **Navigation Shell (Symmetrical 5-Slot Bottom Bar):**
  - Left 2: `Beranda`, `Cashflow`
  - Center: `[+]` (opens bottom sheet: `Input manual`, `Tarik tunai`)
  - Right 2: `Kekayaan`, `Check Up`
  - Top-right header icon: `Keluarga` / Profile & Settings (invite link, role management, delete account).
  - `Resume` is accessible from `Beranda` (and links to `Check Up`).

---

## 8. Implementation Phases & Verification Plan

1. **Phase 1 — Foundation & Auth:** Next.js + Tailwind + Supabase setup, Google OAuth, `households`/`household_members`/`invitations` schema + RLS policies, Create/Join household flow, in-app browser notice, PWA manifest.
2. **Phase 2 — Cashflow, Wallets & Neraca:** Default category seeding, Monthly/Annual Cashflow CRUD with auto-save + Rupiah input + `version` conflict handling, Wallets + `Input manual` + `Tarik tunai` + `Sesuaikan saldo`, Neraca view synced with Wallets.
3. **Phase 3 — Dashboard, Resume & Financial Check Up:** Empty-state 3-step checklist, `Beranda`, `Resume`, `Financial Check Up` with all 8 ratio calculations, zero-divisor handling, and sorted encouraging copy.
4. **Phase 4 — Snapshots, Account Deletion & Verification:** Copy previous month snapshot, Owner transfer / leave / delete account flow, unit tests for all 8 ratio formulas + edge cases, RLS cross-household isolation test, and mobile viewport verification (375px+).
