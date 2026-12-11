import { AppShell } from '@/components/AppShell';

export default function NewTransactionLoading() {
  return (
    <AppShell title="Catat Transaksi" subtitle="Memuat dompet dan kategori...">
      <div
        role="status"
        aria-live="polite"
        aria-label="Memuat formulir transaksi"
        className="space-y-4"
      >
        <p className="text-xs font-medium text-text-secondary">
          Memuat formulir transaksi...
        </p>
        <div className="h-12 rounded-[var(--radius-card)] border border-border bg-surface" />
        <div className="h-72 rounded-[var(--radius-card)] border border-border bg-surface" />
      </div>
    </AppShell>
  );
}
