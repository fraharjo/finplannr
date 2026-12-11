import { AppShell } from '@/components/AppShell';

export default function BerandaLoading() {
  return (
    <AppShell title="Beranda" subtitle="Memuat ringkasan keuangan...">
      <div
        role="status"
        aria-live="polite"
        aria-label="Memuat ringkasan beranda"
        className="space-y-4"
      >
        <p className="text-xs font-medium text-text-secondary">
          Memuat ringkasan cashflow dan kekayaan...
        </p>
        <div className="h-36 rounded-[var(--radius-card)] border border-border bg-surface" />
        <div className="h-32 rounded-[var(--radius-card)] border border-border bg-surface" />
        <div className="h-44 rounded-[var(--radius-card)] border border-border bg-surface" />
      </div>
    </AppShell>
  );
}
