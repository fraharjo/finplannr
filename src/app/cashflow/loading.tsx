import { AppShell } from '@/components/AppShell';

export default function CashflowLoading() {
  return (
    <AppShell title="Cashflow" subtitle="Memuat data periode...">
      <div
        role="status"
        aria-live="polite"
        aria-label="Memuat data cashflow"
        className="space-y-4"
      >
        <p className="text-xs font-medium text-text-secondary">
          Memuat catatan cashflow...
        </p>
        <div className="h-12 rounded-[var(--radius-card)] border border-border bg-surface" />
        <div className="h-32 rounded-[var(--radius-card)] border border-border bg-surface" />
        <div className="h-20 rounded-[var(--radius-card)] border border-border bg-surface" />
        <div className="h-20 rounded-[var(--radius-card)] border border-border bg-surface" />
      </div>
    </AppShell>
  );
}
