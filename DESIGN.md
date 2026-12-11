# FinPlannr Design System (`H · Cobalt Crisp`)

## 1. Visual Direction & Dials

- **Identity:** `H · Cobalt Crisp`, a calm, high-legibility family finance workspace built for mobile-first collaboration between partners.
- **Dial:** `ENERGY 1 / RHYTHM 2 / MOTION 1`
  - **ENERGY 1 (Calm):** Crisp flat surfaces, thin neutral borders, and restrained cobalt accents so financial figures stay primary.
  - **RHYTHM 2 (Balanced):** One primary focal summary per screen, followed by structured line-item lists and clear status rows rather than uniform card grids.
  - **MOTION 1 (Functional):** Subtle hover/press feedback and bottom-sheet transitions only; all non-essential motion respects `prefers-reduced-motion: reduce`.
- **Anti-Slop Guardrails:** No purple/cyan gradients, no glassmorphism, no heavy drop shadows, no decorative emojis in UI chrome, no em dashes in UI copy.

## 2. Color Palette

| Token | CSS Variable | Hex | Role & Usage Reason |
|---|---|---|---|
| Canvas Background | `--color-canvas` | `#F8F9FA` | Soft neutral ground plane that reduces glare and separates cards cleanly without heavy shadows |
| Card Surface | `--color-surface` | `#FFFFFF` | Primary container surface for balances, cashflow groups, and check-up ratios |
| Border | `--color-border` | `#E5E7EB` | `1px solid` structural hairline separating cards and rows cleanly (`#E5E7EB`) |
| Primary Text | `--color-text-primary` | `#0F172A` | High-contrast slate-black (`17.85:1` on `#FFFFFF`) for headings and Rupiah numbers |
| Secondary Text | `--color-text-secondary` | `#64748B` | Muted slate (`4.76:1` on `#FFFFFF`, `4.51:1` on `#F8F9FA`) for labels and supporting metadata |
| Primary Accent | `--color-accent` | `#1E40AF` | Cobalt (`8.72:1` with white text), reserved strictly for primary CTAs, active nav state, and center `+` button |
| Status Safe (`Aman`) | `--color-status-safe` | `#059669` | Emerald for healthy ratio indicators, progress fills, and large numbers (`3.77:1` on `#FFFFFF`, passes 3:1 large/UI) |
| Status Warning (`Kurang`) | `--color-status-warn` | `#D97706` | Amber for attention indicators, bars, and icons (`3.19:1` on `#FFFFFF`, passes 3:1 large/UI) |
| Status Danger | `--color-status-danger` | `#DC2626` | Red (`4.83:1` on `#FFFFFF`) for negative cashflow alerts and destructive actions |

### WCAG AA Text Pairings for Semantic Status
- `#059669` and `#D97706` meet WCAG 1.4.11 (`>= 3.0:1`) for icons, progress bars, borders, and `18px+` bold headings on `#FFFFFF`.
- For normal-sized (`< 18px`) status text labels on light backgrounds, pair dark semantic ink (`#065F46` on `#ECFDF5` for `Aman`, `#92400E` on `#FEF3C7` for `Kurang`, `#991B1B` on `#FEF2F2` for danger) to guarantee `>= 4.5:1` text contrast.

## 3. Typography

- **Font Family:** `Plus Jakarta Sans` (`--font-plus-jakarta-sans`) across the entire UI. Warm geometric proportions keep Indonesian financial labels friendly and non-intimidating while preserving crisp digit legibility.
- **Numeric Formatting:** Apply `font-variant-numeric: tabular-nums` (`.tabular-nums`) on every Rupiah figure, percentage, and ratio value so columns align cleanly during rapid scanning and editing.
- **Scale & Hierarchy:**
  - Screen title: `20px` (`1.25rem`), font-weight `700`, tight tracking (`-0.015em`)
  - Hero metric (Net Worth / Remaining Cashflow): `28px` (`1.75rem`), font-weight `700`, `tabular-nums`
  - Section heading: `16px` (`1rem`), font-weight `600`
  - Body / row label: `14px` (`0.875rem`), font-weight `500`
  - Metadata / helper caption: `12px` (`0.75rem`), font-weight `400`, `#64748B`

## 4. Radii, Elevation & Spacing

- **Border Radii:**
  - Cards & containers: `12px` (`--radius-card: 12px`)
  - Buttons, inputs & center nav `+` action: `9px` (`--radius-control: 9px`)
  - Semantic status pills: `9999px` (used only for functional status markers like `Aman` / `Kurang`, never decorative tags)
- **Elevation:** Flat surface hierarchy using `#FFFFFF` over `#F8F9FA` with `1px solid #E5E7EB` borders. No ambient card shadows; reserve subtle elevation only for the sticky bottom navigation bar and modal/bottom-sheet overlays.
- **Touch Targets:** Minimum `44px x 44px` interactive hit area on all nav slots, buttons, and row edit triggers.

## 5. Navigation Shell (Symmetrical 5-Slot Bottom Bar)

Fixed mobile bottom navigation bar (`max-width: 480px` centered on desktop viewports, safe-area padding for iOS PWA):

1. **Left 1:** `Beranda` (Dashboard & realization overview; links to `Resume`)
2. **Left 2:** `Cashflow` (Monthly & annual cashflow entries)
3. **Center:** `[+]` (`9px` radius Cobalt `#1E40AF` action button, opens bottom sheet with `Input manual` and `Tarik tunai`)
4. **Right 1:** `Kekayaan` (Wallets & Balance Sheet / `Neraca`)
5. **Right 2:** `Check Up` (8 Financial Check Up ratios & score)

**Top Header:** App mark/title on the left, `Keluarga` / Profile & Settings trigger on the top-right (invite link, household role management, account deletion).

## 6. `:root` Token Block

```css
:root {
  --color-canvas: #F8F9FA;
  --color-surface: #FFFFFF;
  --color-border: #E5E7EB;
  --color-text-primary: #0F172A;
  --color-text-secondary: #64748B;
  --color-accent: #1E40AF;
  --color-status-safe: #059669;
  --color-status-warn: #D97706;
  --color-status-danger: #DC2626;
  --radius-card: 12px;
  --radius-control: 9px;
}
```
