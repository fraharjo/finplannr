# FinPlannr v1.1 — AI-Guided Onboarding, Cat Mascot & UX Improvements Design

**Date:** 2026-12-12  
**Author:** Fadli & Antigravity  
**Status:** Draft for approval  
**Base:** FinPlannr v1 (`main`, commit `cd2af14`)

---

## 1. Intent & Why

In v1, new users who finish Google OAuth immediately hit a mandatory `"Buat rumah tangga baru"` form. For solo users (singles or people organizing personal finances before inviting a partner), this feels premature and increases drop-off. Additionally, `/login` and `/onboarding` lack warmth for a Gen Z / Millennial audience, and cross-page links between `Cashflow`, `Kekayaan`, and `Check Up` can be clearer.

**v1.1 upgrades:**
1. Replace the blocking household form with a **5-step Guided Onboarding** (Opsi A: deterministic conversational UI with quick-reply chips, Rp0 API cost, 0ms latency, zero hallucination) that supports **Solo** (`Keuangan Pribadi`), **Household** (`Keuangan Keluarga`), and **Explore** modes, plus a `"Lewati / Atur manual"` escape hatch.
2. Integrate the **Interactive Orange Cat Mascot** (sliced from the 3 user-provided sprite sheets into transparent assets under `public/mascot/`) on `/login`, `/onboarding`, empty states, and `Check Up` (`Aman` state).
3. Add **cross-page UX improvements**: 3 clickable summary cards on `Beranda`, spending pace progress bar on `Cashflow`, explicit liquidity tags + `Update Cepat Saldo` on `Kekayaan`, and debt-consistency alert + `(i)` formula tooltips + Contextual CTAs on `Check Up`.

---

## 2. Interactive Cat Mascot (`CatMascot`)

### Source Assets & Slicing
Slice the 3 approved sprite sheets into clean, background-removed transparent `.png`/`.webp` frames stored in `public/mascot/`:
- `greeting.webp` — from `media_1797051532239_00edecf4.webp` (*Menyapa User!*)
- `lounge.webp` — from `media_1797051532239_00edecf4.webp` (*Rebahan Santai*)
- `sleep.webp` — from `media_1797051532239_00edecf4.webp` (*Tidur Pulas*)
- `walk-1.webp` .. `walk-5.webp` — from `media_1797051423352_75a8ce0d.webp` (5 quadruped walking frames)
- `yawn.webp` — from `media_1797051423352_800254b6.webp` (*Mulai Menguap*)
- `stretch-1.webp` .. `stretch-3.webp` — from `media_1797051423352_800254b6.webp` (*Menggeliat Depan*, *Menguap & Regang*, *Peregangan Punggung*)

### States & Placement
| State | Visual Behavior | Where Used |
|---|---|---|
| `greeting` | Gentle bobbing + interactive tap bubble | `/login` (above Google Sign-In button), `/onboarding` Step 1 |
| `walking` | 5-frame quadruped cycle moving left ↔ right (`scaleX(-1)` on turn) | `/onboarding` while provisioning workspace / processing |
| `stretching` | 3-frame stretch cycle | `/onboarding` step transitions & return state |
| `yawning` | Yawn pose | `/onboarding` after 15–30s user idle |
| `lounging` / `sleeping` | Lounging or sleeping pose | Long idle, or `/check-up` when all computable ratios are `Aman` |

- **Interactivity & Accessibility:** Clicking/tapping the cat triggers a brief bounce (`pop`) and rotating encouraging Indonesian speech bubble (`"Meow!"`, `"Gas nabung!"`, `"Pelan-pelan aja~"`). Respects `prefers-reduced-motion` (disables patrol/frame-loop motion when reduced motion is preferred).

---

## 3. Guided Onboarding Flow (`/onboarding/create-household`)

- **Entry & Escape Hatch:**
  - Users arriving via `/invite/[token]` continue directly to the invite acceptance screen (unchanged).
  - Regular new users land on the Guided Onboarding screen with a `"Lewati / Atur manual"` button in the top-right (immediately provisions `"Keuangan Pribadi"` in `explore` mode and enters `/`).
