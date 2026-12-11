import { AppShell } from '@/components/AppShell';

export default function CheckUpLoading() {
  return (
    <AppShell
      title="Financial Check Up"
      subtitle="Menghitung 8 rasio kesehatan keuangan..."
    >
      <div
        role="status"
        aria-live="polite"
        aria-label="Memuat Financial Check Up"
        className="space-y-4"
      >
        <p className="text-xs font-medium text-text-secondary">
          Menganalisis cashflow dan neraca keluarga...
        </p>
        <div className="h-36 rounded-[var(--radius-card)] border border-border bg-surface" />
        <div className="h-32 rounded-[var(--radius-card)] border border-border bg-surface" />
        <div className="h-32 rounded-[var(--radius-card)] border border-border bg-surface" />
      </div>
    </AppShell>
  );
}
