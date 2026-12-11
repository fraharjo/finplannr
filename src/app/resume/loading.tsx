import { AppShell } from '@/components/AppShell';

export default function ResumeLoading() {
  return (
    <AppShell title="Resume" subtitle="Memuat rincian neraca dan cashflow...">
      <div
        role="status"
        aria-live="polite"
        aria-label="Memuat resume keuangan"
        className="space-y-4"
      >
        <p className="text-xs font-medium text-text-secondary">
          Menghitung ringkasan kekayaan dan rasio cashflow...
        </p>
        <div className="h-56 rounded-[var(--radius-card)] border border-border bg-surface" />
        <div className="h-72 rounded-[var(--radius-card)] border border-border bg-surface" />
      </div>
    </AppShell>
  );
}