- **5 Conversational Steps (Quick-Reply Chips + Optional Custom Name):**
  1. **Mode Ruang Kerja:** `Diri sendiri dulu` (`solo` -> auto-names `"Keuangan Pribadi"`), `Bareng pasangan / keluarga` (`household` -> `"Keuangan Keluarga"` or custom input), `Masih explore aja dulu` (`explore`).
  2. **Fokus Utama (Multi-Select):** `Rapihin pengeluaran bulanan`, `Bangun dana darurat`, `Pantau cicilan / utang`, `Lacak tabungan & investasi`, `Cek kesehatan finansial`.
  3. **Ritme Pencatatan:** `Tiap ada transaksi / mingguan`, `Seminggu sekali pas santai`, `Sebulan sekali pas gajian`, `Belum tentu, seingatnya aja`.
  4. **Estimasi Kasar Bulanan (Opsional):** `Di bawah Rp5 juta`, `Rp5 juta - Rp15 juta`, `Di atas Rp15 juta`, `Skip dulu, isi belakangan`. *(Stored as onboarding metadata only; never fabricates fake Rupiah balances.)*
  5. **Ringkasan & Konfirmasi:** Shows summary of workspace name, mode, goals, and cadence. Actions: `Gas, masuk ke aplikasi` (provisions household via `create_household_with_owner` + saves `onboarding_meta` + seeds defaults), `Sesuaikan posnya dulu` (enters `/cashflow`), or `Ulangi dari awal`.
- **Database Migration (`0005_onboarding_profile.sql`):**
  - Add `mode text not null default 'household' check (mode in ('solo', 'household', 'explore'))` and `onboarding_meta jsonb` to `public.households`.
  - Update `create_household_with_owner` (or add `save_household_onboarding`) to persist `mode` and `onboarding_meta` cleanly under existing RLS.

---

## 4. Cross-Page UX Improvements

1. **Beranda (`/`):**
   - 3 clickable summary cards: `Sisa Cashflow` (-> `/cashflow`), `Kekayaan Bersih` (-> `/kekayaan`), and `Skor Check Up` (`X dari Y` -> `/check-up`).
   - Show `OnboardingChecklist` if the user skipped initial numbers.
2. **Cashflow (`/cashflow`):**
   - Add a **Spending Pace Progress Bar** on the Monthly tab: compares actual monthly expense realization (sum of `expense` transactions in the active month) against planned monthly non-savings expenses and elapsed days in the month.
3. **Kekayaan (`/kekayaan`):**
   - Add explicit liquidity badges on section headers: `Likuid / Setara Kas` (on `Dompet` & `Aset Lancar`) vs `Investasi` (`Aset Investasi`) vs `Aset Tetap` (`Aset Tidak Lancar`).
   - Add a clear **`Update Cepat Saldo`** action header button that opens quick balance adjustment for wallets.
4. **Financial Check Up (`/check-up`):**
   - **Debt Consistency Alert:** If monthly `debt_installment` in Cashflow `> 0` while `totalDebt` in Neraca `=== 0`, show an amber warning banner reminding the user to record remaining loan principal in `/kekayaan` so `Utang vs Aset` isn't misleadingly `0%`.
   - **Formula Transparency `(i)`:** Each of the 8 ratio cards gets an accessible `(i)` toggle button (`aria-expanded`) revealing its short Indonesian formula and ideal benchmark.
   - **Contextual CTA:** Each ratio card with status `"Gas benerin"` (`kurang`) displays a direct action button (e.g., `Atur Dana Darurat` -> `/kekayaan?from=checkup`, `Cek Cicilan` -> `/cashflow?from=checkup`, `Atur Tabungan` -> `/cashflow?from=checkup`).
   - **Return Banner:** When navigating to `/cashflow?from=checkup` or `/kekayaan?from=checkup`, show a subtle top banner `"Lihat perubahan skor Check Up kamu"` linking back to `/check-up`.
