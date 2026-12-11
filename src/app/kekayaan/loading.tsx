import { AppShell } from '@/components/AppShell';

export default function KekayaanLoading() {
  return (
    <AppShell title="Kekayaan" subtitle="Memuat neraca dan dompet...">
      <div
        role="status"
        aria-live="polite"
        aria-label="Memuat data kekayaan"
        className="space-y-4"
      >
        <p className="text-xs font-medium text-text-secondary">
          Memuat neraca kekayaan...
        </p>
        <div className="h-14 rounded-[var(--radius-card)] border border-border bg-surface" />
        <div className="h-32 rounded-[var(--radius-card)] border border-border bg-surface" />
        <div className="h-24 rounded-[var(--radius-card)] border border-border bg-surface" />
        <div className="h-24 rounded-[var(--radius-card)] border border-border bg-surface" />
      </div>
    </AppShell>
  );
}
